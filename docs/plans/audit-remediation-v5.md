# Fifth technical audit remediation

Baseline: `bacc92e` (2026-12-10). Scope: confirmed correctness, recovery, platform compatibility, and distribution defects from the fifth audit. Preserve existing architecture, access boundaries, independent concurrency, and published update contracts. No new automated test suites, blanket locks, or additional user approvals.

## Work sequence

- [x] Browser transport and tool receipts (H1, H6, H7, M4): recover an explicitly disconnected native port, prevent silent frame eviction, align screenshot budgets, retain outcome metadata across the supported result size, and verify frame hit-testing.
- [x] Task lifecycle and Assistant (H2–H5, H9, M6–M8): distinguish temporary capacity from failed review delivery, avoid stale queue head blocking, reconcile Goal/checkpoint/steering and budget state, use foreground task identity without changing primary ownership, preserve reviewer role evidence, bound list responses and retain command history.
- [x] Platform and distribution (H8, H10–H12, M1–M3, M5, M8–M9): protect active repair, cover actual native packaging inputs, use bounded and verified file I/O, correct native planning failure propagation, verify production retention environment, and address reproducible platform issues. Preserve the existing cross-workflow concurrency group; GitHub groups are repository-wide. Check active callers before repairing legacy helpers; do not restore retired update machinery. Reviewer is advisory, not a terminal sandbox.
- [x] Remaining low-priority findings and website: fix substantiated issues with focused changes; document any rejected or deferred findings and reasons. Avoid speculative refactoring. Keep translations and accessibility consistent.
- [ ] Regenerate affected tracked JavaScript, run existing static/type/parity and relevant build/security checks, perform targeted manual verification, squash merge, refresh the active Factory and verify exact identity/health. Prepare changed extension for maintainer-controlled store submission; do not independently publish a numbered release.

## Implementation and verification

- Browser transport and receipts: `cad4f9d`; task admission, Goal/Reviewer and checkpoint lifecycle: `3cc083c`; bounded task list and activity history: `3e221b0`; source pointer, bounded I/O and CI planning: `7d634a4`.
- Platform/native contract and low-priority runtime fixes: `4f6b310`, `58ff8e6`, `42e4337`, `a4573e8`. CI action SHA pinning and website translations, contrast, headings and contact layout: `38da9d4`.
- Local checks passed: `npm run check` (202 JS modules and four shell scripts), `npm run typecheck` (three projects), all four typed parity checks (139 runtime, 23 desktop, five Browser, 24 tooling files), and website `npm run check` (13 pages). Native Windows execution is not established by these checks.
- H12: retention now uses the existing branch-restricted main-production environment. R2 keys remain repository-level secrets until their owner migrates or rotates them into that environment; their scope is not claimed to have changed.
- M9: GitHub concurrency groups are repository-wide; retain the shared group. The retired standalone source-pointer signing path and unused native A/B pointer transition are not revived. Active signed Main publication already authenticates the pointer and archive bytes; its archive inventory is now checked in the publisher too.
- M8: supported fresh installers stop the owner and preserve the previous main-update tree before staging; a collision outside that path fails closed rather than adding a destructive generic cleanup of partial stores.
- Reviewer is advisory, not a filesystem sandbox. No new tests or approval barriers were introduced. Browser version advances to 1.3.8 for maintainer-controlled Store submission; EL version is unchanged.

## Completion evidence

PR checks, squash merge, Factory identity and health, native/live verification and the exact merged Browser package remain to be recorded.
