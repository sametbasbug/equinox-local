# Harness efficiency and capability surface

## Goal

Make an unfamiliar agent productive immediately, reduce avoidable model round trips and context payloads, and remove legacy features that duplicate project-native tooling. Keep ChatGPT as the model host: MCP initialization instructions and tool descriptions are advisory, not a guaranteed system prompt or a model lifecycle hook.

## Implementation order

1. **Core discovery and execution.** Publish concise MCP server instructions and expose a small set of directly typed tools (terminal execution and process follow-up, task checkpoints/read/finish/continuation/fresh resume, project discovery, Brain recall and writing). Reuse the existing registry, schemas, permission and replay boundary, mutation locks, Turn Budget and runtime lifecycle. Keep existing domain gateways compatible during migration; advertise common browser/desktop operations without mandatory discovery calls. Refresh the connector once for schema changes and verify from a fresh chat, rather than assuming that ChatGPT consumes MCP initialize instructions.
2. **Continuity.** Let one checkpoint optionally arm the same bounded continuation using the exact task/chat binding. A successful checkpoint must survive an arm failure and report the failure explicitly. Keep explicit fresh-chat, cancellation, rebind and human review contracts; never send a continuation without the existing exact-turn checks. Improve timely task guidance without repeating it on every call.
3. **Result efficiency.** Remove duplicated terminal output and command echo from model-facing responses, retain useful cursor/exit/truncation/error metadata and explicit full-detail paths. Preserve human-visible command history and CLI compatibility. Evaluate structured response duplication at the real host boundary, including images. Prefer compact catalogs and filtered results; do not truncate safety-critical errors or hide uncertain outcomes.
4. **Legacy retirement.** Audit Release/Quality Gate and deployment consumers (MCP, CLI, Control Center, config, recovery/retention, documentation and private profiles). Remove obsolete general-purpose deployment/release workflows and their owned implementation only after dependency review. Keep native signed Main publication, installer/update integrity, user data, and independently useful browser/runtime primitives. Preserve historical records as data; do not delete credentials or user artifacts without explicit authorization.
5. **Capability rationalization.** Audit rarely needed diagnostics and browser/desktop overlaps. Keep distinct semantics and safety guards where needed; move administrative diagnostics out of the normal agent path, merge only genuine duplicates, and avoid introducing another generic execution engine. Check equivalent Windows behavior.
6. **Verification and rollout.** Measure required calls and serialized output for representative terminal, browser, memory and long-task workflows; record actual evidence from a fresh connector/Assistant session, not estimated token savings as measured fact. Run existing static/type/build/security gates in consolidated batches; no new test files. Verify installed Factory and public Windows before claiming cross-platform completion. No public publication or version promotion as part of a development checkpoint.

## Constraints

- One canonical product repository, existing MCP/CLI/runtime owners and single permission policy; no shadow agent loop or second backend.
- Never weaken replay, pause, exact conversation/turn identity, project access, authenticated HTTP, native bridge, signing or update guards.
- Preserve compatibility with cached gateway definitions until the connector migration is proven. Do not hide breaking schema changes.
- Favor fewer calls and smaller useful results over a target tool count. Keep documentation and human UI coherent.

## Implementation checkpoint

- Retired the release domain and its active private QA/deployment/visual hook wiring. GitHub connection status uses the existing bounded gh account check. Historical workflow records and retention remain; legacy workflow execution is no longer resumed. Older private module files/configuration are not deleted during migration.
- Default MCP catalogs prioritize everyday runtime/browser/integration operations; full catalogs and exact queries remain available. Browser compound post-action snapshot and native desktop quick-start guidance reduce separate discovery calls. Retired legacy workflow resume repair and removed the now-unused recipe/executor modules while retaining historical orphan cleanup/records.
