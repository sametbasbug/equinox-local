# Third audit remediation

Scope: address confirmed defects without introducing new product features, blanket restrictions or unnecessary approval steps. Preserve intentional user permissions and existing ownership boundaries. Keep generated sources in sync and use existing checks plus focused manual verification.

## Implementation progress

- [x] H1: bound PNG decode preflight while preserving valid Adam7 images.
- [x] H2, H3: isolate Git discovery and enforce the configured terminal access on missing agent entry points.
- [x] H4: authorize desktop paths before probing; reject ambiguous shell/remote targets at the desktop dispatch boundary.
- [ ] H5, M1: literal PowerShell lookup and native command resolution improved; Windows compilation and argument behavior still need validation.
- [ ] C1, C2, H8: signed native uninstall identity and cleanup implemented; temporary Windows helper staging and retirement require platform verification before release.
- [x] H7, H11–H13: scheduled task battery behavior, initial preference persistence, hidden schedule validation and literal SSE replacement.
- [ ] H6, H9, H14: remaining Windows CLI/path handling and browser coordinate findings.
- [x] M2: error and installer cache policy, security headers and bounded release redirect handling; local Worker checks passed.
- [ ] M3: batch budget, retained results and media handling.
- [x] M4–M7: discovery shell default, UTF-8 decoding, window-title handling and streaming archive extraction bounds; Windows-specific behavior still needs live verification.
- [ ] M8–M10: installer recovery, supervisor routing/reconnect and packaging/diagnostic findings. macOS uninstall errors now propagate.
- [ ] H10, M12: atomic Brain cache and bounded viewer shutdown implemented; existing search permissions preserved. HTTP reference expiry and object handling improved. Remaining configuration, onboarding, PDF and platform cleanup findings require review.
- [ ] M11: explicit desktop status read-only replay implemented; URL projection/redaction and other replay cases require review.
- [ ] M13: focused fields, saved task actions and root-dialog cancellation corrected; remaining UI and browser lifecycle findings.
- [ ] Low-priority findings: verify actual impact and fix confirmed defects without speculative complexity.
- [ ] Final consolidated verification, browser package/version, signed publication and installed runtime verification.

## Verification

Existing type checks, generated runtime/desktop/browser parity and static checks have passed during implementation. Focused manual checks confirmed normal and interlaced PNG region decoding, HTTP reference expiry/keys/bindings, isolated Brain engine cache preparation, and Worker cache/error/redirect policy. Site checks and deployment dry-run passed; no production deployment yet.

Windows live verification is outstanding. Do not destructively uninstall an active user's installation merely to test the cleanup path. No new automated test suite is introduced.
