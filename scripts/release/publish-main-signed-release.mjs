import {constants as fileFlags} from 'node:fs';
// Exact main-push, eight immutable installer objects, production Ed25519 verification,
// and a conditional latest/main.json move LAST. This is a keyless publisher.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile as callback } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createMainSignedR2Store } from './main-signed-r2-store.mjs';
import { validateTrustedMainInstallPointer } from '../../src/equinox-local-main-install-pointer.js';
import { validateEquinoxLocalMainNativeArtifactManifest } from '../../src/equinox-local-main-native-admission.js';
import { EQUINOX_LOCAL_SUPPORTED_RELEASE_TARGETS } from '../../src/equinox-local-platform.js';

const exec=promisify(callback);
const SHA=/^[a-f0-9]{40}$/u;
const CACHE='public,max-age=31536000,immutable';
const ORIGIN='https://main.local.sametbasbug.dev';
const TARGETS=EQUINOX_LOCAL_SUPPORTED_RELEASE_TARGETS;
const digest=body=>createHash('sha256').update(body).digest('hex');
const expected=sourceSha=>TARGETS.flatMap(target=>{
  const base=`equinox-local-main-${sourceSha}-${target}`;
  return [base+(target.startsWith('darwin-')?'.tar.gz':'.zip'),base+'.json'];
});

async function hashFile(file,max=1024*1024*1024){
 const handle=await fs.open(file,fileFlags.O_RDONLY|fileFlags.O_NOFOLLOW);
 try{
  const a=await handle.stat();
  if(!a.isFile()||a.nlink!==1||a.size<1||a.size>max)throw Error('Immutable Main source must be a bounded normal file.');
  const hash=createHash('sha256');for await(const data of handle.createReadStream({autoClose:false,highWaterMark:1024*1024}))hash.update(data);
  const b=await handle.stat();if(a.dev!==b.dev||a.ino!==b.ino||a.mtimeMs!==b.mtimeMs||a.size!==b.size)throw Error('Immutable source changed.');
  return {sha256:hash.digest('hex'),bytes:a.size};
 }finally{await handle.close().catch(()=>{});}
}

export async function inspectMainSignedRelease({sourceSha,archiveDir,signedDir}){
 if(!SHA.test(sourceSha)||!path.isAbsolute(archiveDir)||!path.isAbsolute(signedDir))throw Error('Exact signed Main SHA and absolute paths required.');
 const names=expected(sourceSha).sort();
 if(JSON.stringify((await fs.readdir(archiveDir)).sort())!==JSON.stringify(names))throw Error('Native Main set must contain exactly eight expected artifacts.');
 const pointerName=`equinox-local-main-${sourceSha}.install-pointer.json`;
 const signedFiles=(await fs.readdir(signedDir)).sort();
 const expectedSigned=[pointerName];
 if(JSON.stringify(signedFiles)!==JSON.stringify(expectedSigned))throw Error('Signed Main set must contain exactly one install selector.');
 const pointerBytes=await fs.readFile(path.join(signedDir,pointerName));
 if(pointerBytes.length<200||pointerBytes.length>16384)throw Error('Signed Main pointer size invalid.');
 const pointer=validateTrustedMainInstallPointer(JSON.parse(pointerBytes.toString('utf8')),{expectedSourceSha:sourceSha});
 const grouped=await Promise.all(TARGETS.map(async target=>{
  const base=`equinox-local-main-${sourceSha}-${target}`;
  const manifestName=base+'.json',archiveName=base+(target.startsWith('darwin-')?'.tar.gz':'.zip');
  const manifestBytes=await fs.readFile(path.join(archiveDir,manifestName));
  if(manifestBytes.length<1||manifestBytes.length>16384)throw Error('Native Main manifest size invalid.');
  const manifest=validateEquinoxLocalMainNativeArtifactManifest(JSON.parse(manifestBytes),{expectedSourceSha:sourceSha,expectedTarget:target});
  const entry=pointer.targets.find(t=>t.target===target);
  if(!entry||entry.runtimeContractSha256!==manifest.runtimeContractSha256||entry.artifact.sha256!==manifest.artifact.sha256||entry.artifact.bytes!==manifest.artifact.bytes||entry.artifact.url!==ORIGIN+'/snapshots/'+sourceSha+'/'+archiveName)throw Error('Signed Main pointer/native manifest mismatch.');
  const archive=await hashFile(path.join(archiveDir,archiveName));
  if(archive.sha256!==manifest.artifact.sha256||archive.bytes!==manifest.artifact.bytes)throw Error('Native archive differs from signed hash.');
  return [{name:archiveName,file:path.join(archiveDir,archiveName),...archive},{name:manifestName,file:path.join(archiveDir,manifestName),sha256:digest(manifestBytes),bytes:manifestBytes.length}];
 }));
 return Object.freeze({sourceSha,files:Object.freeze(grouped.flat()),pointer,pointerFile:path.join(signedDir,pointerName),pointerSha256:digest(pointerBytes),pointerBytes:pointerBytes.length});
}

async function verifyCdnObject(key,sha,bytes,cache){
 const r=await fetch(`${ORIGIN}/${key}`,{redirect:'error',headers:{'accept-encoding':'identity','cache-control':'no-cache'},signal:AbortSignal.timeout(40000)});
 if(r.status!==200||r.headers.get('cache-control')?.replace(/,\s*/gu,',')!==cache||!r.body)throw Error('Public Main CDN identity/cache proof failed.');
 let size=0;const hash=createHash('sha256');
 for await(const chunk of r.body){size+=chunk.length;if(size>bytes)throw Error('CDN Main response exceeded signed size.');hash.update(chunk);}
 if(size!==bytes||hash.digest('hex')!==sha)throw Error('Public Main CDN body differs from signed bytes.');
}

// Public reachability proof formerly performed by the standalone snapshot job.
// The full body is independently verified at the R2 origin above the CAS.
async function verifyCdnArchiveRange(key,bytes){
 const r=await fetch(`${ORIGIN}/${key}`,{redirect:'error',headers:{range:'bytes=0-0','accept-encoding':'identity','cache-control':'no-cache'},signal:AbortSignal.timeout(40000)});
 try{
  if(r.status!==206||r.headers.get('content-range')!==`bytes 0-0/${bytes}`||r.headers.get('cache-control')?.replace(/,\s*/gu,',')!==CACHE||!r.body)throw Error('Public Main archive range/cache proof failed.');
  let size=0;
  for await(const chunk of r.body){size+=chunk.length;if(size>1)throw Error('Public Main archive range exceeded one byte.');}
  if(size!==1)throw Error('Public Main archive range truncated.');
 }finally{if(r.body&&!r.body.locked)await r.body.cancel().catch(()=>{});}
}

export async function publishMainSignedRelease({sourceSha,archiveDir,signedDir,credentials,store=createMainSignedR2Store({credentials}),readHead}={}){
 const authority=readHead??(async()=>{const {stdout}=await exec('git',['ls-remote','https://github.com/sametbasbug/equinox-local.git','refs/heads/main'],{timeout:30000});return stdout.trim().split(/\s+/u)[0];});
 const check=async()=>{if((await authority())!==sourceSha)throw Error('Signed Main source SHA no longer equals canonical main HEAD.');};
 await check();
 const proof=await inspectMainSignedRelease({sourceSha,archiveDir,signedDir});
 // There are exactly four archives and four tiny manifests. Overlap each
 // immutable PUT with its own readback and public-CDN proof; no duplicate
 // snapshot upload or second GitHub artifact download. All eight objects
 // must pass before the signed latest selector is made visible.
 await Promise.all(proof.files.map(async item=>{
  await check();
  const contract={bucket:'equinox-local-main',key:`snapshots/${sourceSha}/${item.name}`,ifNoneMatch:'*',metadata:{sha256:item.sha256},cacheControl:CACHE,bytes:item.bytes,bodyName:item.name};
  await store.putIfAbsent({contract,file:item.file});
  const head=await store.headArchive(sourceSha,item.name);
  if(head.bytes!==item.bytes||head.immutable!==true||(head.sha256Metadata!=null&&head.sha256Metadata!==item.sha256))throw Error('Remote R2 immutable file metadata mismatch.');
  const hash=createHash('sha256');let bytes=0;
  for await(const chunk of store.streamArchive(sourceSha,item.name)){hash.update(chunk);bytes+=chunk.length;if(bytes>item.bytes)throw Error('R2 immutable body exceeded signed bounds.');}
  if(bytes!==item.bytes||hash.digest('hex')!==item.sha256)throw Error('Remote R2 immutable object full-body mismatch.');
  const key=`snapshots/${sourceSha}/${item.name}`;
  if(item.name.endsWith('.json'))await verifyCdnObject(key,item.sha256,item.bytes,CACHE);
  else await verifyCdnArchiveRange(key,item.bytes);
 }));
 await check();
 const pointer=await store.putImmutableMainPointer({sourceSha,file:proof.pointerFile,sha256:proof.pointerSha256,bytes:proof.pointerBytes});
 const immutable=await store.readMainPointer({sourceSha});
 if(!immutable||immutable.sha256!==proof.pointerSha256)throw Error('Immutable R2 signed pointer readback mismatch.');
 await verifyCdnObject('pointers/main/'+sourceSha+'.json',proof.pointerSha256,proof.pointerBytes,CACHE);
 await check();
 const previous=await store.readMainPointer();
 if(previous?.sha256===proof.pointerSha256){await verifyCdnObject('latest/main.json',proof.pointerSha256,proof.pointerBytes,'no-store');return {sourceSha,status:'already_live'};}
 if(previous)validateTrustedMainInstallPointer(JSON.parse(previous.body),{expectedSourceSha:JSON.parse(previous.body).sourceSha});
 await store.compareAndSwapMainLatest({file:proof.pointerFile,sha256:proof.pointerSha256,bytes:proof.pointerBytes,previousEtag:previous?.etag??null});
 const live=await store.readMainPointer();
 if(!live||live.sha256!==proof.pointerSha256)throw Error('R2 Main latest CAS readback mismatch.');
 await verifyCdnObject('latest/main.json',proof.pointerSha256,proof.pointerBytes,'no-store');
 return {sourceSha,status:'published',immutable:pointer.status};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  const sha=process.env.GITHUB_SHA;
  if(!SHA.test(sha)||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_REPOSITORY!=='sametbasbug/equinox-local'||!/^[1-9][0-9]*$/u.test(process.env.GITHUB_RUN_ID||''))throw Error('Production publisher requires canonical protected main push CI identity.');
  if(process.argv.length!==4||!path.isAbsolute(process.argv[2])||!path.isAbsolute(process.argv[3]))throw Error('Publisher expects exact absolute archive and signed directories.');
  const result=await publishMainSignedRelease({sourceSha:sha,archiveDir:process.argv[2],signedDir:process.argv[3],credentials:{accessKeyId:process.env.AWS_ACCESS_KEY_ID,secretAccessKey:process.env.AWS_SECRET_ACCESS_KEY}});
  process.stdout.write(`Verified production-signed Main ${result.sourceSha}: ${result.status}\n`);
 }catch(error){process.stderr.write(`Signed Main publication refused: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;}
}
