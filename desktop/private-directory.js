import fs from "node:fs";
import path from "node:path";
// Preserve canonical, non-redirected role-local storage. On Windows the
// same normal directory may be named by its 8.3 alias or different casing.
export function isCanonicalPrivateDirectoryPath(directory) {
    const real = fs.realpathSync(directory);
    if (process.platform !== "win32")
        return real === directory;
    if (path.win32.relative(directory, real) === "")
        return true;
    const requested = path.win32.resolve(directory);
    const root = path.win32.parse(requested).root;
    if (!/^[a-z]:\\$/iu.test(root))
        return false;
    let current = root;
    for (const segment of requested.slice(root.length).split("\\").filter(Boolean)) {
        current = path.win32.join(current, segment);
        const stat = fs.lstatSync(current);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            return false;
    }
    const before = fs.lstatSync(requested, { bigint: true });
    const after = fs.lstatSync(real, { bigint: true });
    return before.isDirectory() && after.isDirectory() && !before.isSymbolicLink() &&
        !after.isSymbolicLink() && before.ino !== 0n && before.dev === after.dev && before.ino === after.ino;
}
