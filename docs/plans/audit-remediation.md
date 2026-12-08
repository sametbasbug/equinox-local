# Equinox Local 8 audit remediation

Baseline: Main `1e0fbad` (8.0.0). This is a corrective maintenance plan, not a feature roadmap. Findings must be verified against current source before changing behavior. Keep the single canonical repository, public installer and source Factory roles.

## Design constraints

- Preserve deliberate Full/selected Agent Access, agent HTTP profile management, explicitly configured private-network integrations, independent concurrent operations and the existing Emergency Stop. Do not introduce blanket host bans, global locks, extra generic approvals or a new policy engine.
- Fix real credential, user identity, path, integrity and state ownership boundaries. Fail closed on invalid security metadata without silently restricting valid requests. Distinguish deliberate new tool invocations from exact delivery replay.
- Preserve the native current-user IPC boundary, four native targets, signed Main publication, human release gate, external installer, configuration and user data. Do not revive retired update mechanisms.
- No new automated tests. Use existing checks, targeted disposable manual diagnostics and installed-platform verification. Consolidate changes before push. Keep at most two branches and two worktrees.
- New UX/features (Review actions, composer file references, shortcuts, terminal UI, drift reporting, onboarding, command palette, task search, per-project permissions, worktree UI) are deferred until corrective work is complete and reviewed separately. Existing provider selector correctness is in scope as a bug fix.

## Phase 1: Credential and transport boundaries

- [x] S1: bind credential retention to the actual HTTP authorization scope (origin, authentication type/header, base path, methods, permitted path prefixes and headers). Preserve agent profile management; narrowing or unrelated metadata edits should not require reauthorization. Reject or clear the credential for broadened/changed authority. Invalidate scoped response references when appropriate.
- [x] S2: validate attachment URL and every redirect before connecting; bounded redirects and deadline; disallow credentials in URLs and unsafe network targets for attachment imports, including DNS rebinding. Preserve normal public HTTPS downloads; do not ban deliberately configured local HTTP integrations.
- [x] S3: consistent Windows path segment validation (ADS, trailing dots/spaces, reserved aliases and case-insensitive protected names) across import/export and filesystem tools. Fail closed for invalid home binding; use os.homedir. Add genuine credential stores to protected roots without blocking normal project content.
- [x] S4 implementation: current-user CLI/Browser discovery ACL, timing-safe token validation, per-session randomized Browser pipe and mutual challenge-response. Desktop descriptor ACL admission uses the already-admitted native helper with identity-keyed short cache. No extra prompts.
- [ ] S4 platform verification: test actual Windows ACLs, signed installed desktop startup, native messaging reconnect/restart and unauthorized clients; review OS-level named-pipe DACL (Node does not expose a SID ACL setter). The private discovery secret and mutual proof are the application-level authentication boundary.
- [x] Other: close descriptor/path permission races and FIFO blocking; redact secret fields and known credential patterns without masking ordinary paths; verify Brain index target against protected state roots (external volumes remain valid); review auth partition permissions, external link loopback policy and top-level extension sender validation.

- [x] Public HTTP JSON redaction retains field context; opaque response references remain scoped. Brain vault/index protected path checks, auth-header permission policy, top-frame continuation sender and explicit local-link checks.
- [x] Atomically publish web-import settings without post-rename chmod; reject redirected settings and bound reads. Verify Brain ancestor overlap without changing ordinary agent path access. CLI reads validate bounded descriptor identity and expected endpoints; Windows CLI/status readers invoke the existing ACL verifier. Desktop reads verify file identity and size without extra hot-path subprocesses.
- [x] On the physical Windows device, confirmed inherited ACLs in the existing installation and verified private-directory migration, protection of an open descriptor before write, atomic rename and native ACL verification in a disposable directory.
- [ ] Validate the new installed desktop descriptor and Browser pipe handshake after publication. Do not claim installed verification until actual device checks pass.

## Phase 2: Runtime correctness and speed

- [x] Preserve completed exact scoped MCP request replay within existing TTL; never deduplicate independent requests by argument similarity.
- [x] Await project-aware handler in error normalization; release failed PTY cleanup promise for retry; keep socket error handling through destroy.
- [x] Fresh Resume restart reconnection window and exact native instance propagation. Do not cancel valid recoverable transitions prematurely.
- [x] Task Capsule copy-on-write persistence for every mutation, including multi-record/restart paths; no live state promotion before durable write.
- [x] Goal Reviewer uncertain receipt retirement and restart reconciliation.
- [x] Validate complete steering prompt before reservation without unnecessarily shrinking user message limits.
- [x] Remove unrelated lookup delay for ordinary workers and reviewer-permitted operations.
- [x] Reviewer-restricted operations: the shared HTTP transport cannot prove the origin of an unobserved request. Preserve its existing bounded evidence window only for the ambiguous restricted case during an active review; ordinary worker calls and reviewer-permitted operations bypass that wait. A transport-wide identity redesign is not required for this maintenance release.
- [x] Implement bounded owned backend shutdown; global command-history setting applied to all tabs; correct Windows Git/gh executable resolution; WebContents disposal checks and polling lifecycle; Peekaboo permission cache refresh/diagnostics; worker receipt retry/drop behavior with explicit failures; semantic provider stop detection with the existing geometry fallback. Installed UI validation remains pending.
- [x] Fix shutdown timers, native activity reporting, process wait timers and abandoned mutation path lock reservations; validate metadata reads through the existing bounded safe reader.
- [x] Normalize native-tool-activity route suffixes and cancel bounded retry timers on terminal replies.
- [x] Clear all continuation and fresh-resume monitor maps after in-flight ticks settle at shutdown. Native view destruction and terminal retry cleanup were handled in prior changes.

## Phase 3: Retired code and maintenance

- [x] Remove current runtime and UI Stable/A/B execution paths and six unreferenced/retired coordinator modules. Keep read-only ordinary developer source discovery; old managed layouts must migrate through the maintained signed installer. Replace retired workflow execution with a historical archive retaining diagnosis, owned-process cleanup and terminal-record retention.
- [x] Remove retired AppKit source producer (2,348 Swift lines); preserve exact legacy Source plist/wrapper and preferences migration, native helper builders and existing installed identity readers. Factory preparation is Electron-only.
- [x] Share the exact desktop/backend route policy while preserving the two native-only Brain lifecycle operations; remove unreachable GitHub routes and no-op authorization callback. Remove automatic Stable migration scheduling from the live runtime.
- [x] Remove retired Stable/A/B installer execution, worker, scheduler, journals, old smoke/recovery tools and obsolete Stable manifest writer; keep current signed Main key loader, archive/metadata admission, exact runtime health, historical pointer readers and uninstall/migration. Guardian is now read-only installed signed Main verification (five C# files); obsolete WPF/worker inspection modes removed from Job Object helper. Current Windows runtime supervisor remains in the Windows-specific package inputs.
- [ ] Native compile and installed verification of the reduced Guardian/Job Object binaries in both Windows targets.
- [x] Remove duplicated last-wins translation declarations and unused direct fast-uri dependency (SDK transitive dependency retained), unify Zod imports, pin Electron and PTY prereleases. Retain @types/debug, which is required by the Electron signing declarations in a clean dependency install.
- [x] Enable exactOptionalPropertyTypes and noUncheckedIndexedAccess for both Browser TypeScript projects; fix all compiler errors with explicit optional provider values, guarded indexed access and geometry validation.
- [x] Tighten unsafe ingress types at Control Center JSON dispatch, private installer health/identity parsing, and project path validation. Extract exact signed health from the retired update worker and share the route policy. Keep internal dependency adapters typed pragmatically; a wholesale conversion of every injected callback or arbitrary file split is not needed.

## Phase 4: Verification and documentation

- [x] Add existing static/type/generated-source checks to lightweight parallel PR/Main CI, including extension; candidate result requires successful static checks. Clean install with native postinstall disabled passed locally; no new tests.
- [ ] Verify GitHub native builds, static CI, actual signed publication and compare CI timings.
- [x] Refresh README, security model, architecture, updates, browser, CLI, contributing and mark the 8 roadmap historical.
- [x] Final document reconciliation: mark retired update plans historical, document current signed installer and read-only Guardian; prepare separate Browser 1.3.3 review candidate (unchanged ID/permissions). Website current installer copies do not change in this maintenance branch.
- [x] Real public HTTPS attachment download with DNS-pinned TLS passed; temporary boundary diagnostics verified status identity, credential permissions, symlink refusal and malformed desktop JSON.
- [ ] Verify Mac source Factory and public Windows installation, browser/IPC/continuity/terminal behavior, configuration preservation, and actual signed Main selector. Clean temporary diagnostic artifacts; squash merge and delete the working branch. Record remaining validation gaps explicitly.

Work is complete only when verified findings are fixed or explicitly justified as not applicable/deferred, and required publication/installed-state checks pass. This plan deliberately does not publish exploit demonstrations or private installation details.
