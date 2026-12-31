# AGENTS.md

These instructions apply to the canonical Equinox Local repository. Follow any more specific nested `AGENTS.md` as well.

## Repository and workflow

- `sametbasbug/equinox-local` is the single canonical AGPL-3.0-only product source, including Equinox Browser, native helpers, installers, CI and the website. Target canonical `main`; do not maintain a second writable product mirror or graft private history into it.
- Private Factory/ops tooling consumes the canonical checkout at an exact SHA. Ordinary development and builds must not depend on private configuration, credentials or retired QA/deployment hooks. Keep local paths, personal data, secrets and generated release archives out of tracked source.
- Inspect `git status` and any existing diff before editing; preserve unrelated work. Prefer focused changes and existing modules over parallel implementations. Keep branches/worktrees tidy and use squash merges for PRs.
- Use the existing repository permissions for authorized development, commits, pushes and merges. Publication of production-signed Main, numbered releases and Chrome Web Store submissions is a separate maintainer-authorized action.
- Keep documentation current when behavior or public contracts change. Remove temporary artifacts created during verification. Do not use this file as a progress log.

## Product and security boundaries

- Equinox Browser is the only product browser automation transport. Agent Browser is isolated and the default; Your Browser is explicit personal Chrome. Preserve consent, context isolation and Native Messaging admission. No silent context fallback or alternate browser backend. Chrome Web Store owns extension distribution and updates; Local must not sideload or overwrite it.
- Control Center is a native packaged Electron UI on macOS and Windows, using read-only `equinox://control/` resources and authenticated current-user private IPC. Preserve explicit operations, validation, single lifecycle ownership and user-facing close-to-tray/Quit behavior. Do not restore a management HTTP/TCP listener, second dashboard or arbitrary-command/URL-proxy endpoint.
- Preserve Agent Access Full/selected modes, path containment, protected-secret boundaries, symlink defenses, bounded I/O and revision/SHA guards. Do not expose credentials, signing material, private tokens or sensitive machine data through MCP, APIs, UI or logs.
- Keep independent operations, including mutations, concurrent when their resources permit. Synchronize actual shared state, not unrelated work; preserve access controls, Emergency Stop and exact delivery identity. Do not add blanket locks, repeated approvals or content-based deduplication. Transport retries must reuse the original invocation/result; genuinely new identical requests remain possible. Inspect uncertain outcomes before retrying.
- Invoke known capabilities directly; use live capability discovery for unfamiliar operations or schemas. Never require repeated catalog lookups or automatically execute a guessed operation.
- Optional integrations must fail independently of core Local operation. Equinox Browser is required for fresh managed onboarding and supported Web continuity; missing pinned Windows winapp must surface as Attention without blocking diagnosis or repair.
- Keep macOS Screen Recording and Accessibility under the stable `Equinox Local.app` identity (`dev.equinox.local`); Peekaboo is an internal engine, not a separate permission owner. Preserve Windows Job Object supervision and owned ConPTY terminals; agent commands must not flash external consoles.
- Telegram accepts only the explicitly paired private user; no arbitrary recipient or generic inbox. Inbound chat uses an exact Task Chat binding; only explicit new-task creation may create and bind a new root conversation. Preserve task-scoped attachments, historical download roots, ordinary file-export permissions, restart-safe offsets and callback route/message checks. Do not guess destinations, auto-delete user-visible downloads or replay ambiguous sends. See [Telegram](docs/telegram.md).
- Assistant uses one app-owned workspace over its existing isolated provider view. Keep the Equinox interface active for conversation navigation, normal model/effort selection and settings; do not restore a generic ChatGPT controls or full-document fallback option. Project only bounded, actually rendered, semantically recognized content and exact provider-owned option identities through a fixed adapter. The provider retains entitlement, authentication and approval ownership. Genuine sign-in and explicitly scoped security review are separate from ordinary menus; unavailable or unverified content is reported honestly, never impersonated or guessed. Do not restore the retired Chrome Browser Bridge chat controller, call private provider endpoints, extract credentials, or persist transcripts/drafts. Preserve exact tab/route/action identity, human draft ownership and uncertain-delivery no-replay. Verify changes in the actual signed-in desktop UI, including affected surfaces and relevant window sizes.

## Platform and runtime

- Use platform-appropriate commands. macOS finite terminal uses zsh; Windows finite terminal supports OS-provided PowerShell 5.1 (default), separately installed PowerShell 7 (`shell: "pwsh"`) and CMD (`shell: "cmd"`). Prefer PowerShell 7 when available for Windows PowerShell work. Do not bundle it, silently downgrade an explicit request or pass PowerShell syntax to CMD. Interactive shells follow the host's supported shell registry.
- Use `restart_runtime` for runtime restart and `update_runtime` for Factory/public updates. After a successful restart or scheduled update, invoke no further Equinox Local tools in the same assistant turn; send a final status and verify the actual installation/health in a fresh turn. A no-update result does not enter this boundary.
- Inspect installed macOS bundle plists read-only (plistlib or PlistBuddy). If using `plutil -extract`, explicitly direct output to stdout with `-o -`; never overwrite a signed bundle's plist. Verify exact Source identity and strict deep signature after bundle changes.

## Build and distribution

- Do not write or restore automated tests, smoke or acceptance suites. Keep existing static, type, security, generated-source and native-package validation; report only checks actually performed.
- Use the pinned toolchain in [runtime versions](src/equinox-local-runtime-versions.ts). When changing TypeScript, rebuild the affected generated JavaScript with the corresponding `build:typed-runtime`, `build:typed-desktop`, `build:typed-browser` or `build:typed-tooling` script. Run relevant `npm run check`, `npm run typecheck` and `verify:typed-*` checks. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for CI.
- When bumping Node.js, verify the official Windows x64 and ARM64 ZIPs, then hash the `node.exe` extracted from each ZIP, not the standalone download. Keep both PowerShell installer copies in sync.
- Documentation-only changes use the lightweight Docs workflow; do not build or publish native artifacts for them. Product changes use existing PR static/type/parity/PowerShell checks and JavaScript/TypeScript CodeQL. Native CodeQL runs weekly or manually. Exact-SHA Main builds retain all four macOS/Windows ARM64/x64 targets and protected production signing.
- Public install, update and repair use the same external production-signed Main shell/PowerShell installer, independent of numbered releases. Preserve trusted Ed25519 signatures, pinned HTTPS origin, SHA-256/byte counts and native source identity. Replace only product-owned program files and preserve user configuration/data. Do not restore Stable, Git-based managed-source, A/B or Guardian updater machinery. Public users need no separate Git, Node, npm, Homebrew, CLT, native compiler or Apple Developer membership; use pinned admitted bootstrap/native payloads.
- Factory is a separate macOS Source role of the same code, not a second lineage. Never install public managed Main over Factory. For product updates, refresh the active Factory through its Source path and verify exact installed SHA, signature and Doctor health. Source development must not take ownership of the live Factory accidentally.

## References

- [README.md](README.md) for supported features; [architecture](docs/architecture.md) and [updates](docs/updates.md) for current product contracts.
- [Security model](docs/security-model.md), [SECURITY.md](SECURITY.md) and [browser](docs/browser.md) for trust boundaries.
- [website/AGENTS.md](website/AGENTS.md) for website changes. Historical plans and commits are reference material, not current rollout authorization.
