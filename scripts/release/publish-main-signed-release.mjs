import {constants as fileFlags} from 'node:fs';
// Exact main-push, eight immutable installer objects, production Ed25519 verification,
// and conditional latest moves LAST (primary first, legacy bridge last).
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile as callback } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createMainSignedR2Store } from './main-signed-r2-store.mjs';
import { MAIN_DELIVERY, validateTrustedMainInstallPointer } from '../../src/equinox-local-main-install-pointer.js';
import { validateEquinoxLocalMainNativeArtifactManifest } from '../../src/equinox-local-main-native-admission.js';
import { EQUINOX_LOCAL_SUPPORTED_RELEASE_TARGETS } from '../../src/equinox-local-platform.js';

const exec=promisify(callback);
const SHA=/^[a-f0-9]{40}$/u;
const CACHE='public,max-age=31536000,immutable';
const LANES=Object.freeze(['primary','legacy']);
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
 const pointerName=lane=>`equinox-local-main-${sourceSha}.${lane}.install-pointer.json`;
 const signedFiles=(await fs.readdir(signedDir)).sort();
 if(JSON.stringify(signedFiles)!==JSON.stringify(LANES.map(pointerName).sort()))throw Error('Expected exactly two origin-bound Main selectors.');
 const selectors=Object.fromEntries(await Promise.all(LANES.map(async lane=>{
  const file=path.join(signedDir,pointerName(lane));
  const raw=await fs.readFile(file);
  if(raw.length<200||raw.length>16384)throw Error('Signed Main pointer size invalid.');
  const pointer=validateTrustedMainInstallPointer(JSON.parse(raw),{expectedSourceSha:sourceSha,expectedLane:lane});
  return [lane,{file,sha256:digest(raw),bytes:raw.length,pointer}];
 })));
 const primary=selectors.primary.pointer,legacy=selectors.legacy.pointer;
 if(primary.version!==legacy.version||primary.publishedAt!==legacy.publishedAt||primary.signature.keyId!==legacy.signature.keyId)
  throw Error('Main origin selectors disagree on the release identity.');
 const grouped=await Promise.all(TARGETS.map(async target=>{
  const base=`equinox-local-main-${sourceSha}-${target}`;
  const manifestName=base+'.json',archiveName=base+(target.startsWith('darwin-')?'.tar.gz':'.zip');
  const manifestBytes=await fs.readFile(path.join(archiveDir,manifestName));
  if(manifestBytes.length<1||manifestBytes.length>16384)throw Error('Native Main manifest size invalid.');
  const manifest=validateEquinoxLocalMainNativeArtifactManifest(JSON.parse(manifestBytes),{expectedSourceSha:sourceSha,expectedTarget:target});
  for(const lane of LANES){
   const entry=selectors[lane].pointer.targets.find(t=>t.target===target);
   if(!entry||entry.runtimeContractSha256!==manifest.runtimeContractSha256||entry.artifact.sha256!==manifest.artifact.sha256||entry.artifact.bytes!==manifest.artifact.bytes||entry.artifact.url!==MAIN_DELIVERY[lane].origin+'/snapshots/'+sourceSha+'/'+archiveName)throw Error('Signed Main pointer/native manifest mismatch.');
  }
  const archive=await hashFile(path.join(archiveDir,archiveName));
  if(archive.sha256!==manifest.artifact.sha256||archive.bytes!==manifest.artifact.bytes)throw Error('Native archive differs from signed hash.');
  return [{name:archiveName,file:path.join(archiveDir,archiveName),...archive},{name:manifestName,file:path.join(archiveDir,manifestName),sha256:digest(manifestBytes),bytes:manifestBytes.length}];
 }));
 return Object.freeze({sourceSha,files:Object.freeze(grouped.flat()),selectors});
}

async function verifyCdnObject(origin,key,sha,bytes,cache){
 const r=await fetch(`${origin}/${key}`,{redirect:'error',headers:{'accept-encoding':'identity','cache-control':'no-cache'},signal:AbortSignal.timeout(40000)});
 if(r.status!==200||r.headers.get('cache-control')?.replace(/,\s*/gu,',')!==cache||!r.body)throw Error('Public Main CDN identity/cache proof failed.');
 let size=0;const hash=createHash('sha256');
 for await(const chunk of r.body){size+=chunk.length;if(size>bytes)throw Error('CDN Main response exceeded signed size.');hash.update(chunk);}
 if(size!==bytes||hash.digest('hex')!==sha)throw Error('Public Main CDN body differs from signed bytes.');
}

// Public reachability proof formerly performed by the standalone snapshot job.
// The full body is independently verified at the R2 origin above the CAS.
async function verifyCdnArchiveRange(origin,key,bytes){
 const r=await fetch(`${origin}/${key}`,{redirect:'error',headers:{range:'bytes=0-0','accept-encoding':'identity','cache-control':'no-cache'},signal:AbortSignal.timeout(40000)});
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
  await Promise.all(LANES.map(lane=>item.name.endsWith('.json')
   ?verifyCdnObject(MAIN_DELIVERY[lane].origin,key,item.sha256,item.bytes,CACHE)
   :verifyCdnArchiveRange(MAIN_DELIVERY[lane].origin,key,item.bytes)));
 }));
 // Old clients fetch immutable, hash-pinned verifiers from the legacy
 // website. The bridge's *next* update requires v6 directly on .com.
 // Catch deployment ordering or accidental redirects before any latest CAS.
 await Promise.all(['','-v2','-v3','-v4','-v5','-v6'].map(async suffix=>{
  const name='install-main-verify'+suffix+'.mjs';
  const bytes=await fs.readFile(new URL('../'+name,import.meta.url));
  if(bytes.length<1||bytes.length>65536)throw Error('Bundled verifier source size invalid.');
  const origin=suffix==='-v6'?'https://local.sametbasbug.com':'https://local.sametbasbug.dev';
  await verifyCdnObject(origin,'downloads/updates/'+name,digest(bytes),bytes.length,'no-store');
 }));
 await check();
 // Admit both immutable proofs and existing lane identities before touching
 // either latest. Shared archives are uploaded and fully read back once.
 const previous=Object.fromEntries(await Promise.all(LANES.map(async lane=>{
  const {file,sha256,bytes}=proof.selectors[lane];
  const {origin,pointers}=MAIN_DELIVERY[lane];
  await store.putImmutableMainPointer({lane,sourceSha,file,sha256,bytes});
  const immutable=await store.readMainPointer({lane,sourceSha});
  if(!immutable||immutable.sha256!==sha256)throw Error('Immutable R2 signed pointer readback mismatch.');
  await verifyCdnObject(origin,pointers+'/'+sourceSha+'.json',sha256,bytes,CACHE);
  const current=await store.readMainPointer({lane});
  if(current)validateTrustedMainInstallPointer(JSON.parse(current.body),{expectedLane:lane});
  // The old installation channel already exists; never treat a missing
  // legacy selector as permission to bootstrap it from scratch.
  if(lane==='legacy'&&!current)throw Error('Existing legacy Main selector missing; promotion refused.');
  return [lane,current];
 })));
 let changed=false;
 // Not an atomic pair. A verified primary with an older healthy legacy is a
 // safe interruption; rerunning the same deterministic release resumes it.
 for(const lane of LANES){
  await check();
  const {file,sha256,bytes}=proof.selectors[lane];
  const {origin,latest}=MAIN_DELIVERY[lane];
  if(previous[lane]?.sha256!==sha256){
   await store.compareAndSwapMainLatest({lane,file,sha256,bytes,previousEtag:previous[lane]?.etag??null});
   changed=true;
  }
  const live=await store.readMainPointer({lane});
  if(!live||live.sha256!==sha256)throw Error('R2 Main latest CAS readback mismatch.');
  await verifyCdnObject(origin,latest,sha256,bytes,'no-store');
 }
 return {sourceSha,status:changed?'published':'already_live'};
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
