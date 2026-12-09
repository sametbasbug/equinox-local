# Third audit remediation

Scope: address confirmed defects without introducing new product features, blanket restrictions or unnecessary approval steps. Preserve intentional user permissions and existing ownership boundaries. Keep generated sources in sync and use existing checks plus focused manual verification.

## Implementation progress

- [x] H1: bound PNG decode preflight while preserving valid Adam7 images.
- [x] H2, H3: isolate Git discovery and enforce the configured terminal access on missing agent entry points.
- [x] H4: authorize desktop paths before probing; reject ambiguous shell/remote targets at the desktop dispatch boundary.
- [ ] H5, M1: literal PowerShell lookup and native command resolution improved; Windows compilation and argument behavior still need validation.
- [ ] C1, C2, H8: signed native uninstall identity and cleanup implemented; temporary Windows helper staging and retirement require platform verification before release.
- [x] H7, H11–H13: scheduled task battery behavior, initial preference persistence, hidden schedule validation and literal SSE replacement.
- [ ] H6/H9: PowerShell 5.1 numeric/quote forwarding corrected; Windows case/short-name aliases are now accepted only with matching normal filesystem identity; actual Windows validation remains.
- [x] H14: live Chrome at scrollY=1800 returned the visible ref at document y=2436.51; its cropped PNG matched the corresponding viewport pixels exactly. Do not change working snapshot/crop coordinates based on the report assumption. Drag target now uses the existing hit-test path and viewport bounds; validate this action separately.
- [x] M2: error and installer cache policy, security headers and bounded release redirect handling; local Worker checks passed.
- [x] M3: aggregate Turn Budget notices, bounded combined media, no self-evicted result references. Desktop calls already go through their own budgeted gateway; avoid an extra prepare and lift nested notices into the aggregate. Manual 20 MiB batch diagnostic confirmed readable retained reference.
- [x] M4–M7: discovery shell default, UTF-8 decoding, window-title handling and streaming archive extraction bounds; Windows-specific behavior still needs live verification.
- [ ] M8–M10: successful reinstalls record the exact completed retirement identity for retryable cleanup, while ambiguous or interrupted backups are preserved; PS5 tar/PID fixes, managed macOS tunnel reconnect, native Windows diagnostics, launcher object cleanup, macOS health budget and uninstall error propagation implemented. Live managed-platform verification remains.
- [ ] H10, M12: atomic Brain cache and bounded viewer shutdown implemented; existing search permissions preserved. HTTP reference expiry and object handling improved. Persisted config revision separated from loaded runtime authority; two consecutive saves and stale-revision rejection verified. Onboarding state mutations now serialize per state file; six simultaneous initializations created one state. Windows secrets-directory ACL protection, additional Python installation discovery and bounded temporary cleanup are implemented. PDF exact-character truncation and real PDF worker parsing verified; malformed PDF rejection confirmed. Worker parsing is isolated with bounded time and V8 heap; remaining platform verification is pending.
- [ ] M11: desktop status read-only replay implemented; tab/frame/wait/navigation/screenshot public URLs redact secret query and fragment keys, preserving exact internal snapshot identities. Public tab/frame/navigation/wait/screenshot projections reviewed; raw snapshot identity remains internal.
- [ ] M13: focused fields, saved task actions, root-dialog cancellation, HTTP draft preservation, Telegram token refresh, popup refresh ordering/select focus, Assistant overlay disposal, dialog sequence and CDP object/waiter cleanup implemented; new runtime/browser behavior needs live verification.
- [x] Low-priority source findings: JSON escaping, tile dimensions, complete writes, Factory config ownership, annotated tags, completed handoff file cleanup, verified stale socket links, screenshot cleanup, bounded CLI, shared wait deadline, receipt/limit validation, Windows port enumeration, process width, long bookmark names, disposed overlays, localization and listener cleanup. The alleged deleted native-app-host file still exists and is used. Legacy unmarked backup directories and unverified stale files are deliberately not deleted.
- [ ] Final consolidated verification, browser package/version, signed publication and installed runtime verification.

## Verification

Artifact stream writes now handle complete chunks through FileHandle.writeFile; sequential writes were verified.

Existing type checks, generated runtime/desktop/browser parity and static checks have passed during implementation. Focused manual checks confirmed normal and interlaced PNG region decoding, HTTP reference expiry/keys/bindings, isolated Brain engine cache preparation, and Worker cache/error/redirect policy. Site checks and deployment dry-run passed; no production deployment yet.

Windows live verification is outstanding (device powered off). Do not destructively uninstall an active user's installation merely to test the cleanup path. No new automated test suite is introduced.

The maintainer-approved task is also tracked by a native live plan. PR #485 squash-merged the first consolidated remediation into Main d04e218. Factory was refreshed and live native generation, conversation identity and turn identity are now recognized, with native-scoped Turn Budget and successful task rebind. Native Auto Continue delivered two consecutive continuations, including one after the Factory update. Browser live verification uses the existing Factory Chrome extension, not Store approval. The submitted Browser package remains unchanged; the new extension version and ZIP are prepared only after the browser changes are complete.

## Remaining platform validation and limits

- Windows device powered off: do not claim live execution, native compilation outside existing CI, actual uninstall or short-path behavior verified. Never uninstall the active user installation for a diagnostic.
- H5: literal executable resolution and CMD quoting are repaired. A batch script can deliberately unquote its own arguments; a caller-side global metacharacter ban would break valid commands and does not make arbitrary batch code trustworthy.
- H14: screenshot crop and viewport reference alignment were empirically correct before changes; drag actionability now shares the existing hit-test path. The existing Factory Chrome extension was reloaded from source. The controlled 1,500 CSS-pixel scroll fixture reproduced an empty viewport snapshot, incorrect ref crop and missing labels. The corrected code returned all four refs, completed pointer drag, matched actual blue target PNG pixels against the viewport and produced all four annotation labels. Public URL masking, confirmation dialog and two concurrent network-idle waits were also observed. The prior 1.3.5 package is preserved; the corrected candidate is 1.3.6. Store approval is a distribution requirement, not a Factory diagnostic prerequisite.
- A prior interrupted or unmarked reinstall backup is not automatically retired; completed backups require a matching durable marker and exact healthy signed identity.

## Live Browser follow-up

The original controlled page exposed viewport-versus-document coordinates on the running Chrome build. Use viewport-relative CDP box quads for viewport filtering/hit testing and add the root layout viewport offset only for root-session screenshot crops/annotations. Keep existing OOPIF mapping, which already produces root page coordinates. Manual diagnostics were performed in temporary tabs against a loopback-only process; all generated captures and owned tabs/processes were removed. No automated test files were added.
