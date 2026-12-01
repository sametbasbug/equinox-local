# Equinox Local 8.0: dependable agent workspace

Approved 2026-12-01. Baseline: 7.2.0, signed Main 6245db92beb2b12618402e4875b9eb1947af8410. This is the canonical implementation roadmap, not a shipped-feature claim. Keep its checklist and evidence current at meaningful checkpoints. Use the existing Task Capsule, native Assistant, Browser and private IPC owners; do not build a parallel assistant, permission system or execution engine.

## Scope and delivery

All 16 capabilities below are approved. Four dependency-ordered phases; independent small changes may be grouped. Keep one feature branch plus main and one checkout wherever possible. Commit coherent checkpoints locally; consolidate CI for a reviewed milestone rather than each edit. Keep the current public signed 7.2.0 available until 8.0 is ready. Use the normal signed Main pipeline and distinct CWS review for any needed extension changes. Do not bump the public version, publish an unfinished 8.0 or announce unverified features. A development candidate is not a managed release.

Target macOS and Windows, ARM64/x64. No Linux, ntfy, SSH-project backend, complete transcript archive, separate chat engine, unlimited loop or alternate tunnel systems. Keep provider-owned chat/model controls and browser context separation. The existing CLI, Telegram, Brain and managed setup/update paths remain supported.

Reference only: [Chat On Steroids](https://github.com/totec448-spec/chat-on-steroids), source inspected at tree 6488f3d23b7e5f8f520f66ce062749f7bee2cabe, MIT license. Prefer implementation in our own architecture; if copying substantial code, record exact upstream provenance and retain copyright/license notices, including any separate third-party obligations. Do not import another application's local data or install it merely to implement parity.

## Phase 1 — Reliable harness and human control

- [ ] **Recovery history:** show exact-task continuation and fresh-resume lifecycle, elapsed/last-event timestamps, failure reason, known attempts and bounded event history. Reuse existing observability retention; distinguish unavailable evidence, waiting, explicit cancellation, ambiguity and terminal failure. Do not invent a retry count. Recover only positively identified transient, non-mutating conditions with bounded budgets; never replay an uncertain send, override a refusal/access restriction, ignore a user draft or restart a deliberately stopped chat. Human intervention is a normal outcome, not a recovery failure. Provide useful notification when a task truly needs attention.
- [ ] **Live plan:** optional explicit ordered, bounded steps with stable IDs, status (pending / in progress / done / blocked) and short detail. Use Task Capsule revisions and existing exact-task UI; old capsules keep current completed/next semantics. One active step by default; no fabricated percentage or duplicate task executor. Show in Assistant and Tasks, clear when binding changes, read through MCP/CLI.
- [ ] **Step for you:** explicit bounded human action request with purpose, instructions, optional command and approved project context. Human completes/skips/replies in existing task surface; Telegram exact-task binding may present the same request. No command auto-execution or delegation of refused/unauthorized actions. Revision/ID checks prevent stale or duplicated responses. Resume only from a safe confirmed boundary; handle cancelled tasks and missing context.
- [ ] **Steering:** a human-owned, durable, bounded queue for extra instructions to the exact active task. Deliver at a verified safe conversation/turn boundary through existing chat bridge; preserve unsent drafts, order, stop/pause and provider approval/limit holds. Show queued/sent/cancelled/ambiguous; no re-send on uncertain receipt. No claim of mid-generation injection when the provider does not support it.

## Phase 2 — Multi-agent and goal-driven work

- [ ] **Concurrent chat limit:** one shared admission policy for admitted active work and delegated workers, configurable, explicit occupancy and queued state. No silent eviction or opening a duplicate conversation. Released slots, restart reconciliation, cancellation and user-controlled pause must be deterministic. A provider quota or safety stop cannot be circumvented by another chat/model.
- [ ] **Persistent Workers:** initially two parallel workers, configurable bounded limit. Parent/task/worker identity durable, exact conversation ownership, explicit model/effort from available provider choices, independent bounded brief and handoff, reuse an idle worker with its retained conversation, sleeping workers do not occupy active slots. Spawn, message, status, finish/cancel; no cross-family authority or silent browser-context fallback. Do not assume MCP caller identity from an untrusted task ID; prove or explicitly mediate through the trusted owner. Protect concurrent writes: independent scopes or read-only work, no arbitrary branch/worktree proliferation.
- [ ] **Goal Mode:** human-defined objective and completion criteria, bounded turn/time/attempt settings and explicit stop/pause; reuse Capsule checkpoints, admission and continuation; preserve existing manual mode. Finish is an evidence-based decision with explicit uncertainty/human-needed terminal states. Do not blindly send Continue, treat a silent conversation as done or bypass provider restrictions. No unlimited Loop Mode.
- [ ] **Reviewer Agent:** optional independent read-only worker with narrowly scoped task evidence/diff and explicit findings; reusable reviewer identity. Block unauthorized mutations in all tool routes, including shell and external plugins. Bound time and slots, report timeout/unavailable separately, preserve human stop; do not imply an unavailable reviewer approved anything. Main agent decides and records remediation before completion.

## Phase 3 — Developer workspace

- [ ] **Review:** right-side task/project review with actual Git or observed-edit diff, per-file additions/deletions and bounded content; distinguish task-attributed edits from project-wide changes and untracked files. Never claim shell changes were captured if not observed. Show baseline/HEAD and stale state, protect unrelated dirty files and secrets. First slice read-only. Any later restore must be explicit, conflict-aware, reversible where possible and scoped to verified files; no general rollback of external effects.
- [ ] **Terminal Dock:** read-only live output and duration for existing owned terminal/process sessions; bounded cursor/dropped-output semantics, exact task/project attribution where supported, clear global scope otherwise. Stop through existing manager and human confirmation where required. Do not add a shell route or duplicate PTY ownership.
- [ ] **Usage Dashboard:** show provider-reported usage/limits only from authorized, supported sources, labeled source/age/scope. Distinguish local Codex/Claude usage estimates or counts from reported quota and Local MCP metrics. No hidden endpoint scraping, credentials, misleading token estimates or quota evasion. Unsupported data is unavailable, not zero; opt-in for other-agent local log usage.

## Phase 4 — Extensibility and recurring work

- [ ] **Skills:** bounded SKILL.md packages, explicit enable/disable and selection, provenance, pinned/reviewable import/update, safe paths and size limits, preservation of user edits; treat skill content as untrusted instructions. Use existing Plugins workspace/Brain context review where appropriate. Do not auto-execute code from a skill or expand access.
- [ ] **Scheduled tasks:** explicit human schedule (one-time/recurring, timezone and missed-run policy), stable occurrence identity and durable delivery reservation, queue behind busy turns, enforce live pause/permissions, provider restrictions, no duplicate sends after restart. Status, next due time, cancel, run-now, local/Telegram notifications. Use existing task delivery owner; no background model calls without user opt-in.
- [ ] **General MCP Plugin Manager:** curated or explicit user-configured local/remote MCP endpoints, isolated lifecycle, review permissions and provenance, credentials in existing private secret storage, bounded schemas/tools/output/deadlines; no generic execution bridge, no auto-run unknown repo, collision/disabled/stale tool rejection, no cross-scope permission expansion, no replay of uncertain mutations. Brain remains optional and intact.
- [ ] **Automatic Plugin Refresh:** opt-in, exact installed connector identity, compare observable tool catalog/schema, defer while busy or approval pending, never change account or choose an ambiguous connector. Show pending/manual fallback and stop on unsupported UI/provider restriction. No automatic refresh loop.
- [ ] **Related folders:** explicit context-only associations for a project, bounded path/provenance metadata, existing access policy for reads, no working-directory or access-root widening. Editable by human and portable across restarts. Never silently traverse secrets or symlink escapes.

## Cross-cutting quality gates

- Small focused modules and existing authoritative stores. Persistent state migration is backwards compatible and fail-closed; atomic/revision-checked mutations, idempotent transport replay, explicit uncertainty. Reuse local observability and Janitor; no permanent transcript archive or private info in telemetry. All mutating paths recheck live access and stop state.
- UI quality: native coherent spacing, typography, light/dark, keyboard/focus and EN/TR parity; narrow windows, empty/busy/error/blocked states; no fake data or controls. Preserve real ChatGPT presentation and controls. Verify actual installed rendering, not just a synthetic DOM or another provider variant. User can disable optional automation without losing data.
- Existing typecheck, generated TS/JS parity, static checks, CodeQL and production build/signature gates; **no new repo test files**. Manual authorized real-device verification for each supported behavior and platform; include interrupted/restarted/ambiguous/denied scenarios using safe inputs. Record evidence and limitations rather than promising perfection. Mac Factory update through its normal source path; Windows through public managed installer after candidate admitted. Verify exact SHA, health, clean repo and four-target signed selector at rollout. Website/docs and any CWS package synchronized only when applicable.
- Keep this roadmap, Task Capsule and Equinox Brain in sync. Do not put progress logs in AGENTS.md. Stop at safe checkpoint before turn limit; continue from committed work. Final public 8.0 release requires all approved features implemented and verified or an explicit maintainer-approved scope change.

## Implementation checkpoints

- Plan approved; implementation starting with read-only recovery history, followed by bounded lifecycle diagnostics and human/plan/steering surfaces. No feature is marked complete until its acceptance evidence is recorded.

## Current correction and acceptance status (2026-12-02)

The original roadmap above is retained verbatim as the approved historical scope, not evidence that all work is complete. The maintainer explicitly directed removal of additional invented features and implementation of the original 16 features following the actual reference implementation. Where an original implementation prescription conflicts with this newer directive, use the reference behavior, preserving the existing 7.2 product boundaries. Do not introduce unrelated features, new approval workflows, paid model APIs or alternative architecture. Reference: Chat On Steroids commit `6488f3d23b7e5f8f520f66ce062749f7bee2cabe`. Public baseline: `6245db9`; first cleanup candidate: `9dacd75`. Live Windows validation is waived; four native builds remain required.

The independent 16-capability audit at 9dacd75 found the following remaining work. This table supersedes earlier implementation completion claims. Update each row only against source and actual verification.

| Approved capability | Remaining correction / implementation | Status |
|---|---|---|
| Recovery history | Project the retained Fresh Chat Resume browser start, browser failure and guard failure events with their saved reason codes, including source browser unavailable. Include the actual Auto Continue guard failure event. | Source corrected, installed acceptance open |
| Live plan | Allow display-only plan updates during delivery and Fresh Chat Resume. Keep the exact task, checkpoint revision and plan revision checks. | Source corrected, installed acceptance open |
| Step for you | Record Done/Skip directly with the exact task, step ID and checkpoint revision. The optional continuation still needs the exact saved chat and an eligible delivery boundary. | Source corrected, installed acceptance open |
| Steering | Use the existing poll and continuation owner to send queued instructions at an eligible idle boundary. A queued item alone permits an ordinary send. Preserve in-flight guards and leave unconfirmed attempts terminal. | Source corrected, installed acceptance open |
| Concurrent chat limit | Default off as upstream; count actual working chats, share limit with workers, use truthful occupancy and ordered waits. | Open |
| Persistent Workers | Agent spawn/message/reuse/result through authenticated caller identity; no manual proposal/start/wake ceremony. | Open |
| Goal Mode | Remove invented hard budget UI and clipboard workflow; preserve existing global turn/stop controls and normal continuation. | Open |
| Reviewer Agent | Same ChatGPT session/worker based read-only review and result; no external API. | Missing |
| Git review | Support actual scoped Git diff including initial repositories and supported ref comparison; no arbitrary SHA typing requirement. | Open |
| Terminal Dock | Existing owned-session read-only output; preserve the approved slice. | Source present; live acceptance open |
| Usage Dashboard | Actual supported usage data with scope/source labels and optional local Codex/Claude usage; not duplicated Local metrics. | Missing |
| Skills | Whole supported skill packages, import/update/selection without invented pinning/approval ritual. | Open |
| Scheduled tasks | Stable conversation identity across tab changes, recurrence and pause/run-now parity; no whole-schedule cancellation for one missed delivery. | Open |
| MCP Plugin Manager | Supported transports and catalog/permissions; remove extra global review locks, schema restrictions and transient failure approval rituals. | Open |
| Automatic Plugin Refresh | Exact connector discovery and observed provider catalog verification; remove unnecessary manual enrollment/hash ritual and unrelated busy blocks. | Open |
| Related folders | Context associations to existing authorized roots, including project roots, without expanding access. | Open |

Outside the roadmap: the general root-task Start saved task control and its local handler branch were removed. Worker start and the preexisting CLI/Telegram start paths are retained. Installed acceptance remains open. Do not restore the previously removed external API Reviewer, duplicate usage panel, mandatory uncertain-delivery review, lifetime task slots or worker/goal approval ceremonies.

The earlier cleanup scope is recorded in commit `9dacd75`; the source, original plan and historical evidence remain available in Git. No public release until explicitly authorized and actual acceptance is recorded.
