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

No fixes claimed at plan creation. Record completed groups and explicit conditional/deferred findings here as implementation and verification progress. Keep detailed operational receipts in the Task Capsule rather than this document.
