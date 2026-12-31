# Contributing to Equinox Local

Thanks for taking an interest in Equinox Local. The project welcomes focused bug fixes, documentation improvements, and features that preserve its explicit local security boundaries.

## Canonical repository

`sametbasbug/equinox-local` owns the actual product source, platform/native code, installers, CI and CodeQL. Start product changes from this repository, use a focused `equinox/` branch and target `main` here. Outside contributors fork this repository directly. No private factory checkout, public projection/export, duplicate product commit or factory backport is required.

Private factory/ops tooling consumes accepted canonical source for maintainer-authorized publication; its credentials, machine configuration and history are outside this contribution boundary. Source ownership does not itself authorize a release or change users' update channel.

## Before you start

Equinox Local targets macOS and Windows on ARM64/x64. Use the current pinned Node.js toolchain (see [`src/equinox-local-runtime-versions.ts`](src/equinox-local-runtime-versions.ts) for its authoritative version and native distribution contracts). Windows native-shell work may additionally require the platform SDKs/tooling exercised in CI; ordinary users do not need those tools installed.

```bash
npm ci
npm run check
```

The maintainer has retired automated tests; do not author new test suites. Static validation and native package/security analysis remain allowed. Preserve native package admission, signing and production integrity checks.

Keep changes narrow enough to review. If a proposal changes a major product boundary, opening an issue first is usually more useful than arriving with a large implementation.

## Repository structure

- `src/` — Equinox Local runtime and Control Center source.
- `extension/` — Equinox Browser.
- `scripts/` — installer, packaging, and release tooling.
- `examples/` — generic configuration examples only.
- `docs/` — architecture and security documentation.

Machine-specific paths, credentials, private deployment profiles, and retired/private QA infrastructure do not belong in this repository.

## Pull requests

A pull request should:

1. explain the user-visible or security-relevant behavior being changed;
2. preserve production security and signed-release constraints;
3. keep normal packaging and native build contracts intact;
4. avoid unrelated formatting or refactors; and
5. update documentation when a public contract changes.

Please do not commit generated release archives, runtime secrets, local configuration, `node_modules`, or machine-specific paths.

## Product boundaries that should remain explicit

Contributions must not quietly weaken these rules:

- Equinox Browser is the only product browser transport; Agent Browser is the isolated default, Your Browser is explicit personal Chrome, and neither context may silently fall back to the other.
- Browser automation starts disabled until the user accepts the disclosure and enables control.
- Control Center stays native and uses authenticated current-user IPC; it does not expose a management HTTP listener or an arbitrary command backend.
- Filesystem access follows the user's Full/selected Agent Access mode. Selected mode stays on configured roots; Full mode may use a contained home/absolute folder while filesystem root, credential/application-secret areas, traversal, and symlink escape remain blocked.
- Existing path containment, symlink defenses, revision/SHA guards, and mutation locks remain in force beneath both UI and agent operations.
- Production Main update artifacts are pinned to the Equinox Local HTTPS distribution origin and require the trusted Ed25519 signer, exact SHA-256 and full native source identity.
- Optional integrations fail independently rather than becoming mandatory dependencies for core Local operation.

If a feature appears to require relaxing one of these rules, discuss the design first.

## Continuous integration

Product-impacting releases use exact-SHA native macOS/Windows package construction, production signing and CodeQL analysis. **Documentation/metadata-only changes** use a separate lightweight Docs workflow and do not advance the admitted `main-snapshot` runtime SHA. This includes nested `AGENTS.md` files and the website README and documentation directory; website source and asset changes still run website integrity checks. Product-affecting PRs and Main pushes run the existing syntax (including PowerShell), TypeScript (including the browser extension) and all four generated-source parity checks in a parallel lightweight job. It installs analysis dependencies without native postinstall scripts. Main publication requires that job and the exact native matrix to pass. JavaScript/TypeScript CodeQL runs on product-affecting PRs and Main pushes; native CodeQL runs weekly and on manual dispatch, not as a separate PR build. Do not treat a PR build as an authorized production release.

macOS/Windows ARM64 and x64 packages must each be built for the exact target source SHA. Do not reuse artifacts from another commit. See [architecture](docs/architecture.md) and [updates](docs/updates.md) for the current signed Main admission and install/recovery model.

## Automated tests

Automated tests, smoke and acceptance jobs have been removed by maintainer decision. Do not write new ones. This does not relax production signature, hash, platform or source-identity verification.

## Manual Assistant verification

Assistant is a first-party workspace over an isolated, provider-owned view. A successful TypeScript build does not establish that a changing provider control is still recognized. For an Assistant change, use the following focused manual checks for the affected surface; do not introduce a separate automated suite.

- **Source and installation:** Run the existing `npm run check`, `npm run typecheck`, and relevant generated-source parity checks after rebuilding the changed TypeScript. Inspect an exact-source native installation on the affected platform. Keep development and Factory storage separate; do not replace an installed application or use a private deployment mechanism as a substitute for verification.
- **Layout and accessibility:** Inspect the actual Assistant at a normal and narrow window width, including keyboard focus, readable labels, disabled states, scrolling, and the shared Settings/Control Center/Plugins design. Routine interaction must remain in the native workspace. Only genuine authentication or security approval may use its specifically scoped provider surface.
- **Sidebar:** Observe verified Pinned, Projects and recent-chat groups, including an expanded section with no verified items and a collapsed section. Hover or focus an admitted conversation row and open its native action menu. Cancel it without changing the conversation. Check that ambiguous rows remain non-actionable, a failed menu open has a visible explanation, and unavailable history is distinguished from a loading state. Do not infer the presence of hidden chats from a heading.
- **Project home:** Open an already authorized project and switch between its actual Chats and Sources tabs. Selection and displayed contents must correspond to the current project and observed panel; other project conversations must not appear as its own. An unverified source catalogue is not an empty catalogue. Do not create, move, rename, share or add content merely to establish navigation works.
- **Transcript:** Open native message controls on a known user message and a known assistant response. Check that available operations belong to the selected physical message, not a neighboring turn, that the original transcript remains visible during a native edit, and that Cancel closes the edit without sending. Confirm that a response submenu returns to its actual parent or closes only when verified. If an action is not admitted, it must not be presented as functional.
- **Account and composer:** Open General, model/effort and other affected settings. Compare only actually displayed choices and selection readback. An editor or privacy confirmation can be opened and cancelled without saving. Check that the observed send-key preference, an unsent draft and attachment state are respected. A native file picker can be cancelled without selecting or uploading a file. Apply account changes, send messages, upload attachments or change the clipboard only as separately authorized user actions.
- **Uncertainty and privacy:** Never repeat a mutation to compensate for a lost receipt. Verify that an unresolved action is fenced, an existing draft remains recoverable, and only a fresh exact positive observation or an explicit safe recovery releases the fence. For a temporary synthetic observation, use a disposable local Electron session, synthetic identifiers and text, no real login or account cookies, and no external network request. Remove temporary files and profiles afterward; never commit a copied provider page, private transcript, or local fixture infrastructure.

Record the exact source SHA, platform, affected surface, observed result and any unverified limitation in the review. Report only the checks actually performed; a synthetic observation does not establish live provider compatibility. See the [Assistant architecture and ownership boundaries](docs/architecture.md) for the product contract.

## Security reports

Do not file a public issue for an unpatched vulnerability. Follow [SECURITY.md](SECURITY.md).

## License

By submitting a contribution, you agree that your contribution is licensed under the repository's **AGPL-3.0-only** license.
