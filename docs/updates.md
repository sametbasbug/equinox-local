# Signed Main installation, updates and recovery

Equinox Local uses **one public, production-signed Main installation/update path** for macOS and Windows. Current builds do not require a manually numbered GitHub Release for every source change, a separate Stable-to-Main enrollment, or an Apple Developer Program membership. The presentation version shown by the app may remain unchanged across multiple independently signed Main source commits.

> This guide documents the **current public signed-native Main path**. Older Stable, managed-source, A/B migration, and rollback machinery described in historical commits or older release notes is not an alternative installation method. For design decisions and migration history, see [the consolidation plan](plans/one-main-one-installer-one-repo.md).

The retired Stable and Git-based managed A/B updater, worker, transaction journals and historical recovery commands have been removed from current source. Their historical implementation remains available in the matching old Git revision (pre-remediation baseline `1e0fbad`); do not run those tools against a new Main installation. Current installer rollback uses the external installer’s existing stopped-owner backup and restore path. The independent Windows Guardian is a read-only verifier of the original production signature, retained ZIP and exact installed release; it does not launch a shell or mutate an A/B transaction. Older managed installations migrate by running the current signed external Main installer; their historical on-disk formats and recovery evidence must not be confused with an active update channel. Ordinary non-Factory developer source discovery is informational only.

## Install or repair

The same public installer handles fresh installation, reinstall/repair and Control Center **Update**. Run as your own signed-in OS user, **not as root or Administrator**.

**macOS (Apple silicon / Intel):**

```bash
curl -fsSL https://local.sametbasbug.dev/downloads/updates/install-equinox-local.sh | /bin/bash
```

**Windows (ARM64 / x64):** download, inspect and run the [official PowerShell script](https://local.sametbasbug.dev/downloads/updates/install-equinox-local.ps1), following the [Windows installation guide](https://local.sametbasbug.dev/install/).

You do not need to install Git, npm, Homebrew, Xcode Command Line Tools, native compilers or Node separately. The verified installer uses pinned bootstrap tooling. On Windows an already installed, byte-for-byte SHA-256-pinned Node executable may be reused; otherwise the official pinned Node ZIP is downloaded and checked before use.

Both platform installers show the same five installation stages, verified version and a final health result. Verification receipts are checked internally rather than printed as JSON. On macOS, the signed Electron executable architecture is checked using its thin Mach-O header without invoking developer tools.

The installer preserves **user-owned configuration, tunnel credentials, workspaces, browser profiles and personal state**. Only product-owned executable/program paths are replaced. First installation has no previous executable release to restore. If installation fails, follow the installer diagnostic/recovery instructions instead of deleting application state or restarting a half-finished update blindly.

To remove a managed installation, use **Uninstall** during initial setup or the **Uninstall Equinox Local** card at the bottom of Control Center → Safety. The default preserves the Equinox Workspace and saved Control Center configuration; deleting local user data is an explicit separate option. Source/Factory installations are not eligible for this managed uninstall action.

## Source SHA and verification

1. CI builds complete native candidates for `darwin-arm64`, `darwin-x64`, `win32-arm64` and `win32-x64` from one canonical Git source commit.
2. After the maintainer approves the exact SHA, the protected production publisher downloads the four CI artifacts once, signs the **production Ed25519-signed** Main selector and uploads each immutable archive/manifest once. It verifies the exact R2 bytes and public CDN availability of all four targets before promoting `latest/main.json`, then moves the tag-only `main-snapshot` reference. The approval and signing environments remain separate.
3. The public shell/PowerShell installer downloads the latest signed selector, verifies the pinned signing identity and streams one SHA-256/byte-count check of the selected archive. It unpacks the authenticated archive with the native extractor into private staging and checks native/source runtime identity before activation. The fresh installer reuses that payload and the original ZIP on Windows; it does not authenticate or decompress the same archive again. A single durable-store fingerprint records the admitted installed tree for subsequent independent startup/recovery checks, and the same-process promotion receipt avoids redundant full scans during pointer publication and health confirmation.
4. The installer stops/replaces only owned program processes/files and requires the new native installation to return a matching, healthy completion receipt.
5. Control Center's Update action runs this same external signed OS installer. The existing running installation does not bypass the first-install verification boundary.

Signed Main is **not the same thing** as the most recent numbered GitHub Release. The README Equinox Local version badge reads the published signed Main selector (`latest/main.json`), while the Equinox Browser version badge reads the separately published Chrome Web Store version; neither badge requires a manual README edit. The app's displayed version, Git commit SHA and published signed-native identity are separately validated. A code change can advance the SHA while retaining the presentation version. A documentation-only commit does not claim a new runtime version; Main publishing follows the existing CI impact gates.

### CI build efficiency

The four native hosts build in parallel from exact source checkouts. macOS prepares independent runtime components concurrently, revalidates SHA-256-pinned raw runtime archives restored from the per-target cache, and uses bounded batched directory ACL inspection and moderate gzip compression. Build logs record component and desktop packaging timings; caching does not replace native architecture, code-signature, archive or publication verification.

### Retention

Cloudflare R2 keeps the **three most recent complete native SHA snapshots**, while also protecting the current canonical `main`, `main-snapshot` and live production-signed installer SHA references when they differ. Cleanup runs automatically after successful Main CI publishing; a daily scheduled run and manual trigger remain fallback paths. Partially built or ambiguous objects are handled conservatively. The retention policy lives in [`scripts/release/prune-main-r2.mjs`](../scripts/release/prune-main-r2.mjs) and [the release plan](plans/one-main-one-installer-one-repo.md).

## Platform behavior

Historical migration milestone: Equinox Local 7.0.0 was [officially released](https://github.com/sametbasbug/equinox-local/releases/tag/v7.0.0). Both installed macOS Source Factory and Windows x64 managed builds were verified at exact signed Main SHA `ff843080f0fc82bd44b16672678495973dfc4d74`. The packaged UI, native menus and signed update health gates use private authenticated IPC; the current runtime has **no localhost Control Center HTTP listener**. Windows x64 installed runtime, winapp bridge, Browser, signed installer, window close-to-tray and single-instance reopen passed live device checks; macOS signed Source startup, Browser and Peekaboo passed. Windows ARM64 build/publisher succeeded in CI, while physical ARM64 execution was not independently tested. See [the 7.0.0 migration record](plans/electron7-completion.md) for evidence and historical decisions.

**First legacy → Electron migration:** use the maintained external installer once, after a compatible signed Electron Main is available. A legacy Control Center runs its own immutable bundled installer; updating the website does not replace those bytes. Electron candidate inspection requires the declared `electron-v1` desktop lifecycle protocol and rejects old callers before their owner-stop or program-preservation sequence. Inspection remains read-only and never silently hands off an installation. Subsequent Electron updates use the protocol-aware installer bundled with that release. Website rollout and signed Main promotion must be coordinated: the new external script intentionally fails closed against an older incompatible signed candidate rather than falling back to unchecked replacement.

**macOS:** New schema2 managed packages contain the complete Electron `Equinox Local.app`; its main process owns the runtime, while native app login registration replaces the legacy managed launchd KeepAlive owner. Before replacement, the direct installer verifies managed-vs-Source/Factory ownership and observes the exact owner exiting. It launches the selected app before requiring exact signed Main health, and preserves the existing login choice. Source/Factory schema1 launchd behavior remains separate and **must not be overwritten** by managed development work. Same bundle ID or same user ownership alone does not establish managed identity.

**Windows:** The complete Electron application and product-owned Node/Guardian/native host use the same detached PowerShell installer in the signed-in user session. Historical signed WPF layouts remain readable, not a second publishing option. The pinned Node bootstrap can reuse an independently hashed existing Node executable; exact owned process identities and signed whole-tree checks remain required. Restored-shell executable size admission accommodates the actual pinned Electron payload within the existing independent shell-tree bound; Node verification bounds are not relaxed. The signed archive downloader uses Node native HTTPS streaming and bounded 1 MiB write batches, and reports received/total MB, percentage and average throughput using a single live progress display. Redirected installer logs retain the completed download summary rather than every progress event. Previously shipped verifier URLs and their pinned bytes remain immutable. Compatible Windows payloads are moved into the exact unsealed native store on the same volume before the installer entrypoint starts, avoiding a second expanded-tree copy; cross-volume and older candidate compatibility retains the verified copy path. The installer reports elapsed times for staging, fingerprint, selector/archive persistence, user bootstrap, shell, Guardian, exact runtime health and cleanup. Installer transcripts under private Local logs retain elapsed-time markers; installation may close and reopen the app. Native Windows execution is a separate release gate, not established by cross-packaging.

**Companion preferences:** The shared shell supports the same companion identity selection on both platforms, default-on for new installed profiles and respecting saved identity, visibility, position and language. Development attach does not auto-show a duplicate. During an admitted legacy macOS migration, a bounded private pending transfer is captured before replacement exposure and retained until verified preference persistence. Early GUI launch or transient preference I/O failure therefore does not consume the one-time transfer. Existing new-shell fields win; invalid storage is not overwritten. Initial login intent uses the independently admitted finite helper and OS readback, not one GUI launch's arguments. Native installed migration/approval behavior remains a separate gate.

**Both:** The native Equinox Browser messaging host is product-owned, but **the Chrome extension itself is not**. Chrome Web Store controls extension publication, review and updates. Installing or updating Local does not modify the extension package.

## Checks and troubleshooting

- Open **Control Center → Doctor / Health** to confirm the active runtime, signed Main identity, Secure updates state, tunnel connection and browser host.
- Current external installers pin verifier v5: the signed native archive has no fixed total download deadline. A connection or wait for new archive bytes that stalls for 120 seconds fails explicitly; ongoing transfers may take longer than ten minutes. The selector, signed byte count, SHA-256 and cleanup checks remain unchanged. Older installed scripts retain their original verifier pins; to recover from an older download timeout, use the current official external installer rather than repeatedly invoking the old bundled updater.
- Inspect the native installer's output/private transcript when an update appears to be stuck. Distinguish network download, verified archive extraction, activation and first healthy startup; do not assume an arbitrary timeout proves a failure.
- Use the **same official installer** for a repair/reinstallation. It validates the current trusted artifact again while preserving user state.
- For previous-version legacy Stable installs, consult their original release notes and migration instructions; older updater code cannot adopt the current Main installer behavior retroactively.
- Do not run the managed installer on a live Factory/source checkout or copy developer-only private credentials into the public installation.

Release helpers live under [`scripts/release/`](../scripts/release/); signing material and private publisher credentials are not in the public repository. Review [security model](security-model.md), [architecture](architecture.md), [CLI](cli.md) and the [changelog](../CHANGELOG.md) for details.
