# Third audit remediation

Scope: address confirmed defects without introducing new product features, blanket restrictions or unnecessary approval steps. Preserve intentional user permissions and existing ownership boundaries. Keep generated sources in sync and use existing checks plus focused manual verification.

## Implementation progress

- [x] H1: bound PNG decode preflight while preserving valid Adam7 images.
- [x] H2, H3: isolate Git discovery and enforce the configured terminal access on missing agent entry points.
- [x] H4: authorize desktop paths before probing; reject ambiguous shell/remote targets at the desktop dispatch boundary.
- [ ] H5, M1: literal PowerShell lookup and native command resolution improved; Windows compilation and argument behavior still need validation.
- [ ] C1, C2, H8: signed native uninstall identity and cleanup implemented; temporary Windows helper staging and retirement require platform verification before release.
- [x] H7, H11–H13: scheduled task battery behavior, initial preference persistence, hidden schedule validation and literal SSE replacement.
- [ ] H6/H9: PowerShell 5.1 numeric/quote forwarding corrected; Windows live validation and canonical path aliases remain.
- [ ] H14: live Chrome at scrollY=1800 returned the visible ref at document y=2436.51; its cropped PNG matched the corresponding viewport pixels exactly. Do not change working snapshot/crop coordinates based on the report assumption. Drag target now uses the existing hit-test path and viewport bounds; validate this action separately.
- [x] M2: error and installer cache policy, security headers and bounded release redirect handling; local Worker checks passed.
- [x] M3: aggregate Turn Budget notices, bounded combined media, no self-evicted result references. Desktop calls already go through their own budgeted gateway; avoid an extra prepare and lift nested notices into the aggregate. Manual 20 MiB batch diagnostic confirmed readable retained reference.
- [x] M4–M7: discovery shell default, UTF-8 decoding, window-title handling and streaming archive extraction bounds; Windows-specific behavior still needs live verification.
- [ ] M8–M10: installer recovery, supervisor routing/reconnect and native diagnostic path. Launcher .obj cleanup, macOS health budget and uninstall error propagation implemented.
- [ ] H10, M12: atomic Brain cache and bounded viewer shutdown implemented; existing search permissions preserved. HTTP reference expiry and object handling improved. Persisted config revision separated from loaded runtime authority; two consecutive saves and stale-revision rejection verified. Onboarding state mutations now serialize per state file; six simultaneous initializations created one state. Windows secrets-directory ACL protection, additional Python installation discovery and bounded temporary cleanup are implemented. PDF exact-character truncation semantics verified; CPU isolation/time budget and remaining platform verification are pending.
- [ ] M11: desktop status read-only replay implemented; tab/frame/wait/navigation/screenshot public URLs redact secret query and fragment keys, preserving exact internal snapshot identities. Final public output review remains.
- [ ] M13: focused fields, saved task actions, root-dialog cancellation, HTTP draft preservation, Telegram token refresh, popup refresh ordering/select focus, Assistant overlay disposal, dialog sequence and CDP object/waiter cleanup implemented; new runtime/browser behavior needs live verification.
- [ ] Low-priority findings: verify actual impact and fix confirmed defects without speculative complexity.
- [ ] Final consolidated verification, browser package/version, signed publication and installed runtime verification.

## Verification

Artifact stream writes now handle complete chunks through FileHandle.writeFile; sequential writes were verified.

Existing type checks, generated runtime/desktop/browser parity and static checks have passed during implementation. Focused manual checks confirmed normal and interlaced PNG region decoding, HTTP reference expiry/keys/bindings, isolated Brain engine cache preparation, and Worker cache/error/redirect policy. Site checks and deployment dry-run passed; no production deployment yet.

Windows live verification is outstanding (device powered off). Do not destructively uninstall an active user's installation merely to test the cleanup path. No new automated test suite is introduced.

The maintainer-approved task is also tracked by a native live plan. Local commits are consolidated into a single review/publication after implementation. The submitted Browser package remains unchanged; the new extension version and ZIP are prepared only after the browser changes are complete.
