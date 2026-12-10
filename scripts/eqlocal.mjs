#!/usr/bin/env node
// eqlocal: agent-first client for the already running Equinox Local runtime.
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const HELP = `eqlocal — Equinox Local agent CLI (JSON output by default)

  eqlocal status
  eqlocal tools list [domain]
  eqlocal tools describe domain.operation
  eqlocal call domain.operation [--args JSON | --args-file PATH]
  eqlocal tasks list [--status active|completed|cancelled] [--limit N]
  eqlocal tasks read TASK_ID
  eqlocal tasks delete TASK_ID
  eqlocal tasks create --objective TEXT [--title TEXT]
  eqlocal tasks finish|cancel TASK_ID
  eqlocal chat start --task TASK_ID [--wait] [--run-task]
  eqlocal chat send --task TASK_ID (--message TEXT | --message-file PATH) [--agent NAME] [--request-id ID] [--wait]
  eqlocal chat read|wait --task TASK_ID --receipt JSON [--timeout SECONDS]

  --json     Machine-readable output (always the default)
  --help     Show command usage

'--args-file -' and '--message-file -' read stdin. Chat delivery never auto-retries.
Save the chat send receipt to poll its final response after disconnects. Results go to stdout; errors (also JSON) go to stderr.`;
const HELP_TOPICS = Object.freeze({
  chat: `Chat commands operate only on an exact active Task Capsule's bound ChatGPT conversation.

  eqlocal chat start --task TASK_ID [--wait] [--run-task]
  eqlocal chat send --task TASK_ID (--message TEXT | --message-file PATH) [--agent NAME] [--request-id ID] [--wait]
  eqlocal chat read|wait --task TASK_ID --receipt JSON [--timeout SECONDS]

Start creates a new conversation in Your Browser. By default it sends a neutral READY handshake, not the task objective. --run-task sends the task objective immediately. --agent prefixes a message with a sender label; it does not select or invoke another agent. Never blindly retry an ambiguous send.

Quick path:
  eqlocal tasks create --objective "Discuss an issue"  # read result.taskId
  eqlocal chat start --task TASK_ID --wait
  eqlocal chat send --task TASK_ID --message "Hello" --wait
  eqlocal tasks finish TASK_ID

Successful results are JSON on stdout; errors are JSON on stderr.
`,
  'chat start': `eqlocal chat start --task TASK_ID [--wait] [--run-task] [--timeout SECONDS]

Opens a NEW Your Browser ChatGPT conversation for an active, unbound task. Default: neutral EQL_CLI_READY handshake; --run-task immediately asks the assistant to execute the Task Capsule objective instead. Returns result.receipt and the backward-compatible result.initialTurn; pass either JSON object to --receipt for chat wait. --wait waits for the initial assistant response. If creation is ambiguous, the candidateTabId is NOT a verified binding; inspect it without retrying start.
`,
  'chat send': `eqlocal chat send --task TASK_ID (--message TEXT | --message-file PATH) [--agent NAME] [--request-id ID] [--wait] [--timeout SECONDS]

Sends one message to the exact bound conversation. --message-file - reads stdin (UTF-8), avoiding shell quoting problems. --agent adds a sender label, not an agent target. --request-id is an 8–64-character lowercase alphanumeric/hyphen idempotency key. With --wait, polls using the confirmed send receipt. On CHAT_BRIDGE_AMBIGUOUS, do NOT retry: inspect the task-bound conversation before any new mutation.
`,
  'chat read': `eqlocal chat read --task TASK_ID --receipt JSON

Reads the final assistant response for a confirmed send/start receipt (containing userEpoch and previousAssistantTurnKey). Does not send or retry.
`,
  'chat wait': `eqlocal chat wait --task TASK_ID --receipt JSON [--timeout SECONDS]

Polls a confirmed send/start receipt until ready or timeout (default 120 seconds; max 600). Timed-out waits are safe to repeat with the same receipt. Do not reuse a receipt after manually sending a new user message.
`,
  tasks: `Task Capsules: eqlocal tasks list, read TASK_ID, create --objective TEXT [--title TEXT], finish|cancel|delete TASK_ID. Use tasks create before chat start; finish when your work is complete.
`,
  'tasks create': `eqlocal tasks create --objective TEXT [--title TEXT]

Creates a new Task Capsule, but does NOT open ChatGPT or execute it. Read result.taskId (the returned Task ID), then use eqlocal chat start --task TASK_ID.
`,
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const args = process.argv.slice(2);
let pendingRequestId = null;
function parseOptions(input) {
  const positional = [];
  const options = {};
  for (let index = 0; index < input.length; index++) {
    const word = input[index];
    if (word === '--json') continue;
    if (word === '--wait') {options.wait = true; continue;}
    if (word === '--run-task') {options.runTask = true; continue;}
    if (word === '--help' || word === '-h') {options.help = true; continue;}
    if (!word.startsWith('--')) {positional.push(word); continue;}
    const key = word.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    if (!new Set(['args', 'argsFile', 'title', 'objective', 'task', 'message', 'messageFile', 'agent', 'requestId', 'receipt', 'status', 'limit', 'timeout', 'userEpoch', 'previousTurn']).has(key)) throw new Error(`Unknown option ${word}.`);
    if (++index >= input.length) throw new Error(`Missing value for ${word}.`);
    options[key] = input[index];
  }
  return {positional, options};
}
function required(value, label) {if (typeof value !== 'string' || !value.length) throw new Error(`Missing ${label}.`); return value;}
function operationName(value) {
  const name = required(value, 'domain.operation');
  const index = name.indexOf('.');
  if (index <= 0 || index === name.length - 1) throw new Error('Expected domain.operation, e.g. runtime.task_list.');
  return {domain: name.slice(0, index), operation: name.slice(index + 1)};
}
async function readJsonOption(value) {
  const limit=128*1024;
  if(value==='-'){
    const chunks=[];let bytes=0;
    for await(const chunk of process.stdin){
      const data=Buffer.from(chunk);bytes+=data.length;
      if(bytes>limit){process.stdin.destroy();throw new Error('stdin too large.');}
      chunks.push(data);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  const file=await fs.open(value,'r');
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>limit)throw new Error('Input must be a bounded regular file.');
    const bytes=Buffer.alloc(limit+1);let offset=0;
    while(offset<bytes.length){
      const {bytesRead}=await file.read(bytes,offset,bytes.length-offset,offset);
      if(!bytesRead)break;offset+=bytesRead;
    }
    if(offset>limit)throw new Error('Input is too large.');
    return bytes.subarray(0,offset).toString('utf8');
  }finally{await file.close();}
}

const stateRoot = process.platform === 'win32'
  ? path.join(required(process.env.LOCALAPPDATA, 'LOCALAPPDATA'), 'Equinox Local', 'state')
  : path.join(os.homedir(), 'Library', 'Application Support', 'Equinox Local');

async function request(payload) {
  let discovery;
  try {
    // Source checkout and flattened signed release are the only two layouts.
    const packaged=new URL('../equinox-local-safe-file.js',import.meta.url);
    const base=await fs.access(packaged).then(()=>new URL('../',import.meta.url),error=>{if(error.code==='ENOENT')return new URL('../src/',import.meta.url);throw error;});
    const {readBoundedNormalFile}=await import(new URL('equinox-local-safe-file.js',base).href);
    const file=path.join(stateRoot,'cli-ipc.json');
    if(process.platform==='win32'){
      const {inspectPrivateStatePath,verifyWindowsPrivateStateAcl}=await import(new URL('equinox-local-private-state.js',base).href);
      const security=await inspectPrivateStatePath(file,{type:'file',verifyWindowsAcl:verifyWindowsPrivateStateAcl});
      if(!security.safe)throw new Error('CLI descriptor ACL is not private.');
    }
    const {data,stat}=await readBoundedNormalFile(file,{minBytes:1,maxBytes:8192,encoding:'utf8',requireSingleLink:true});
    if(process.platform==='darwin'&&(stat.uid!==process.getuid?.()||(stat.mode&0o077)!==0))throw new Error('CLI descriptor is not private.');
    discovery=JSON.parse(data);
    if(discovery?.version!==1||typeof discovery.endpoint!=='string'||typeof discovery.token!=='string'||!/^[a-f0-9]{64}$/u.test(discovery.token)||!Number.isSafeInteger(discovery.pid)||discovery.pid<1)throw new Error('Invalid CLI bridge discovery data.');
    if(process.platform==='darwin'){
      const uid=process.getuid?.(),parent=path.dirname(discovery.endpoint);
      if(typeof uid!=='number'||!new RegExp(`^/tmp/equinox-local-${uid}(?:-[a-z0-9][a-z0-9-]{0,31})?$`,'u').test(parent)||path.basename(discovery.endpoint)!=='cli.sock')throw new Error('Invalid CLI socket endpoint.');
      const folder=await fs.lstat(parent);
      if(!folder.isDirectory()||folder.isSymbolicLink()||folder.uid!==uid||(folder.mode&0o077)!==0)throw new Error('CLI socket directory is not private.');
    }else if(process.platform!=='win32'||!/^\\\\\.\\pipe\\equinox-local-cli-[a-f0-9]{32}$/u.test(discovery.endpoint))throw new Error('Invalid CLI endpoint.');
  }catch(error){throw new Error('Equinox Local CLI bridge is unavailable or untrusted. Start or update Equinox Local first.',{cause:error});}
  const message = JSON.stringify({token: discovery.token, ...payload});
  if (Buffer.byteLength(message) > 128 * 1024) throw new Error('CLI request exceeds 128 KiB.');
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(discovery.endpoint);
    socket.setEncoding('utf8');
    let buffer = '';
    let receivedBytes = 0;
    let settled = false;
    const fail = (error) => {if (!settled) {settled = true; socket.destroy(); reject(error);}};
    socket.setTimeout(150_000, () => fail(new Error('CLI bridge request timed out. Outcome may be ambiguous for mutations.')));
    socket.once('connect', () => socket.write(message + '\n'));
    socket.on('data', (data) => {
      if (settled) return;
      buffer += data;
      receivedBytes += Buffer.byteLength(data,'utf8');
      if (receivedBytes > 8 * 1024 * 1024) {fail(new Error('CLI response exceeds 8 MiB.')); return;}
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      try {
        const response = JSON.parse(buffer.slice(0, newline));
        if (!response.ok) {const error = new Error(String(response.error?.message || 'CLI operation failed.').replace(/Telegram Chat Bridge/g, 'Chat Bridge').replace(/Telegram new-task chat creation/g, 'ChatGPT task-chat creation')); error.code = response.error?.code || 'CLI_ERROR'; error.candidateTabId = response.error?.candidateTabId; fail(error); return;}
        settled = true; socket.end(); resolve(response.result);
      } catch (error) {fail(error);}
    });
    socket.on('error', fail);
    socket.on('end', () => {if (!settled) fail(new Error('CLI bridge disconnected. Check whether the operation completed before retrying.'));});
  });
}

async function poll(task, receipt, seconds = 120, sharedDeadline = null) {
  if (!receipt || typeof receipt !== 'object' || typeof receipt.userEpoch !== 'string') throw new Error('Receipt must include userEpoch.');
  const previousAssistantTurnKey = receipt.previousAssistantTurnKey;
  if (previousAssistantTurnKey !== null && typeof previousAssistantTurnKey !== 'string') throw new Error('Receipt must include previousAssistantTurnKey (string or null).');
  const max = Number(seconds);
  if (!Number.isFinite(max) || max < 1 || max > 600) throw new Error('Timeout must be between 1 and 600 seconds.');
  const deadline = sharedDeadline??Date.now() + max * 1000;
  while (Date.now() < deadline) {
    const result = await request({action: 'chat.read', task, userEpoch: receipt.userEpoch, previousAssistantTurnKey});
    if (result.status === 'ready') return {status: 'ready', receipt, response: result};
    await sleep(Math.min(1600, Math.max(0, deadline - Date.now())));
  }
  return {status: 'waiting', receipt, note: 'No automatic re-send. Run chat wait with this receipt to continue waiting.'};
}

async function initialReceipt(task, candidate, timeoutSeconds = 120, sharedDeadline=null) {
  if (candidate?.userEpoch) return candidate;
  const deadline = sharedDeadline??Date.now() + Number(timeoutSeconds) * 1000;
  while (Date.now() < deadline) {
    const current = await request({action: 'chat.initial', task});
    if (current?.userEpoch) return current;
    await sleep(Math.min(1200,Math.max(0,deadline-Date.now())));
  }
  return candidate;
}

async function main() {
  const {positional: pos, options: opt} = parseOptions(args);
  // Reject bad waits BEFORE any browser mutation; the caller must not get a
  // validation error after the message was already sent successfully.
  if (opt.timeout !== undefined && (!/^[0-9]+$/.test(opt.timeout) || Number(opt.timeout) < 1 || Number(opt.timeout) > 600)) {
    throw new Error('Timeout must be between 1 and 600 seconds.');
  }
  const [group, command, third, fourth] = pos;
  if (fourth !== undefined) throw new Error('Too many positional arguments. Run eqlocal --help.');
  if (!group || group === 'help' || opt.help) {const topic = group === 'help' ? [command, third].filter(Boolean).join(' ') : [group, command].filter(Boolean).join(' '); process.stdout.write(HELP_TOPICS[topic] || HELP); return;}
  if(opt.limit!==undefined&&(!/^[0-9]+$/.test(opt.limit)||!Number.isSafeInteger(Number(opt.limit))||Number(opt.limit)<1))throw new Error('Limit must be a positive integer.');
  let result;
  if (group === 'status' && !command) result = await request({action: 'status'});
  else if (group === 'tools' && command === 'list') result = await request({action: 'tools.list', ...(third ? {domain: third} : {})});
  else if (group === 'tools' && command === 'describe') result = await request({action: 'tools.describe', ...operationName(third)});
  else if (group === 'call') {
    if (opt.args && opt.argsFile) throw new Error('Use --args or --args-file, not both.');
    const raw = opt.argsFile ? await readJsonOption(opt.argsFile) : (opt.args ?? '{}');
    result = await request({action: 'tools.call', ...operationName(command), args: JSON.parse(raw)});
  } else if (group === 'tasks' && command === 'list') result = await request({action: 'tasks.list', ...(opt.status ? {status: opt.status} : {}), ...(opt.limit ? {limit: Number(opt.limit)} : {})});
  else if (group === 'tasks' && command === 'read') result = await request({action: 'tasks.read', task: required(third, 'task id')});
  else if (group === 'tasks' && command === 'delete') result = await request({action: 'tasks.delete', task: required(third, 'task id')});
  else if (group === 'tasks' && command === 'create') result = await request({action: 'tasks.create', objective: required(opt.objective, '--objective'), ...(opt.title ? {title: opt.title} : {})});
  else if (group === 'tasks' && ['finish', 'cancel'].includes(command)) result = await request({action: 'tools.call', domain: 'runtime', operation: command === 'finish' ? 'task_finish' : 'task_cancel', args: {task_id: required(third, 'task id')}});
  else if (group === 'chat' && command === 'start') {
    const task = required(opt.task, '--task');
    const timeout = Number(opt.timeout ?? 120);
    if (opt.wait && (!Number.isFinite(timeout) || timeout < 1 || timeout > 600)) throw new Error('Timeout must be between 1 and 600 seconds.');
    const started = await request({action: 'chat.start', task, runTask: opt.runTask === true});
    if (opt.wait) {
      const deadline=Date.now()+timeout*1000;
      const receipt = await initialReceipt(task, started.initialTurn, timeout,deadline);
      result = receipt?.userEpoch ? await poll(task, receipt, timeout,deadline) : {status: 'waiting', task, receipt};
    } else result = started;
  }
  else if (group === 'chat' && command === 'send') {
    if (opt.message && opt.messageFile) throw new Error('Use --message or --message-file, not both.');
    const message = opt.messageFile ? await readJsonOption(opt.messageFile) : required(opt.message, '--message');
    // Print request ID before crossing the send boundary, so callers can retain it on errors.
    const requestId = opt.requestId || randomBytes(12).toString('hex');
    pendingRequestId = requestId;
    const receipt = await request({action: 'chat.send', task: required(opt.task, '--task'), message, requestId, ...(opt.agent ? {agent: opt.agent} : {})});
    result = opt.wait && receipt?.confirmed ? await poll(opt.task, receipt, opt.timeout || 120) : receipt;
  } else if (group === 'chat' && ['read', 'wait'].includes(command)) {
    const receipt = opt.receipt ? JSON.parse(opt.receipt) : {userEpoch: required(opt.userEpoch, '--user-epoch'), previousAssistantTurnKey: opt.previousTurn === 'null' ? null : required(opt.previousTurn, '--previous-turn')};
    if(!receipt||typeof receipt!=='object'||typeof receipt.userEpoch!=='string'||receipt.previousAssistantTurnKey!==null&&typeof receipt.previousAssistantTurnKey!=='string')throw new Error('Receipt must include userEpoch and previousAssistantTurnKey (string or null).');
    result = command === 'wait' ? await poll(required(opt.task, '--task'), receipt, opt.timeout || 120)
      : await request({action: 'chat.read', task: required(opt.task, '--task'), userEpoch: receipt.userEpoch, previousAssistantTurnKey: receipt.previousAssistantTurnKey});
  } else throw new Error('Unknown command. Run eqlocal --help.');
  pendingRequestId = null;
  process.stdout.write(JSON.stringify({ok: true, result}) + '\n');
}
main().catch((error) => {
  const ambiguous = error.code === 'CHAT_BRIDGE_AMBIGUOUS' || (pendingRequestId && /timed out|disconnected/i.test(error.message || ''));
  const candidateTabId = Number.isSafeInteger(error.candidateTabId) && error.candidateTabId > 0 ? error.candidateTabId : null;
  const nextAction = candidateTabId
    ? `Inspect candidate tab ${candidateTabId} in Your Browser using eqlocal call browser.tabs --args '{"target":"user"}' and scoped browser.snapshot; this is NOT a verified task binding. Do not resend or retry chat start.`
    : 'Inspect Your Browser tabs and the task state without resending. Do not reuse an older receipt after a manual send.';
  process.stderr.write(JSON.stringify({ok: false, error: {code: error.code || 'CLI_ERROR', message: error.message || String(error), ...(pendingRequestId ? {requestId: pendingRequestId} : {}), ...(candidateTabId ? {candidateTabId, candidateVerified: false} : {}), ...(ambiguous ? {delivery_state: 'unknown', retry_safe: false, next_action: nextAction} : error.code === 'CHAT_BRIDGE_CREATE_NOT_STARTED' && candidateTabId ? {delivery_state: 'not_started', retry_safe: false, next_action: nextAction} : {})}}) + '\n');
  process.exitCode = 1;
});
