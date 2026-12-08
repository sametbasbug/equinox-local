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
- [ ] S3: consistent Windows path segment validation (ADS, trailing dots/spaces, reserved aliases and case-insensitive protected names) across import/export and filesystem tools. Fail closed for invalid home binding; use os.homedir. Add genuine credential stores to protected roots without blocking normal project content.
- [ ] S4: current-user CLI discovery ACL and constant-time token checks; inspect named-pipe identity and existing native messaging trust, enforce a practical same-user authenticated boundary without extra user prompts. Bound connections where needed.
- [ ] Other: close descriptor/path permission races and FIFO blocking; redact secret fields and known credential patterns without masking ordinary paths; verify Brain index target against protected state roots (external volumes remain valid); review auth partition permissions, external link loopback policy and top-level extension sender validation.

## Phase 2: Runtime correctness and speed

- [x] Preserve completed exact scoped MCP request replay within existing TTL; never deduplicate independent requests by argument similarity.
- [x] Await project-aware handler in error normalization; release failed PTY cleanup promise for retry; keep socket error handling through destroy.
- [x] Fresh Resume restart reconnection window and exact native instance propagation. Do not cancel valid recoverable transitions prematurely.
- [x] Task Capsule copy-on-write persistence for every mutation, including multi-record/restart paths; no live state promotion before durable write.
- [x] Goal Reviewer uncertain receipt retirement and restart reconciliation.
- [ ] Validate complete steering prompt before reservation without unnecessarily shrinking user message limits.
- [ ] Remove unrelated Chrome MCP reviewer lookup delay while preserving reviewer admission when evidence arrives. Identify transport/provenance rather than treating every unknown request as reviewer.
- [ ] Bounded owned backend shutdown; global command-history setting applied to all tabs; correct Windows Git/gh executable resolution; WebContents disposal checks and polling lifecycle; Peekaboo permission cache refresh/diagnostics; worker receipt retry/drop behavior with explicit failures; provider stop detection resilient to UI changes.
- [ ] Review stale timers, quiet maps, native activity reporting, mutation lock waiter cleanup and platform path checks. Keep synchronization scoped to actual shared state.

## Phase 3: Retired code and maintenance

- [ ] Trace runtime, packaging, installer, recovery and CLI reachability before removing unused modules and retired Stable/A/B updater, Guardian/WPF, AppKit and workflow execution paths. Preserve necessary signed installed-state audit, ownership helpers, supported legacy settings/data migration and uninstall. Remove obsolete routes and no-op callbacks only with verified callers.
- [ ] Resolve duplicate translation keys, genuinely unused dependencies, mixed Zod imports, exact prerelease dependency pins and unsafe boundary types. Split oversized files by meaningful ownership where this simplifies maintenance; no wholesale cosmetic rewrite or arbitrary line-count goal.

## Phase 4: Verification and documentation

- [ ] Add existing static/type/generated-source checks to lightweight parallel PR/Main CI, including extension; avoid repeated installs/checks on critical path. No new tests. Verify native builds and actual signed publication; compare CI timings, not estimates.
- [ ] Synchronize README, security model, architecture, updates, browser, CLI, contributing and historical 8 plan with current implementation. Mark historical material as such, retain useful migration history; update website/factory documentation where applicable.
- [ ] Verify Mac source Factory and public Windows installation, browser/IPC/continuity/terminal behavior, configuration preservation, and actual signed Main selector. Clean temporary diagnostic artifacts; squash merge and delete the working branch. Record remaining validation gaps explicitly.

Work is complete only when verified findings are fixed or explicitly justified as not applicable/deferred, and required publication/installed-state checks pass. This plan deliberately does not publish exploit demonstrations or private installation details.
