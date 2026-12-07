# AGENTS.md

## Scope

These instructions apply to the entire Equinox Local canonical product repository unless a deeper `AGENTS.md` overrides them.

## Source ownership

- `sametbasbug/equinox-local` is the one canonical product source. Start all product features/fixes, platform/native work, installer/update changes and contributor PRs here; target this repository's `main`.
- Private factory/ops tooling is a client of this checkout by canonical repository identity and exact SHA. It may provide credentials integration and authorized publication orchestration externally; ordinary product development and build must not require it. Do not restore retired private QA/release/deployment runtime hooks.
- Do not edit a private product mirror, export a second writable source tree, backport product commits to factory, or graft private Git history into this repository. Keep the existing public history and AGPL-3.0-only boundary.
- A factory installation is a local configuration/profile role, not another product lineage. Keep machine-local config, persistent state and secrets outside tracked source; legacy composition configuration must not make the default public runtime depend on private files.
- Canonical repository ownership does not enable main-tracking updates by itself, change stable users' channel, authorize publication, or promote the unreleased development version.

## Product boundaries

- Equinox Browser is the only public/product browser automation route. It serves two isolated contexts through the same extension/Native Messaging engine: Agent Browser is the default and Your Browser is explicit personal Chrome. Never add silent cross-context fallback, alternate user-Chrome automation paths, generic CDP fallbacks, or a second QA browser backend.
- The Electron 7.0.0 Control Center runs packaged HTML/CSS/JS through a fixed read-only `equinox://control/` scheme and current-user authenticated IPC. Never reintroduce a browser-accessible HTTP dashboard or TCP management listener. Existing port configuration fields are read only as historical config schema and must not start a server.
- The native Electron Control Center uses the existing current-user token-authenticated private IPC bridge with explicit operation allowlists, validation/revision/mutation guards and single-owner admission. Older rollback artifacts may expose legacy HTTP while running their own historical releases, but the current release must not. Never expose a generic shell, arbitrary URL proxy or arbitrary-command backend.
- Project and folder access follows the loaded Full/selected Agent Access mode and remains path-contained and fail-closed. Selected mode is limited to configured roots; Full mode may use contained home/absolute folders while filesystem root, protected credential/application-secret areas, traversal and symlink escape remain blocked. Preserve SHA guards, mutation locks, and bounded I/O.
- Never expose credentials, update-signing secrets, runtime keys, private tokens, raw observability storage paths, or sensitive machine details through MCP, APIs, UI, or logs.
- Keep product source generic. Machine-specific project names, local paths, personal credentials, and private deployment configuration do not belong in the public repository.
- Optional capabilities must fail independently. Telegram, macOS Peekaboo and other optional integrations must not block the core runtime. On Windows the pinned winapp desktop bridge is required and its unavailability must be surfaced as Attention without preventing diagnosis or repair. Equinox Browser is a required product component for fresh managed onboarding and the supported ChatGPT Web continuity/browser path.
- macOS Screen Recording and Accessibility permissions belong only to the stable `Equinox Local.app` identity (`dev.equinox.local`). Peekaboo is an internal local/no-remote desktop engine; do not create a separate Peekaboo/Bridge/Terminal/Node TCC permission path.
- Telegram must preserve the one-human boundary: pairing accepts only an explicitly confirmed private `/start` user, groups/channels and unpaired users are rejected, the agent cannot select another recipient, update offsets/task-action reservations are restart-safe, and no generic inbox/read operation is exposed to agents. Inbound Telegram chat data may reach ChatGPT only through an explicit exact Task Chat binding. Unbound normal messages must not guess or create a destination. `/tasks` is the chat switcher and may explicitly create a **New task**; only that task-creation flow may open one new root ChatGPT conversation and bind it to the new Task Capsule. Task-bound Chat Bridge messages may include `task_id` and an exact downloaded `local_file` path. Do not add attachment-resolver capability/protocol layers just to hide a path the agent already has Local access to. Task-card replies remain bounded Task Capsule `humanInput`; their attachment reader stays exact-task scoped. Location changes affect only future downloads; preserve historical attachment roots and never silently auto-delete user-visible Telegram downloads. Outbound files must reuse the normal Local file-export access policy. Callbacks must match both route token and message ID, and ambiguous mutations are never auto-replayed.
- Chrome Web Store owns Equinox Browser distribution and updates. The Equinox Local updater must not overwrite or sideload the extension.
- Public Equinox Local installation must not require a paid Apple Developer Program membership, Developer ID certificate, notarization, Mac App Store submission, or `.pkg` installer. Preserve the user-level HTTPS bootstrap model unless the project explicitly changes direction.

## Development workflow

- Inspect `git status` before editing and preserve existing dirty work. Never reset, discard, or overwrite unrelated changes casually.
- Work on `equinox/` branches; do not commit directly to `main`.
- Prefer focused changes and existing modules/APIs over parallel implementations.
- Keep agent execution friction low: independent registered operations, including mutations and terminal commands, can run concurrently under their existing access controls. Do not add read-only-only batch allowlists, blanket locks, repeated approvals or content-based deduplication that conflates distinct intentional requests. Synchronize actual shared resources, preserve exact delivery identity and human-selected access/Emergency Stop, and let callers sequence dependent work.
- Keep capability discovery optional: known operations execute directly; unfamiliar intent searches across all current domains and returns usable live schemas. Keep platform intent hints and examples aligned with real registered operations; never make agents repeat catalog lookup or silently dispatch a guessed action.
- Keep shared command guidance platform-aware: finite `terminal_exec` uses `/bin/zsh -lc` on macOS and noninteractive `powershell.exe` on Windows, while interactive Terminal exposes only the shells supported by that host. Do not hardcode POSIX/zsh syntax or macOS TTY ownership assumptions into shared Windows-capable workflows; branch explicitly when shell syntax or lifecycle ownership is platform-specific.
- Windows terminal shell choice defaults to OS-provided PowerShell 5.1. The agent may explicitly select separately installed PowerShell 7 with `shell: "pwsh"` in `terminal_exec` and `terminal_start`; do not bundle or install PS7, search untrusted PATH aliases, or silently downgrade an explicit PS7 request.
- Windows terminal/process tools must not flash user-visible PowerShell/CMD windows during agent operations. Keep Job Object-managed finite/background commands hidden and keep interactive terminals inside their owned ConPTY; verify in a real desktop session, not only headless CI.
- Treat MCP delivery replay as a lifecycle invariant: transport/orchestration redelivery of one exposed tool invocation must reuse the original invocation/result and must not repeat side effects. A genuinely new identical invocation must remain possible.
- When modifying an already-dirty file, inspect its current diff first and preserve unfinished work.
- Do not merge to `main`, create a public release, publish Equinox Browser, or submit Chrome Web Store changes without explicit maintainer authorization.
- Managed install/update work must preserve source-checkout development behavior rather than replacing it in place.
- Ordinary managed-source bootstrap/update must not depend on ambient system Git, npm, Homebrew, Xcode Command Line Tools, Visual Studio build tools, or user PATH discovery. Use product-owned pinned update tooling; the M8 design uses a cross-platform embedded Git distribution plus pinned Node-distribution npm, invoked by absolute product-owned paths. Native dependency installation must use admitted prebuilt payloads and fail closed rather than compiling on the user machine.

## Build and distribution

- The maintainer permanently removed automated tests and acceptance/smoke suites. Do not author or restore test files. Static validation, typechecks, security analysis and production builds remain permitted.
- Retain required native platform packaging, signed Main release publication and production Ed25519/hash/source-integrity checks. Do not downgrade runtime or distribution security checks as a substitute for tests.
- Static code inspection is allowed. No build, installation or health claim may be made without actual evidence.
- Inspect installed macOS app Info.plist files using read-only Python plistlib or PlistBuddy.
  Never run plutil -extract ... json without an explicit stdout destination (-o -)
  on an installed bundle: it can overwrite the input plist and invalidate the
  Factory's on-disk signature. Verify Source-role identity and a strict deep
  code signature after any authorized bundle repair.
- After a successful Equinox Local runtime restart, do not invoke another Equinox Local tool in the same assistant turn. Verify only in a fresh turn.
- After `update_runtime` successfully schedules a local Factory or public signed update, invoke no more Equinox Local tools in that assistant turn; immediately provide the user a final status. Confirm the installed version and health only in a fresh turn. A no-update result does not enter this boundary.

## Architecture references

- `README.md` describes the supported public product surface.
- `docs/architecture.md` is the public architecture reference.
- `SECURITY.md` defines vulnerability-reporting expectations.
- Historical implementation ideas or private development infrastructure must not be reintroduced merely because similar code or terminology appears in old discussions or commits.

## Approved one-Main distribution consolidation (2026-10-27)

The maintainer approved replacing the existing separate Stable/Main/A-B update machinery with **the same external signed PowerShell/shell installer** for both Control Center Update and terminal install/repair, sourcing the latest signed/validated Main commit SHA independent of manually numbered GitHub Releases. The former plans are historical references for security invariants, not authorization to restore a second updater. The phased implementation and proof requirements are tracked in [`docs/plans/one-main-one-installer-one-repo.md`](docs/plans/one-main-one-installer-one-repo.md). The production-signed Main publisher and the original external macOS/Windows installers now serve both initial installation and Control Center updates; preserve the live Ed25519/archive/source-identity gates. Website sources and Cloudflare production Builds live in this public repository under `website/`. The former standalone website source repository was deleted after migration verification; `website/AGENTS.md` applies to website changes. Mac mini private Factory composition/keys must remain external and must never be committed here.

## Maintainer directive (2026-10-28): direct signed reinstall only

All new Main updates and repair actions must invoke the same existing external signed OS installer as first install. Reinstall only owned program files; preserve settings and user data. Do not build or extend a Guardian update engine, rollback engine or A/B updater. The existing runtime shell may keep unrelated runtime helpers until separately retired. The maintainer permanently removed tests and forbids writing new ones. Finish code before the consolidated push; native build and signed publication gates remain. Do not claim unexecuted validation.

## Maintainer rollout authorization (2026-11-06)

The maintainer explicitly approved product version **7.0.0**, merging the reviewed Electron migration to `main` and triggering the existing native/signed Main publication pipeline before the remaining installed-platform proof is complete. While that pipeline runs, update the live Factory through its source-role path, preserve private composition/settings/data and verify actual behavior. Do not run the public managed installer over Factory or relax ownership/authentication fences. The maintainer will update an ordinary public Windows installation using the maintained PowerShell installer and report issues for focused fixes. This authorizes the stated rollout and corrective work, not fabricated validation, unrelated account changes, new updater machinery or reintroduction of tests/fixtures/smoke/acceptance suites.

## Historical shell migration decision (2026-11-04)

The original plan was [`docs/plans/electron46-shell-migration.md`](docs/plans/electron46-shell-migration.md); the completed 7.0.0 release uses pinned Electron 46.0.0-alpha.10 instead of AppKit/WKWebView and WPF/WebView2 for the Control Center while preserving its design and product purpose. Do not restore the reverted Workspace, add a second dashboard or combine this migration with provider/native-chat work. The maintainer approved a single Electron main-process runtime owner on both platforms, retirement of the old macOS launchd runtime ownership during installed cutover, and retention of only necessary small native helpers. Preserve login preference, close-to-tray versus explicit Quit, macOS permission identity, Windows Job Object/current-user IPC, and the same signed external installers. Source development must not take ownership of or stop the live Factory. Installed macOS Source Factory and Windows x64 managed Electron conversions were verified before publishing the 7.0.0 release.

## Electron 7.0.0 current architecture (2026-11-20)

Version 7.0.0 is officially released with the packaged native Control Center, private IPC and verified macOS/Windows x64 installers. Follow [`docs/plans/electron7-completion.md`](docs/plans/electron7-completion.md). The Control Center design stays intact; package its UI, remove browser-accessible localhost dashboard and converge the runtime onto one Electron main lifecycle authority while keeping essential helpers and tunnel functionality. Preserve comparable Windows/macOS experience and Factory/source role without installing public managed over Factory. One-at-a-time selectable companions (Nyx, Hemera, Asteria, later Selene) were part of subsequent work; the first-party Chat tab was also implemented later as an unreleased Main quality candidate. It must not be described as shipped in the older signed public `0fc8bf8` baseline. Preserve the exact user Chrome/Task Capsule boundary and required quality gate before public distribution. Do not add automated tests.
