// Bundle-only policy. Generic signed-release/native-store readers must still reject links.
import { constants, createReadStream } from 'node:fs';
import { lstat, realpath, readdir, readlink, mkdir, mkdtemp, open, rm, rename, link, unlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { create, extract, Parser } from 'tar';
const ROOT = 'Equinox Local.app';
const COMPRESSED = 256 * 1024 * 1024;
const EXPANDED = 1024 * 1024 * 1024;
const ENTRIES = 20000;
const ENTRY_BYTES = 512 * 1024 * 1024;
const PATH_BYTES = 4096;
const META_BYTES = 64 * 1024;
function fail(message) { throw new Error(`Desktop bundle: ${message}`); }
class Limit extends Transform {
    maximum;
    bytes = 0;
    hash = createHash('sha256');
    constructor(maximum) {
        super();
        this.maximum = maximum;
    }
    _transform(chunk, _encoding, done) {
        this.bytes += chunk.length;
        if (this.bytes > this.maximum) {
            done(new Error('Desktop bundle: byte limit exceeded'));
            return;
        }
        this.hash.update(chunk);
        done(null, chunk);
    }
}
// Validate the raw gzip payload with tar's maintained parser before it
// reaches extraction. The parser's offsets bound metadata overhead as
// well as physical entries; no automatic nested decompression is allowed.
class RawTar extends Transform {
    tree;
    folds;
    parser = new Parser({ strict: true, maxMetaEntrySize: META_BYTES });
    records = 0;
    previousEnd = 0;
    ended = false;
    constructor(tree, folds) {
        super();
        this.tree = tree;
        this.folds = folds;
    }
    drain() {
        for (let event = this.parser.next(); event; event = this.parser.next()) {
            if (event.type === "entry") {
                const e = event.entry;
                if (e.ignore)
                    fail("ignored archive entry");
                const metadataBlocks = (this.parser.offset - this.previousEnd - 512) / 512;
                if (!Number.isSafeInteger(metadataBlocks) || metadataBlocks < 0)
                    fail("invalid archive offset");
                this.records += metadataBlocks + 1;
                if (this.records > ENTRIES)
                    fail("metadata/entry count limit");
                add(this.tree, this.folds, e.path, fromRead(e));
                this.previousEnd = this.parser.offset + Math.ceil(e.size / 512) * 512;
            }
            else if (event.type === "end") {
                this.ended = true;
            }
        }
        if (!this.ended && this.records + Math.max(0, Math.ceil((this.parser.offset - this.previousEnd) / 512)) > ENTRIES)
            fail("metadata/entry count limit");
    }
    _transform(chunk, _encoding, done) {
        try {
            this.parser.push(chunk);
            this.drain();
            done(null, chunk);
        }
        catch (error) {
            done(error);
        }
    }
    _flush(done) {
        try {
            this.parser.end();
            this.drain();
            if (!this.ended || !this.tree.size)
                fail("truncated or empty tar");
            validate(this.tree);
            done();
        }
        catch (error) {
            done(error);
        }
    }
}
function platform() {
    if (process.platform !== 'darwin' || !process.getuid)
        fail('macOS only');
}
function literal(value) {
    if (typeof value !== 'string' || !path.isAbsolute(value) || path.resolve(value) !== value || /[\x00-\x1f\x7f\\]/u.test(value))
        fail('noncanonical absolute location');
}
const runFile = promisify(execFile);
// POSIX mode checks alone do not account for macOS ACL grants. Deny-only
// ACLs (including the usual home-directory delete denial) cannot grant access.
async function noAclGrantsBatch(locations) {
    // Absolute, control-character-free paths cannot introduce an ls option or
    // another listing/ACL line. Bound argv and output; require one complete
    // directory record for every distinct argument, including deny-only ACLs.
    if (!locations.length)
        return;
    if (locations.length > 32 || new Set(locations).size !== locations.length)
        fail('invalid directory ACL batch');
    for (const location of locations)
        literal(location);
    const { stdout } = await runFile('/bin/ls', ['-lde', ...locations], { encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } });
    let count = 0, requiresAcl = false, aclEntries = 0;
    const finishRecord = () => { if (requiresAcl && aclEntries === 0)
        fail('unreadable directory ACL'); };
    for (const line of stdout.trimEnd().split('\n')) {
        if (/^d[rwxstST-]{9}[+@ ]/u.test(line)) {
            finishRecord();
            count++;
            requiresAcl = /^\S*\+/u.test(line);
            aclEntries = 0;
        }
        else {
            if (!count || !/^\s*\d+: (?:user|group):\S+ deny [a-z_,]+$/u.test(line))
                fail('directory ACL grants or unrecognized ACL');
            aclEntries++;
        }
    }
    finishRecord();
    if (count !== locations.length)
        fail('incomplete directory ACL listing');
}
async function noAclGrants(location) {
    await noAclGrantsBatch([location]);
}
async function namespace(value) {
    literal(value);
    if (Buffer.byteLength(value) > PATH_BYTES || value.split('/').length > 128)
        fail('ancestor namespace limit');
    const locations = [path.parse(value).root];
    for (const component of value.slice(1).split('/').filter(Boolean))
        locations.push(path.join(locations[locations.length - 1], component));
    const result = [];
    for (const location of locations) {
        const stat = await lstat(location);
        if (!stat.isDirectory() || (stat.uid !== 0 && stat.uid !== process.getuid()))
            fail('untrusted ancestor ownership/type');
        // In a sticky directory only the trusted directory/child owners (or root)
        // can replace the next component. Every child is independently trusted.
        if ((stat.mode & 0o022) !== 0 && (stat.mode & 0o1000) === 0)
            fail('replaceable ancestor namespace');
        await noAclGrants(location);
        const after = await lstat(location);
        if (!same(stat, after) || stat.mode !== after.mode)
            fail('ancestor changed during validation');
        result.push({ location, stat });
    }
    if (await realpath(value) !== value)
        fail('noncanonical ancestor namespace');
    return result;
}
async function recheckNamespace(expected) {
    const current = await namespace(expected[expected.length - 1].location);
    if (current.length !== expected.length || current.some((item, index) => !same(item.stat, expected[index].stat) || item.stat.mode !== expected[index].stat.mode))
        fail('ancestor namespace changed');
}
async function owned(value, directory) {
    await namespace(path.dirname(value));
    literal(value);
    const stat = await lstat(value);
    if (stat.uid !== process.getuid() || stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile()) || await realpath(value) !== value)
        fail('input must be canonical, normal and owned');
    if ((stat.mode & 0o7022) !== 0 || (!directory && stat.nlink !== 1))
        fail('unsafe input mode or hardlink');
    if (directory)
        await noAclGrants(value);
    return stat;
}
async function fresh(value) {
    literal(value);
    if (value === path.parse(value).root)
        fail('invalid output');
    await owned(path.dirname(value), true);
    try {
        await lstat(value);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return;
        throw error;
    }
    fail('output already exists');
}
function same(a, b) { return a.dev === b.dev && a.ino === b.ino && a.uid === b.uid; }
async function removeOwned(value, stat, recursive) {
    const parents = await namespace(path.dirname(value));
    const current = await lstat(value);
    if (!same(stat, current) || current.uid !== process.getuid() || current.isSymbolicLink() || current.isDirectory() !== stat.isDirectory() || (current.mode & 0o7022) !== 0)
        fail('cleanup ownership changed');
    if (current.isDirectory())
        await noAclGrants(value);
    await recheckNamespace(parents);
    if (!same(current, await lstat(value)))
        fail('cleanup inode changed');
    await rm(value, { recursive });
}
function entryPath(value, directory) {
    const p = directory && value.endsWith('/') ? value.slice(0, -1) : value;
    if (!p || Buffer.byteLength(p) > PATH_BYTES || /[\x00-\x1f\x7f\\:]/u.test(p) || p.normalize('NFC') !== p || p.split('/').some(s => !s || s === '.' || s === '..' || /[. ]$/u.test(s)) || p.split('/').length > 64 || (p !== ROOT && !p.startsWith(`${ROOT}/`)))
        fail('invalid entry path');
    return p;
}
function add(tree, folds, name, entry) {
    const p = entryPath(name, entry.type === 'Directory');
    const fold = p.normalize('NFD').toLowerCase();
    if (tree.size >= ENTRIES || tree.has(p) || folds.has(fold))
        fail('duplicate/casefold collision or entry limit');
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > ENTRY_BYTES || (entry.type !== 'File' && entry.size !== 0) || !Number.isInteger(entry.mode) || (entry.mode & ~0o777) !== 0)
        fail('invalid entry size/mode');
    if (entry.type !== 'SymbolicLink' && ((entry.mode & 0o022) !== 0 || (entry.type === 'Directory' ? (entry.mode & 0o700) !== 0o700 : (entry.mode & 0o400) === 0)))
        fail('unsafe archive permissions');
    if (entry.type === 'SymbolicLink') {
        if (!entry.link || Buffer.byteLength(entry.link) > PATH_BYTES || entry.link.startsWith('/') || /[\x00-\x1f\x7f\\:]/u.test(entry.link) || entry.link.normalize('NFC') !== entry.link || entry.link.split('/').some(s => !s || s === '.' || /[. ]$/u.test(s) && s !== '..'))
            fail('invalid relative link');
    }
    else if (entry.link)
        fail('unexpected link target');
    tree.set(p, entry);
    folds.add(fold);
}
function validate(tree) {
    if (tree.get(ROOT)?.type !== 'Directory')
        fail('missing fixed root');
    for (const p of tree.keys()) {
        for (let parent = path.posix.dirname(p); parent !== '.'; parent = path.posix.dirname(parent)) {
            if (tree.get(parent)?.type !== 'Directory')
                fail('missing directory or non-directory physical ancestor');
        }
    }
    // Resolve component by component: lexical normalization before link expansion is unsafe.
    const resolveLink = (p) => {
        let pending = p.split('/');
        const resolved = [];
        let hops = 0;
        while (pending.length) {
            const part = pending.shift();
            if (part === '..') {
                if (resolved.length <= 1)
                    fail('link escapes bundle');
                resolved.pop();
                continue;
            }
            resolved.push(part);
            const key = resolved.join('/');
            const e = tree.get(key);
            if (!e)
                fail('dangling link');
            if (e.type === 'SymbolicLink') {
                if (++hops > 64)
                    fail('link cycle/depth');
                resolved.pop();
                pending = [...e.link.split('/'), ...pending];
            }
            else if (pending.length && e.type !== 'Directory')
                fail('link traverses file');
        }
        return resolved.join('/');
    };
    const edges = new Map();
    for (const [p, e] of tree) {
        if (e.type === 'Directory')
            edges.set(p, []);
    }
    for (const [p, e] of tree) {
        const target = e.type === 'SymbolicLink' ? resolveLink(p) : p;
        if (tree.get(target)?.type === 'Directory' && p !== ROOT)
            edges.get(path.posix.dirname(p)).push(target);
    }
    const active = new Set();
    const visited = new Set();
    const visit = (p) => {
        if (active.has(p))
            fail('directory/link cycle');
        if (visited.has(p))
            return;
        active.add(p);
        for (const child of edges.get(p) ?? [])
            visit(child);
        active.delete(p);
        visited.add(p);
    };
    visit(ROOT);
    for (const name of ['Contents/MacOS/applet', 'Contents/Info.plist', 'Contents/Resources/app.asar']) {
        const e = tree.get(`${ROOT}/${name}`);
        if (e?.type !== 'File' || e.size === 0 || (name.startsWith('Contents/MacOS/') && (e.mode & 0o111) === 0))
            fail(`missing required physical file ${name}`);
    }
}
async function physical(bundle) {
    await owned(bundle, true);
    const tree = new Map();
    const folds = new Set();
    let total = 0;
    const pending = [{ location: bundle, relative: ROOT }];
    const checkedDirectories = [];
    for (let cursor = 0; cursor < pending.length;) {
        const batch = pending.slice(cursor, cursor + 32);
        cursor += batch.length;
        const directories = [];
        for (const { location: p, relative } of batch) {
            const s = await lstat(p);
            if (s.uid !== process.getuid() || (s.mode & (s.isSymbolicLink() ? 0o7000 : 0o7022)) !== 0)
                fail('unsafe physical ownership/mode');
            const type = s.isSymbolicLink() ? 'SymbolicLink' : s.isDirectory() ? 'Directory' : s.isFile() ? 'File' : fail('unsupported physical type');
            if (type === 'File' && s.nlink !== 1)
                fail('physical hardlink');
            const e = { type, size: type === 'File' ? s.size : 0, mode: s.mode & 0o7777, link: type === 'SymbolicLink' ? await readlink(p) : '' };
            if (type === 'SymbolicLink')
                e.mode = 0o777;
            add(tree, folds, relative, e);
            total += e.size;
            if (total > EXPANDED)
                fail('physical size limit');
            if (type === 'Directory')
                directories.push({ location: p, relative, stat: s });
        }
        // Check every directory's ACL before reading children, but amortize
        // process startup across up to 32 entries rather than spawning one ls
        // per Electron framework/localization directory. Recheck inode/mode
        // before descent and after the complete traversal.
        await noAclGrantsBatch(directories.map(d => d.location));
        for (const d of directories) {
            const current = await lstat(d.location);
            if (!same(d.stat, current) || d.stat.mode !== current.mode)
                fail('physical directory changed');
            for (const child of (await readdir(d.location)).sort()) {
                if (pending.length >= ENTRIES)
                    fail('physical entry count limit');
                pending.push({ location: path.join(d.location, child), relative: `${d.relative}/${child}` });
            }
            checkedDirectories.push(d);
        }
    }
    for (const d of checkedDirectories) {
        const current = await lstat(d.location);
        if (!same(d.stat, current) || d.stat.mode !== current.mode)
            fail('physical directory changed');
    }
    validate(tree);
    // Preserve the original component-wise sorted depth-first archive order.
    const order = (a, b) => {
        const left = a.split('/'), right = b.split('/');
        for (let i = 0; i < Math.min(left.length, right.length); i++) {
            if (left[i] !== right[i])
                return left[i] < right[i] ? -1 : 1;
        }
        return left.length - right.length;
    };
    return new Map([...tree.entries()].sort(([a], [b]) => order(a, b)));
}
const parserOptions = { strict: true, preservePaths: false, maxMetaEntrySize: META_BYTES, maxDepth: 64 };
function fromRead(e) {
    if (e.type !== 'File' && e.type !== 'Directory' && e.type !== 'SymbolicLink')
        fail('unsupported archive entry type');
    return { type: e.type, size: e.size, mode: e.mode ?? -1, link: e.linkpath ?? '' };
}
async function readArchive(archive, destination) {
    const tree = new Map();
    const folds = new Set();
    await pipeline(createReadStream(archive), new Limit(COMPRESSED), createGunzip(), new Limit(EXPANDED), new RawTar(tree, folds), async (source) => {
        if (destination === undefined) {
            for await (const _chunk of source) { }
            ;
            return;
        }
        // tar stops at the archive end marker. Keep consuming the bounded
        // gzip stream to verify its trailer and total expanded size.
        const iterator = source[Symbol.asyncIterator]();
        const input = { [Symbol.asyncIterator]: () => ({ next: () => iterator.next() }) };
        await extract({ ...parserOptions, input, cwd: destination, preserveOwner: false, chmod: true, noMtime: true, jobs: 1 });
        while (!(await iterator.next()).done) { }
    });
    validate(tree);
    return tree;
}
function equalTrees(a, b) {
    if (a.size !== b.size)
        fail('expanded tree differs');
    for (const [p, e] of a) {
        const other = b.get(p);
        if (!other || e.type !== other.type || e.size !== other.size || e.link !== other.link || (e.type !== 'SymbolicLink' && e.mode !== other.mode))
            fail('expanded entry differs');
    }
}
async function privateStage(parent) {
    const parents = await namespace(parent);
    const location = await mkdtemp(path.join(parent, '.equinox-bundle-'));
    return captureDirectory(location, parents);
}
async function captureDirectory(location, parents) {
    // Without an observed owned inode cleanup must not guess what mkdir created.
    const stat = await lstat(location);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o7022) !== 0)
        fail('created directory ownership changed');
    try {
        await recheckNamespace(parents);
        if (!same(stat, await owned(location, true)))
            fail('created directory changed');
        return { location, stat };
    }
    catch (error) {
        try {
            await removeOwned(location, stat, true);
        }
        catch (cleanup) {
            throw new AggregateError([error, cleanup], 'Desktop bundle directory cleanup failed');
        }
        throw error;
    }
}
async function authenticate(source, target, identity) {
    const initial = await owned(source, false);
    if (initial.size <= 0 || initial.size > COMPRESSED)
        fail('compressed size limit');
    const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
    let reader;
    try {
        if (!same(initial, await input.stat()))
            fail('archive input changed');
        const limit = new Limit(COMPRESSED);
        const output = await open(target, 'wx', 0o600);
        let writer;
        try {
            reader = input.createReadStream({ autoClose: false });
            writer = output.createWriteStream({ autoClose: false });
            await pipeline(reader, limit, writer);
        }
        finally {
            writer?.destroy();
            await output.close();
        }
        const result = { sha256: limit.hash.digest('hex'), bytes: limit.bytes };
        const final = await input.stat();
        if (final.size !== initial.size || final.mtimeMs !== initial.mtimeMs || final.ctimeMs !== initial.ctimeMs || result.bytes !== initial.size || identity && (result.bytes !== identity.bytes || result.sha256 !== identity.sha256))
            fail('archive identity mismatch');
        return result;
    }
    finally {
        reader?.destroy();
        await input.close();
    }
}
/** Seal a complete owned macOS Electron app as one regular gzip/tar artifact. */
export async function sealDesktopBundle(bundlePath, archivePath) {
    platform();
    literal(bundlePath);
    if (path.basename(bundlePath) !== ROOT)
        fail('incorrect bundle name');
    await fresh(archivePath);
    const archiveParents = await namespace(path.dirname(archivePath));
    const bundleNamespace = await namespace(bundlePath);
    if (archivePath.startsWith(`${bundlePath}/`))
        fail('archive inside bundle');
    const before = await physical(bundlePath);
    const stage = await privateStage(path.dirname(archivePath));
    let published;
    try {
        const stageNamespace = await namespace(stage.location);
        await recheckNamespace(bundleNamespace);
        const packed = path.join(stage.location, 'bundle.tar.gz');
        const output = await open(packed, 'wx', 0o600);
        let writer;
        try {
            writer = output.createWriteStream({ autoClose: false });
            await pipeline(create({ cwd: path.dirname(bundlePath), strict: true, follow: false, noDirRecurse: true, noMtime: true }, [...before.keys()]), new Limit(EXPANDED), createGzip({ level: 3 }), new Limit(COMPRESSED), writer);
        }
        finally {
            writer?.destroy();
            await output.close();
        }
        await recheckNamespace(bundleNamespace);
        equalTrees(before, await physical(bundlePath));
        equalTrees(before, await readArchive(packed));
        const result = await authenticate(packed, path.join(stage.location, 'authenticated.tar.gz'));
        // link is an atomic no-replace publication, unlike rename on POSIX.
        const packedStat = await lstat(packed);
        await recheckNamespace(stageNamespace);
        await recheckNamespace(archiveParents);
        await link(packed, archivePath);
        published = packedStat;
        await recheckNamespace(archiveParents);
        if (!same(packedStat, await lstat(archivePath)))
            fail('published archive changed');
        await unlink(packed);
        await removeOwned(stage.location, stage.stat, true);
        return result;
    }
    catch (error) {
        const failures = [error];
        if (published) {
            try {
                await removeOwned(archivePath, published, false);
            }
            catch (cleanup) {
                failures.push(cleanup);
            }
        }
        try {
            await removeOwned(stage.location, stage.stat, true);
        }
        catch (cleanup) {
            failures.push(cleanup);
        }
        if (failures.length > 1)
            throw new AggregateError(failures, 'Desktop bundle cleanup failed');
        throw error;
    }
}
/** Authenticate before parsing; destinationRoot must be new and is privately owned. */
export async function extractDesktopBundle(archivePath, destinationRoot, identity) {
    platform();
    if (!identity || typeof identity.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(identity.sha256) || !Number.isSafeInteger(identity.bytes) || identity.bytes <= 0 || identity.bytes > COMPRESSED)
        fail('invalid literal archive identity');
    await owned(archivePath, false);
    await fresh(destinationRoot);
    const archiveParents = await namespace(path.dirname(archivePath));
    const destinationParents = await namespace(path.dirname(destinationRoot));
    await mkdir(destinationRoot, { mode: 0o700 });
    const { stat: rootStat } = await captureDirectory(destinationRoot, destinationParents);
    try {
        const stage = await privateStage(destinationRoot);
        const stageNamespace = await namespace(stage.location);
        const authenticated = path.join(stage.location, 'authenticated.tar.gz');
        await recheckNamespace(archiveParents);
        await authenticate(archivePath, authenticated, identity);
        await recheckNamespace(archiveParents);
        await recheckNamespace(stageNamespace);
        const expected = await readArchive(authenticated);
        const expanded = path.join(stage.location, 'expanded');
        await mkdir(expanded, { mode: 0o700 });
        equalTrees(expected, await readArchive(authenticated, expanded));
        // Restore authenticated file AND directory modes independently of umask.
        // No pathname chmod: only verified, no-follow owned handles in our stage.
        // Deepest-first also retains access while restoring directory permissions.
        await recheckNamespace(stageNamespace);
        for (const [relative, entry] of [...expected].sort(([a], [b]) => b.split('/').length - a.split('/').length)) {
            if (entry.type === 'SymbolicLink')
                continue;
            const location = path.join(expanded, relative);
            const handle = await open(location, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK | (entry.type === 'Directory' ? constants.O_DIRECTORY : 0));
            try {
                const stat = await handle.stat();
                const initial = await lstat(location);
                if (!same(initial, stat) || stat.uid !== process.getuid() || (entry.type === 'Directory' ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) || (stat.mode & 0o7022) !== 0)
                    fail('expanded entry ownership/type changed');
                await handle.chmod(entry.mode);
                const final = await handle.stat();
                if (!same(stat, await lstat(location)) || !same(stat, final) || (entry.type === 'File' && final.nlink !== 1) || (final.mode & 0o7777) !== entry.mode)
                    fail('expanded entry changed during mode restoration');
            }
            finally {
                await handle.close();
            }
        }
        await recheckNamespace(stageNamespace);
        const bundle = path.join(expanded, ROOT);
        equalTrees(expected, await physical(bundle));
        const result = path.join(destinationRoot, ROOT);
        const expandedNamespace = await namespace(path.dirname(bundle));
        const bundleStat = await owned(bundle, true);
        await recheckNamespace(stageNamespace);
        await recheckNamespace(destinationParents);
        if (!same(rootStat, await lstat(destinationRoot)))
            fail('destination root changed');
        await recheckNamespace(expandedNamespace);
        await rename(bundle, result);
        await recheckNamespace(stageNamespace);
        if (!same(bundleStat, await lstat(result)))
            fail('published bundle changed');
        await removeOwned(stage.location, stage.stat, true);
        return result;
    }
    catch (error) {
        try {
            await removeOwned(destinationRoot, rootStat, true);
        }
        catch (cleanup) {
            throw new AggregateError([error, cleanup], 'Desktop bundle cleanup failed');
        }
        throw error;
    }
}
