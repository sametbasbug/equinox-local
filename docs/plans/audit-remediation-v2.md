# Equinox Local second audit remediation

Baseline: Main `1c4aac7`. Corrective maintenance, approved 2026-12-08. Preserve the first audit's design constraints: Full/selected access, private integrations, intentional terminal execution, independent concurrency, no generic approvals, new tests or feature work. Verify each finding and avoid cosmetic refactors.

## 1. Security and platform regressions
- [x] H1 Browser upload: realpath policy parity, including protected paths and traversal.
- [ ] H2 Native Windows gate (implementation ready; native compilation and installed check pending): trusted internal binary discovery; safe batch command construction without blocking intentional project commands.
- [ ] H3 Desktop explicit file inputs/outputs (implementation and explicit URI/path review ready; installed verification pending): enforce existing root/path boundaries, not blanket network or application restrictions. Review URI dispatch.
- [x] H4 Source restart: private helper files, logs and lock; preserve restart lifecycle.
- [ ] H5 Include interactive PTY gate (package contract updated; installed check pending) in Windows packaging and runtime admission; verify installed interactive shell separately from finite commands.
- [ ] H6 Windows dev/source ACL helper (implementation ready; cold-start verification pending) admission and early read-only IPC readiness; no uncertain mutation replay.

## 2. Telegram correctness and responsiveness
- [ ] Typing (implementation ready; live verification pending) reflects fresh generation observations in all native Assistant tabs, independent of Turn Budget attribution, and preserves browser support.
- [x] Task picker row/label bounds; attachment failures must not block unrelated messages.
- [x] Keep API and download deadlines through response body; bounded queue capacity without discarding unprocessed messages; preserve durable offsets.
- [x] Check rich/long replies, whitespace, 429 retry hints, card length, shutdown and restart action reconciliation. Preserve exact task binding and one-human boundary.

## 3. Browser
- [ ] Per-tab attach singleflight (implementation and fresh-resume review ready; live concurrency pending) and active-operation lease; detach only when idle; clean network/ref state and avoid short inspection detach.
- [x] Align wait and after operation bridge deadlines to actual allowed durations.
- [x] Review restricted navigation/observations, secret URL handling, download ownership and Agent Browser profile pairing proof. Actual macOS and Windows Chrome process inventories classify personal and Agent profiles separately; new installed runtime confirmation remains pending.
- [x] Fix concurrent launch and ready-marker races without global serialization.

## 4. Runtime and smaller boundary fixes
- [x] Janitor project ID; Windows canonical paths and directory identity (including short aliases); log maintenance shell newline.
- [x] Review replay record replacement and identity; preserve exact delivery and uncertain mutation results. Bound unauthenticated IPC resource use; credential response invalidation, safe output redaction, trusted internal executable paths and winapp argument handling.
- [x] Review DST, workspace preview case handling, Turn Budget atomic writes and clock skew, Companion disposal, embedded chat permission lifecycle, observability/recovery shutdown, artifact quotas/size limits and task binding UI. Fix verified defects only.

## 5. Installer performance
- [ ] Measure Windows old executable preservation/stop phase (37s of 85s in last actual install) and activation (27.07s including health 13.59s). Identify specific waits/IO; optimize without weakening signature, ownership, rollback or configuration preservation. Record before/after timings on real Windows. Baseline sampling on the Windows PC: name-filtered CIM 3.586s, whole inventory 3.338s, PID-filtered CIM 3.474s, five shell processes. Installer now prioritizes shell roots and skips vanished PIDs before expensive CIM revalidation, preserving the exact live process ownership checks and final inventory; added two phase timing messages. Second optimization uses a live process handle and corroborates exact executable path and creation time (CIM microsecond precision) before terminating the already-classified process. Actual Windows PowerShell 5.1 admitted all five live shell identities in 1.78s and refused a mismatched creation timestamp; one filtered CIM inventory cost 3.88s on the same machine. The final full CIM inventory remains mandatory. Last activation: 13.59s health wait, including the independently required signed Guardian audit (4.76s measured separately); healthy authenticated exact-SHA status read took 380ms. Keep signature and whole-tree audit unchanged. Installed before/after timing remains pending.

## 6. Maintenance and delivery
- [x] Target native compilation/security checks by changed paths; preserve fast parallel CI and signed production gate. Extend existing static checks where practical, no new test suites.
- [x] Remove unreferenced native snapshot/rollback exports, retired browser-host scripts and HTTP health adapter; replace obsolete source TCP guard with exact owned IPC liveness. Retain active Dugite tooling, managed host registration and independent signed native admission. Reconcile reported missing Turkish strings and current architecture/security/update/CLI docs.
- [ ] Existing type/parity/static checks and relevant native builds; manual targeted validation on Mac Factory and Windows Public including interactive terminal and native Telegram typing.
- [ ] Consolidated squash merge, signed Main publication, exact Mac Factory upgrade and Windows public verification. Browser CWS ZIP only when required; maintainer submits. Record limitations, clean branch/worktree and temporary artifacts.

PR #479 and follow-up #480 passed their required checks and published signed four-target Main. Installed baseline `d77c89d` passed Mac Factory (11/11) and Windows Public (14/14) Doctor, including actual Windows PowerShell 5.1 and 7 interactive terminals and cleanup. The subsequent Windows install was reported at 96s, with retirement/preservation about 41s and activation 28.61s (health 15.28s); the first optimization did not demonstrate a speedup.

Follow-up measurements on actual Windows: full CIM 3.4–4.4s; name filtering did not materially improve latency. Across 15 live identities, Get-Process took 4.385–5.729s and direct GetProcessById took 0.095–0.841s with identical pinned-handle, image and creation-time checks. Reuse one pre-retirement inventory and require fresh final proof; an isolated real process retirement confirmed owned process termination, foreign process survival and rejection of mismatched creation time. Signed end-to-end timing remains required.

Both installed browser contexts on macOS and Windows paired and returned concurrent snapshots; identical read-only snapshots produced distinct fresh IDs. Windows Agent Browser shutdown reproduced a 5s inventory deadline failure: three cold native queries took 5.807–5.879s. Windows-specific bounded query, tree-stop and readiness deadlines address this without delaying successful calls or reducing ownership checks. Native generation observation was verified active; the typing result now records only a successful Telegram API receipt and exposes its timestamp in the existing inbox status. Live installed receipt and final signed follow-up validation remain pending. Exact duplicate mutation replay remains intentionally protected; an identical terminal result alone does not prove a replay defect.
