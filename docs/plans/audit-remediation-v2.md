# Equinox Local second audit remediation

Baseline: Main `1c4aac7`. Corrective maintenance, approved 2026-12-08. Preserve the first audit's design constraints: Full/selected access, private integrations, intentional terminal execution, independent concurrency, no generic approvals, new tests or feature work. Verify each finding and avoid cosmetic refactors.

## 1. Security and platform regressions
- [x] H1 Browser upload: realpath policy parity, including protected paths and traversal.
- [x] H2 Native Windows gate: trusted internal binary discovery and safe batch dispatch. The installed signed helper ignored a disposable current-directory executable shadow, ran an ordinary explicit batch file, and rejected an expansion-sensitive batch path.
- [x] H3 Desktop explicit file inputs/outputs: enforce existing root/path boundaries, not blanket network or application restrictions. Installed macOS dialog and Windows file URI requests to protected paths were rejected before dispatch; Windows search protocol dispatch was also rejected.
- [x] H4 Source restart: private helper files, logs and lock; preserve restart lifecycle.
- [x] H5 Interactive PTY gate: included in Windows packaging and runtime admission. Actual signed installation of the preceding corrective snapshot verified interactive Windows PowerShell 5.1 and PowerShell 7.7 and session cleanup; the follow-up snapshot retains the gate and passes Doctor.
- [x] H6 Windows dev/source ACL helper: source configures the verifier before creating the window; early installed read-only IPC requests are guarded during admission. On real Windows the verifier accepted a private disposable descriptor and rejected a missing descriptor. The complete Windows development-shell cold start was not run; the verification host uses the public installation.

## 2. Telegram correctness and responsiveness
- [x] Typing reflects fresh generation observations in all native Assistant tabs, independent of Turn Budget attribution, and preserves browser support. Installed Factory reported active native generation and a successful Telegram API typing receipt only 3.816s old.
- [x] Task picker row/label bounds; attachment failures must not block unrelated messages.
- [x] Keep API and download deadlines through response body; bounded queue capacity without discarding unprocessed messages; preserve durable offsets.
- [x] Check rich/long replies, whitespace, 429 retry hints, card length, shutdown and restart action reconciliation. Preserve exact task binding and one-human boundary.

## 3. Browser
- [x] Per-tab attach singleflight and active-operation lease; detach only when idle; clean network/ref state and avoid short inspection detach. Concurrent snapshots in both browser contexts passed on real macOS and Windows.
- [x] Align wait and after operation bridge deadlines to actual allowed durations.
- [x] Review restricted navigation/observations, secret URL handling, download ownership and Agent Browser profile pairing proof. Actual macOS and Windows Chrome process inventories classify personal and Agent profiles separately; installed browser contexts were independently confirmed; Windows follow-up Agent Browser shutdown succeeded without closing Your Browser.
- [x] Fix concurrent launch and ready-marker races without global serialization.

## 4. Runtime and smaller boundary fixes
- [x] Janitor project ID; Windows canonical paths and directory identity (including short aliases); log maintenance shell newline.
- [x] Review replay record replacement and identity; preserve exact delivery and uncertain mutation results. Bound unauthenticated IPC resource use; credential response invalidation, safe output redaction, trusted internal executable paths and winapp argument handling.
- [x] Review DST, workspace preview case handling, Turn Budget atomic writes and clock skew, Companion disposal, embedded chat permission lifecycle, observability/recovery shutdown, artifact quotas/size limits and task binding UI. Fix verified defects only.

## 5. Installer performance
- [x] Measure and reduce Windows old executable preservation/stop phase while preserving signature, exact live ownership, rollback and configuration. Full installed results are recorded below. Activation was measured but did not improve; retain independent signature/tree and health admission. No performance gain is claimed for activation.

## 6. Maintenance and delivery
- [x] Target native compilation/security checks by changed paths; preserve fast parallel CI and signed production gate. Extend existing static checks where practical, no new test suites.
- [x] Remove unreferenced native snapshot/rollback exports, retired browser-host scripts and HTTP health adapter; replace obsolete source TCP guard with exact owned IPC liveness. Retain active Dugite tooling, managed host registration and independent signed native admission. Reconcile reported missing Turkish strings and current architecture/security/update/CLI docs.
- [x] Existing type/parity/static checks, relevant native builds and targeted installed validation on Mac Factory and Windows Public, including interactive terminal and native Telegram typing.
- [x] Consolidated squash merges, signed Main publication, exact Mac Factory upgrade and Windows Public verification completed. Browser CWS ZIP prepared and unchanged; maintainer submits. Temporary diagnostics removed.

PR #479 and follow-up #480 passed their required checks and published signed four-target Main. Installed baseline `d77c89d` passed Mac Factory (11/11) and Windows Public (14/14) Doctor, including actual Windows PowerShell 5.1 and 7 interactive terminals and cleanup. The subsequent Windows install was reported at 96s, with retirement/preservation about 41s and activation 28.61s (health 15.28s); the first optimization did not demonstrate a speedup.

Follow-up measurements on actual Windows: full CIM 3.4–4.4s; name filtering did not materially improve latency. Across 15 live identities, Get-Process took 4.385–5.729s and direct GetProcessById took 0.095–0.841s with identical pinned-handle, image and creation-time checks. Reuse one pre-retirement inventory and require fresh final proof; an isolated real process retirement confirmed owned process termination, foreign process survival and rejection of mismatched creation time. Signed end-to-end measurement completed below.

Both installed browser contexts on macOS and Windows paired and returned concurrent snapshots; identical read-only snapshots produced distinct fresh IDs. Windows Agent Browser shutdown reproduced a 5s inventory deadline failure: three cold native queries took 5.807–5.879s. Windows-specific bounded query, tree-stop and readiness deadlines address this without delaying successful calls or reducing ownership checks. Native generation observation was verified active; the typing result now records only a successful Telegram API receipt and exposes its timestamp in the existing inbox status. Installed Factory returned a successful fresh typing API receipt during active native generation; the Telegram client display itself was not inspected. Exact duplicate mutation replay remains intentionally protected; an identical terminal result alone does not prove a replay defect.


## Installed verification and closeout

The corrective production snapshot is `101f634c2683573119aefb067c64f86b8da334de` (PR #481). All PR checks passed; exact-SHA Main run 48148470965 built, admitted, approved and published all four native targets. The production pointer's Ed25519 signature and exact source were verified for all targets. The website PowerShell installer matched the repository and parsed successfully in Windows PowerShell 5.1.

Actual Windows PowerShell 5.1 external signed reinstall results (elapsed seconds; console phase boundaries rounded to whole seconds):

| Measurement | Original | Prior follow-up | Final |
| --- | ---: | ---: | ---: |
| Total | 85 | 96 | 75.55 |
| Old executable retirement/preservation | 37 | 41 | 13 |
| Activation | 27.07 | 28.61 | 30.77 |
| Exact runtime health wait | 13.59 | 15.28 | 15.72 |

The final install started retirement at +28s, captured inventory at +33s, stopped processes and preserved roots at +41s, placed the payload at +42s and finished at +75s. Download speed varied between runs; the retirement measurement, not an isolated microbenchmark, establishes the specific improvement. The final run reduced that phase by about 68% relative to the prior follow-up. Activation was slightly slower; no security check was removed. An initial diagnostic wrapper invoked the installer with the wrong PowerShell script scope and stopped before retirement; the corrected file invocation completed successfully. This was a diagnostic-wrapper error, not a failure of the installed product.

Windows Public Doctor 14/14 admitted the exact signed running snapshot. Agent Browser opened a page and shut down using its normal operation; the isolated context disconnected and Your Browser stayed connected. Mac Factory completed its Source refresh to the same product SHA, its wrapper passed strict code-signature verification, and Doctor reported 11/11. The live authenticated Telegram status returned HTTP 200 with a fresh successful typing receipt while native generation was active.

Remaining verification limits: no full Windows development-shell cold-start scenario or visual Telegram-client typing observation was performed. The ACL verifier itself was exercised on real Windows and the source initialization order was reviewed. Actual provider calls reused a request identity on identical terminal inputs; runtime telemetry confirmed exact mutation receipt replay. An isolated authenticated SDK ingress diagnostic showed fresh settled reads, independent distinct-ID invocations and preservation of exact mutation replay. This is not grounds to weaken mutation safety, since genuine delivery retries cannot be distinguished from an intentional same-ID invocation. No new automated test suite or product feature was added.
