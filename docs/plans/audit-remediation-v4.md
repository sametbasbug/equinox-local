# Fourth technical audit remediation

Baseline: audit at `3fa0261`; implementation starts at `00e3ec0`. Findings are tracked by the fourth audit's H1–H13 and M1–M8 identifiers. Recheck each against the current source before changing it.

## Approach

Correct verified failures with existing ownership, transport and access contracts. Preserve deliberate agent access, independent concurrent operations, normal terminal behavior, existing output capacity and product functionality. Do not add blanket locks, command bans, approval prompts, parallel infrastructure or automated tests. Treat conditional findings as such; do not silently hide operational failures.

## Work sequence

- [ ] Core control and lifecycle: H3 Emergency Stop recovery; H7 idle/native budget ownership; H8 close/update recovery; M3 stream failures; M4 task ownership, limits, worker normalization, primary view and settings consistency; M8 lifecycle and recovery counters.
- [ ] Windows reliability: H1 port query; H2 uninstall handoff, temporary identity and cleanup; H9 tunnel reconnect; H11 pipe lifecycle; H10 short-path handling; M1 uninstall error propagation; relevant native/CLI findings in M7 and low-priority section. Preserve exact ownership and avoid destructive uninstall of the active installation.
- [ ] Git review and security: H4 restore review on managed installations using an available trusted Git executable without a mandatory new prerequisite; H5 safe read-only Git inspection using the existing review protections; H10 file identity checks; M5 workspace paths; M6 diagnosis, redaction and history; M7 credential environment and native handles. M2 port authorization: verify whether the capability is still exposed and preserve intended access rather than creating a new gate.
- [ ] Browser transport: H6 respect Chrome's directional message limit while preserving large legitimate payloads and compatibility with deployed extension; close/error handling and auth rejection in M7; M2 same-origin iframe hover; low-priority continuation selector. Use the existing bridge, not another backend.
- [ ] Presentation and performance: H12 commentary visibility and SSE wrapper handling; H13 MCP result authority and string decoding; M8 terminal receipts, bounded rendering, preload lifetime, model selector, website navigation and installer mirror checks. Handle remaining low-priority findings where verified; avoid cosmetic churn.
- [ ] Consolidated checks: affected generated-source builds, existing check/typecheck/parity, website check/dry-run where relevant, native CI and CodeQL. Keep one working branch and worktree, consolidate pushes by coherent checkpoint. Verify installed Mac Factory and public Windows behavior; distinguish build results from live observations. Package extension only after its changes are complete; maintainer submits CWS. Protected publication remains separate.

## Current implementation

Local implementation, pending consolidated review and installed validation:

- H1, H3, H7, M1, M4, H13: core runtime/agent control, task ownership, turn budgets, uninstall failure propagation and inline MCP protocol result authority (`8494741`).
- H4–H6 and M7 native-message transport: optional installed Git, shared read-only inspection, negotiated chunking with legacy fallback and host authentication/status handling (`4314c03`). Git lookup now uses trusted known installation locations rather than arbitrary PATH entries; nonstandard Git installs outside those locations may not be discovered. Recheck native-message limits, reassembly and deployed-extension compatibility before merge.
- H10, M5, M6: file identity/short paths, workspace Git exclusion and screenshot directories, Doctor/diagnosis/repair/history (`ad48bbc`).
- H2, H8, H9, H11, M3 and lifecycle portions of M8: uninstall cleanup and coordinated matched-version Windows pipe protocol, shutdown/restart recovery, authenticated tunnel metadata probe before reconnect, stream errors and recovery counter (`12cfd7b`). The probe establishes reachability and read authorization, not full tunnel readiness. Native Windows compilation and live verification remain required.
- H12, M2 iframe hit testing, M8 presentation/site: retained-commentary revocations and SSE wrapping, frame-local hit testing, inline receipts/render bounds, model picker dismissal, mobile install navigation and ZIP helper parity (`89b8fc9`). Preserve `port_status` as the deliberately separate, read-only loopback capability; do not introduce a terminal permission prerequisite.
- M7 native capture/launcher plus selected low-priority items: capture error exit, autorelease pool, background-safe color, process PID deduplication, Windows host reparse-file rejection and non-release working directory, Turkish stop selector, localized privacy caching and site documentation (`2e86c1d`). Native Windows job helper and remaining low-priority findings still need review. Additional path, CLI timeout, Guardian regex, dock sorting and Task Capsule retry corrections are in this checkpoint.

Existing TypeScript builds/parity, typecheck, static checks, website integrity and macOS Swift/C syntax/type checks passed for the respective groups. These are not live verification. No new automated tests, pushes, PRs, signed releases, Factory update or Windows deployment have been performed yet. Finish remaining findings and consolidate checks before publication.
