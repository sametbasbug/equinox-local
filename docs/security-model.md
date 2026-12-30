# Security Model

Equinox Local is designed around user-controlled local boundaries. A fresh install starts with broad useful Agent Access, while the human can narrow filesystem, Terminal/process, Desktop and Browser capabilities without giving the management API arbitrary command authority.

This document describes product invariants, not a claim that the project is vulnerability-free.

## Trust boundaries

### The human user

The logged-in operating-system user is the authority that chooses Agent Access mode, configures convenient project/file-root shortcuts, enables or disables local execution/Desktop/Browser automation, connects AI/services, starts updates, and chooses whether to uninstall local data.

### The AI client

An AI client receives the operation surface exposed by Equinox Local. It does not receive a generic Control Center shell endpoint. Root-aware structured capabilities remain governed by Full/Selected root policy, while ordinary local file/repo/Git/package-manager work is terminal-first. Terminal is a separate Agent Access capability: when enabled, it runs as the logged-in operating-system user and is not a selected-root filesystem sandbox after the shell starts. Users who require strict selected-root containment must disable Terminal. Equinox-managed provider credentials are not injected into generic Terminal/process environments. Noninteractive `terminal_exec` commands start under the same managed-process lifecycle used by background processes: a bounded foreground wait never kills or restarts unfinished work, and continuation returns the same process ID/cursor for later logs or explicit stop. Interactive Terminal ownership is platform-specific: macOS tracks jobs observed on the private controlling TTY instead of assuming the shell PID owns every zsh background process group, while Windows keeps ConPTY descendants inside the accepted Job Object lifecycle. This is lifecycle ownership, not a sandbox: commands that deliberately escape the platform-owned process/session boundary are outside the generic Terminal cleanup contract and should not be used as the managed background-service path.

### Connected providers

If the user connects an external AI or service provider, task-relevant data may be sent to that provider as part of the requested action. Equinox Local does not make a third-party provider equivalent to the local trust boundary.

## Filesystem containment

Filesystem roots are canonicalized and bounded. Selected mode resolves only through configured projects/file roots; Full mode may resolve `home` or an accessible absolute folder as an ad-hoc root. Security-sensitive filesystem operations defend against:

- direct filesystem-root access;
- protected credential/application-secret areas when using ad-hoc Full roots;
- lexical traversal outside the active root;
- symlinked files/directories where a normal file is required;
- multiply linked ordinary files for image viewing and outbound file export, including Telegram, because path containment alone cannot establish their exclusive file identity;
- root replacement or duplicate configured roots;
- unsupported writable extra roots;
- oversized reads, transfers, screenshots, archives, or update artifacts; and
- stale writes where an expected content SHA/revision is required.

Recursive file discovery skips protected areas in ad-hoc Full roots rather than traversing through them. A hidden directory is not sensitive merely because its name starts with a dot: agent workspaces such as `.codex`, `.openclaw` and `.claude` remain accessible in Full mode, while their known authentication/credential subpaths stay protected. Explicitly configured roots remain usable even when they live under Equinox Local's own managed Application Support tree.

## Management boundary

The native Electron Control Center is served from the packaged `equinox://control/` scheme with sandboxing, context isolation and narrow preload IPC. There is no current HTTP management listener. The main process uses the existing authenticated current-user CLI socket with a private discovery descriptor, bounded requests, fixed routes, schema validation and configuration revision guards. The MCP tunnel ingress is a separate authenticated capability transport, not a dashboard or generic management endpoint. The provider view has no privileged Equinox preload.

## Browser boundary

Windows Browser IPC uses a random per-launch pipe endpoint and a 256-bit secret in a current-user/System ACL-protected discovery descriptor. Fresh nonces and direction-separated HMAC proofs authenticate both endpoints before extension data is forwarded. The runtime rejects unauthenticated connections within a bounded handshake window. This is an application-level current-user trust boundary; it does not assert that Node's operating-system pipe DACL was replaced. Desktop CLI descriptor access additionally verifies the ACL through the already-admitted native helper, caching only the exact file identity for a short interval.


Equinox Browser is the required product browser transport. Agent Browser is the isolated default context and Your Browser is explicit personal Chrome; the two contexts never silently fall back to each other. Fresh managed Setup requires the Your Browser context to be connected, consented and enabled before onboarding can complete. After the durable first-run completion milestone is written, a later Browser outage is surfaced as an attention state rather than relocking Control Center.

A fresh extension install keeps automation off until the user accepts the current browser-data disclosure. Turning control off causes browser automation commands to be rejected; the local settings channel may remain connected so status/settings stay manageable.

The Native Messaging path binds the expected host/extension relationship, and browser filesystem handoff is separately checked before Local exposes downloaded/uploaded files to an agent operation.

The legacy separate release/QA Chrome backend is retired. Release/visual QA uses Agent Browser through the same first-party extension/Native Messaging path rather than a hidden alternate browser route.

## Task continuity boundary

Task Capsules persist only bounded checkpoint state needed to continue work; Equinox Local does not create a hidden transcript/session archive. Human edits carry an expected checkpoint revision, so a stale Control Center form cannot overwrite a newer agent checkpoint.

Auto Continue is opt-in per hop. A continuation is bound to an immutable verified ChatGPT target and expires if it cannot be safely delivered. Human composing, a new human message, target drift/closure, explicit cancellation and Emergency Stop all win over an armed continuation. Explicit popup pins are profile-local and fail closed when stale. Delivery is reserved durably before browser mutation, the extension claims a bounded receipt before submission, and an ambiguous outcome is never retried blindly.

## Mutation concurrency

Operations that can conflict acquire bounded mutation scopes/locks. Stable gateway calls delegate to the original guarded handler instead of taking a second independent mutation path.

Credential-backed GitHub and release operations additionally use branch, clean-worktree, remote HEAD, check-state, worktree-ownership, and expected-SHA guards where appropriate. Ordinary local Git runs through Terminal and remains subject to repository policy rather than a dedicated wrapper API.

## Detached helpers

Restart, update activation, and uninstall helpers receive small explicitly constructed environments. Provider/API credentials from the parent process are not blindly inherited. Helper arguments are fixed/bounded product operations rather than user-supplied command lines.

## Managed updates

The single signed Main update channel uses Ed25519 signatures. The public key is shipped with Local; the production signing private key remains outside the repository and application-data root. Four exact-SHA native packages are admitted by the protected publication workflow before the latest selector is promoted.

The same external Bash/PowerShell installer is used for installation, repair and Update. It verifies the trusted signer, pinned HTTPS origin, exact native target and source SHA, signed byte count and SHA-256, safe extraction, release metadata and runtime identity. Program-file replacement preserves user configuration and the prior executable state for recovery if activation fails. The exact runtime health check uses authenticated IPC. Legacy Stable and A/B mechanisms are historical, and their old executors have been removed. Windows Guardian performs only read-only verification of the production selector and exact installed release. Current rollback belongs to the maintained external installer.

Equinox Browser is updated by Chrome Web Store, not by the Local updater.

## Runtime observability

Runtime events are bounded and rotated. Credential-like values and authorization material are redacted before persistence. Public health/status responses summarize bounded state rather than exposing raw secret-bearing process environments or arbitrary log files.

## Automatic repair and recovery

Repair recipes are fixed operations. They re-check incident/current ownership before mutation and verify the result after mutation. Automatic recovery policies are similarly fixed, bounded, and circuit-breaker protected.

Legacy QA-browser repair recipes were retired with that backend; the public product contains no alternate QA-browser recovery path.

## Optional desktop control

Desktop control is optional on macOS and required on Windows; a missing Windows pinned winapp runtime is surfaced as Attention so users can repair it without disabling diagnostics. On macOS, Equinox Local runs its pinned Peekaboo 4.11.1 MCP child with explicit foreground authority and exposes the native desktop automation subset needed for effective UI work, including coordinate/pointer input, keyboard input, lifecycle controls, dialogs, paste, clipboard mutation, capture, and state verification. Peekaboo's duplicate AI/analyze/image/browser stacks stay outside the Desktop gateway. The retained macOS boundaries are local pinned execution (`--no-remote`), credential stripping, permission preflight, live version/schema compatibility checks, and bounded input/output. On Windows the separate pinned Microsoft winapp CLI integration provides a bounded UI automation subset; it is not presented as a macOS Peekaboo capability. Its short capture uses the existing local Windows helper, requires an exact HWND, rechecks process/window identity during sampling and bounds duration, resolution and frame count. Explicit foreground short capture may include visible overlays and stops if the foreground changes; background short capture does not silently fall back to the screen. The separate native winapp `screenshot` operation, including compound screenshot observations, may composite owned dialogs, restore a minimized target or foreground it during capture fallback even if explicit activation was not requested. It is not strict background-only capture. Post-action observations do not replay uncertain inputs or assert causality. Only exact native request ownership permits projection of a promoted process's final status to its originating Assistant tab; no general process subscription is exposed to provider content.

The macOS Source Factory exports the same pinned Peekaboo path and uses
the MCP child under the existing stable application owner. It does not
start an additional standalone Peekaboo manual daemon or Bridge socket:
the pinned `--no-remote` MCP runtime has its own embedded daemon without
Bridge hosting. Exact older Source wrappers remain admitted as migration
predecessors, and their existing shutdown traps own their old process
cleanup. An external Peekaboo CLI installation has its own independent
lifecycle; Equinox Local does not start or stop it.

## Security regression rule

A change that weakens one of these boundaries should be treated as a product-security change and requires appropriate existing static, native build and manual verification plus documentation updates (do not add new automated tests).
