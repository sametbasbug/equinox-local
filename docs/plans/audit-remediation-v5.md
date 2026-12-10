# Fifth technical audit remediation

Baseline: `bacc92e` (2026-12-10). Scope: confirmed correctness, recovery, platform compatibility, and distribution defects from the fifth audit. Preserve existing architecture, access boundaries, independent concurrency, and published update contracts. No new automated test suites, blanket locks, or additional user approvals.

## Work sequence

- [ ] Browser transport and tool receipts (H1, H6, H7, M4): recover an explicitly disconnected native port, prevent silent frame eviction, align screenshot budgets, retain outcome metadata across the supported result size, and verify frame hit-testing.
- [ ] Task lifecycle and Assistant (H2–H5, H9, M6–M8): distinguish temporary capacity from failed review delivery, avoid stale queue head blocking, reconcile Goal/checkpoint/steering and budget state, use foreground task identity without changing primary ownership, preserve reviewer role evidence, bound list responses and retain command history.
- [ ] Platform and distribution (H8, H10–H12, M1–M3, M5, M8–M9): protect active repair, cover actual native packaging inputs, use bounded and verified file I/O, correct native planning failure propagation, verify production retention environment, and address reproducible platform issues. Preserve the existing cross-workflow concurrency group; GitHub groups are repository-wide. Check active callers before repairing legacy helpers; do not restore retired update machinery. Reviewer is advisory, not a terminal sandbox.
- [ ] Remaining low-priority findings and website: fix substantiated issues with focused changes; document any rejected or deferred findings and reasons. Avoid speculative refactoring. Keep translations and accessibility consistent.
- [ ] Regenerate affected tracked JavaScript, run existing static/type/parity and relevant build/security checks, perform targeted manual verification, squash merge, refresh the active Factory and verify exact identity/health. Prepare changed extension for maintainer-controlled store submission; do not independently publish a numbered release.

Record actual verification and unresolved platform limitations here as work progresses. No claim of live reproduction from source inspection alone.
