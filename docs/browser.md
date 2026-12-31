# Equinox Browser

**Chrome Web Store channel:** [Equinox Browser](https://chromewebstore.google.com/detail/equinox-browser/npdneefcobilfkjlihghjgjnknenhfoj) has a permanent Unlisted listing. Chrome Web Store alone delivers extension updates; Equinox Local does not replace or sideload Store-managed installs.

**Versions:** The Chrome Web Store version is the authoritative **installed/public extension** version (and appears automatically in the [README badge](../README.md)). The repository's [`extension/manifest.json`](../extension/manifest.json) contains the **source candidate** version, which may be ahead of the Store while a submission is pending review. Equinox Local publishes its own signed Main separately and does not sideload extensions. The maintainer handles Store review/submission.

**Historical source candidate 1.2.2 (superseded by 1.2.4):** fixes trusted Send focus for CLI/Telegram Chat Bridge. The ZIP is prepared for maintainer-led CWS review; it is not an installed Store update until publication.

**Source candidate 1.2.3 (superseded by 1.2.4):** fixes a modern ChatGPT page that renders both a hidden and a visible contenteditable composer. The previous Chat Bridge delivery receipt was correctly marked ambiguous and never replayed. The new bridge and Auto Continue composer focus select exactly one connected, nonzero-size, visible editor; no unique visible editor means no delivery. The ChatGPT continuation observer applies the same readiness rule. A CWS review/upload and live validated update are still required before calling 1.2.3 public.

Equinox Browser is the only browser-automation transport exposed by Equinox Local. Use a current Chrome release (Chrome 125 is the minimum for the extension's existing flat CDP debugger sessions). Native browser geometry uses CSS-pixel layout/content metrics exclusively; deprecated device-pixel metrics are not a coordinate fallback.

It is a first-party Chrome extension paired with a per-user Native Messaging host and the local Equinox Browser bridge. The transport serves two explicit product contexts: **Agent Browser** (`target=agent`) is the default isolated Equinox Local Chrome profile, while **Your Browser** (`target=user`) is the user's personal Chrome profile and must be requested explicitly. The contexts never silently fall back to each other. Chrome 140 and newer use native typed-array Base64 conversion for bounded transport fragments and PDF bytes; Chrome 125–139 retain the equivalent byte-conversion path. Fragment identity, exact decoded lengths and size limits do not change. Equinox Local does not use a generic user-Chrome CDP fallback, does not require Chrome remote-debugging flags, and the retired loopback/CDP QA browser is not a second product capability.

## Trust model

Browser control is off on a new extension install until the user accepts the browser-data consent prompt in that profile's extension popup. Consent, on/off state, cookies, logins, tabs, Auto Continue target choice and other extension-local settings remain independent between Agent Browser and Your Browser. The extension keeps its local control channel available while automation itself is disabled, so status and settings remain inspectable without silently inspecting tabs.

The extension can expose bounded browser primitives such as:

- listing and activating tabs,
- opening and closing normal web pages,
- semantic snapshots and element references,
- clicks, typing, scrolling, uploads and downloads,
- screenshots stored inside Equinox Local's bounded workspace,
- popup/new-tab and JavaScript dialog discovery,
- bounded console/network metadata where the browser surface supports it; and
- bounded bookmark management in Agent Browser only. Your Browser bookmark automation is rejected before the bridge and by the extension context guard.

Protected Chrome pages, file URLs, browser interstitials and other restricted contexts fail closed rather than attempting to bypass Chrome protections.

## Auto Continue target

The extension popup exposes a profile-local **Auto Continue target** selector only after browser consent is accepted and control is enabled. **Current task's ChatGPT tab (automatic)** lets Local bind the single conversation that is actively generating at arm time. The human may instead pin one exact open ChatGPT conversation in that profile. A closed pin, navigation away from ChatGPT, conversation drift or conflicting pins fails closed; Local never falls back to another tab/profile.

Auto Continue uses dedicated internal bridge commands for target resolution, inspection and guarded delivery rather than exposing a generic ChatGPT/session automation API. The delivery path verifies the bound conversation, latest user epoch, assistant turn, generation state and empty composer; it claims a bounded extension-local delivery receipt before inserting/submitting the deterministic continuation prompt so ambiguous retries cannot duplicate a turn. Human composing or a new user message wins over the pending continuation.

Telegram Chat Bridge uses separate internal capabilities instead of pretending bridge messages are Auto Continue turns. `chat_bridge.deliver` reuses exact-conversation/user-epoch/assistant-turn/composer guards with a separate bounded receipt namespace; `chat_bridge.inspect` stays text-free and bridge debugger leases receive short detach cleanup. Attachments remain local and are never uploaded again through the ChatGPT UI. The bridge message itself carries only the user text plus `task_id` for Task-bound chats and optional `local_file` for a downloaded Telegram file. There is no attachment-resolver Browser/Local protocol in the Chat Bridge path.

Chat Bridge v9 keeps normal Telegram chat Task-scoped. Existing bound-chat delivery uses guarded CDP `Input.insertText`, focus of the exact, enabled ChatGPT Send button followed by a trusted Enter key, with debugger-backed user-epoch confirmation. Stale tab ids may be refreshed only through a unique exact-conversation match in the same Browser instance; ambiguity still fails closed. The only fresh-chat path is explicit **New task** creation from Telegram: Local uses existing generic Browser primitives (`tabs.create`, `snapshot`, `type_text`, `tabs.list`) to create one root ChatGPT conversation for the new Task, confirms its conversation id, binds it to that Task Capsule, and then uses the same `chat_bridge.read_final` lane for the first assistant response; a null previous-assistant key is valid only for that first Task turn.

## Connection path

```text
Agent
  -> Equinox Local capabilities(domain=browser) + browser_call (target=agent|user)
      -> Equinox Browser bridge
          -> per-user IPC (macOS Unix socket / Windows named pipe)
              -> Native Messaging host
                  -> Equinox Browser extension in the selected profile
                      -> Agent Browser tab OR Your Browser tab
```

The transport endpoint belongs to the signed-in user: a private Unix socket on macOS or a randomized per-runtime named pipe on Windows. Windows native hosts discover the session through a private current-user ACL-protected descriptor and perform mutual HMAC challenge-response before forwarding extension traffic; the session secret never travels over the pipe. The bridge authenticates the expected native-host origin and extension identity before routing commands.

Within an existing native debugger lease, Page/auto-attach setup is shared for the exact root or child session; Accessibility enablement is shared for the exact document generation. Frame trees and AX trees are still freshly queried. New/detached/replaced child sessions and document changes trigger bounded routing convergence; a topology change during enumeration causes one fresh reconciliation, not an unbounded loop or use of a cached frame tree. Stale debugger leases never inherit readiness from another session.


## Agent interaction and compact receipts

Invoke known browser operations directly; exact schemas remain available through `capabilities`. For a new isolated Agent Browser tab, navigation and an optional fresh observation can be combined:

```json
{"operation":"new_tab","arguments":{"url":"https://example.org/","after":{"snapshot":"full","wait_for":"semantic_ready"}}}
```

`open`, `navigate`, `reload`, `back` and `forward` also accept `after`. Navigation preserves the normal receipt and performs only the requested bounded wait and/or full snapshot on the returned tab and the **same live Browser connection**. `after.snapshot="full"` can be used without a wait; `wait_for` supports `semantic_ready`, `dom_stable`, `network_idle`, and literal `text` (see below). Optional `mode`, `scope`, `max_nodes`, `query`, `roles` and `sensitive_text` constrain the snapshot (query/roles may also constrain a semantic-ready-only wait). Do not use a delta across document navigation. If the observation fails, the receipt reports the original action and the failed stage; inspect that exact tab, not another active tab, and never repeat the navigation merely because a follow-up failed. A navigation settlement timeout is uncertain, not proof no action occurred. The `primaryActionSucceeded` flag on a compound navigation is the primary action receipt, not proof of an expected page's content. Inspect `after.snapshot` to establish that. Restricted pages remain restricted; the optional step never opens a different context or bypasses a browser warning.

If mouse click preparation itself opens a JavaScript dialog, the primary click is not dispatched; the receipt reports the observed dialog and preparation effects, without accepting/dismissing it or replaying the click. After pointer preparation the same observed native ref, debugger lease and exact hit point are checked again; if they changed or cannot be proved the primary click is not dispatched and a fresh observation is required. For subsequent interactions, use the current snapshot's refs and existing bounded `after` on `click`, `fill` and supported actions (e.g. `after:{snapshot:"delta"}` in the same projection). The MCP default agent presentation renders ordinary observations and verified action receipts as compact, native-readable state: exact `tab_id`, `snapshot_id`, `document_generation`, current/stale references, actual semantic rows and explicit delta/partial evidence. The runtime/native protocol still retains the canonical JSON; use top-level `presentation:"full"` on the original gateway invocation for the machine receipt, without repeating an action merely to obtain diagnostics. Explicit snapshot `output:"both"|"structured"|"text"` retains the corresponding original JSON projection. Partial, uncertain and unsupported/unknown receipts retain canonical evidence. In canonical compact ordinary web snapshots, `mainFrameImplicit:true` means repeated main-frame tags were omitted from rendered rows; explicit child-frame tags are unchanged. `output:"both"`, `"structured"` and `"text"` are available for detailed projections. Native PDF text is left as-is. A stale or reset delta still requires a fresh full snapshot. Long `fill` and `type_text` receipts omit an editable value longer than 512 UTF-16 code units by default and report `valueOmitted`, `valueLength` and an exact fill comparison or bounded value preview. The input operation is unchanged. Request `value_output:"full"` as part of the original action when the full receipt value is needed; inspect the field rather than repeating a mutation solely to retrieve its value. An explicitly requested post-action snapshot may separately display the current value according to that snapshot's projection.

For a control whose exact accessibility role and name you already know on an exact tab, use one locator-and-observe call instead of a fresh lookup followed by a separate ref click:

```json
{"operation":"click_known","arguments":{"tab_id":123,"role":"button","name":"Continue"}}
```

This is one ordinary left click, not a macro. The Local tool takes a fresh complete native accessibility projection of the selected tab; optionally specify the actual `frame_id` to narrow to one frame. Role is an exact case-insensitive role, name is the **exact case-sensitive native accessible name**, not a substring, value, CSS selector, JS or guess. Every raw native matching node is counted before omitting non-addressable/disabled or deduplicated rows. A missing, multiple, truncated or unavailable-frame match produces no primary click. The sole native match must have an actionable observed ref, not a label fallback. The resulting proof binds the exact current snapshot, generation, ref and debugger lease. Use ordinary `snapshot` and `click` for unfamiliar controls or more deliberate inspection.

The existing authenticated Local effect gate now also admits this fixed known-click sequence: foreground, scroll-to-target, optional cursor overlay, pointer move and one mouse press. Local captures the pause/restart/connection epoch before the mutation lock and locator observation, then binds the exact fresh proof without renewing it. Each effect has its own one-time exact admission. Both single-use pointer-move and press grants are issued before their final native AX name/role and exact hit proofs, expire after at most 750 ms, and are checked synchronously with the same backend/frame/lease, active worker connection and dialog state immediately before each dispatch. Stop before either grant denies that effect; a single already granted in-flight effect may finish, never renewed or replayed. Temporary hit-test object cleanup is best-effort and does not delay the action receipt. OOPIF targets are refused because their ancestor compositor hit cannot be proved by this route; same-process frame ancestry must reach the top document for the exact hit to count. No fuzzy reacquisition, arbitrary sequence, guessed active tab or automatic replay is allowed; the paired release finishes only an already-admitted press. A newly observed duplicate stops initial dispatch; an observation is not an atomic promise that the page will remain unchanged. A changed target or dialog during preparation stops the primary click and reports that prior preparation may have affected the page.

By default a successful primary click returns a full fresh snapshot on the **same exact tab and admitted connection**, with `sensitive_text:"redact"` (optional `"allow"`), and a bounded `max_nodes` (default 250). Use `after_snapshot:"none"` for just the action receipt. A failed follow-up observation preserves the primary result; inspect the exact existing tab rather than replaying the click. If a click opened a different tab or dialog, the receipt reports that effect separately; no automatic switching, acceptance or dismissal occurs. This route requires worker capability `knownClick:3` and AX snapshot v10, not a particular Chrome Web Store version number. Older workers fail before locator dispatch; ordinary snapshot/ref click remains available. The method cannot bypass separate authorization or submission decisions.

Snapshot v10 keeps independently observed equal text (for example the same value in separate rows), but omits a StaticText row in the balanced projection only when its exact native label is already represented by an emitted parent control/heading/paragraph. Readable-only and explicit StaticText role projections retain those text rows. Inline coalescing never clips a tail. Name fallback reads are limited to relevant actionable roles; snapshots still use the fresh native AX tree, and source refs and identities remain explicit. If a selected native frame cannot be observed, including a still-known OOPIF whose native tree is unavailable, a broad full snapshot of remaining frames reports `unavailableFrames` and `truncated:true`; all-frame failure and a delta with an incomplete base/current observation require a fresh full snapshot. An unrelated exact main-frame projection can still succeed. A document or debugger-lease change while collecting a snapshot stops publication of stale refs; an actual debugger detach resets the document generation for history/delta/reacquisition even if the URL is unchanged. Retired document generations retain only bounded snapshot IDs, projection metadata and reference membership for stale/reset diagnostics; obsolete AX rows, field values, labels and backend targets are released. Current-generation delta/reacquisition keeps the same complete eight-snapshot window.

For several already-observed fields on one page, use `form_fill` instead of independent connector calls (requires Equinox Browser capability `formFill:2`):

```json
{"operation":"form_fill","arguments":{"tab_id":123,"snapshot_id":"123:2:1700000000000","document_generation":2,"steps":[{"action":"fill","ref":"@e3","value":"Project A"},{"action":"select","ref":"@e4","option":"Urgent"},{"action":"check","ref":"@e5","checked":true}]}}
```

Use the **actual** current `snapshot_id` and `document_generation` in the agent presentation (canonical `snapshot.id` and `snapshot.documentGeneration`), not the illustrative IDs. All 1–10 distinct refs must be in that snapshot; the total value length is limited to 100,000 characters. Only text-like fields, a native select (the `option` field accepts its value or visible label), and native checkbox/radio controls are supported. Root-scoped snapshots are not accepted; use a current document-level snapshot with the needed fields. There is no click, press, submit, navigation, arbitrary JavaScript, or new permission inside the form batch. Ordinary input/change handlers can still change or save page state, so the same action and consent rules apply. Do not hide a consequential action in a batch. Inspect the result and perform any required submission separately.

The extension prepares the steps within one existing Native Messaging invocation. It refreshes the same snapshot projection between steps, requires the same document generation and exact backend node, frame/session, role/name, and stops instead of rebinding to a replacement or navigating. The form route uses exact native element setters with read-only visibility/enablement checks, without explicitly focusing, scrolling, activating the tab, moving the mouse, or displaying the agent cursor. Existing standalone actions retain their ordinary pointer and focus behavior.

Each field receives its own one-time Local admission over the existing authenticated Native Messaging channel immediately before dispatch. The invocation is tied to the admitted connection and exact source tab/snapshot/generation and cannot survive a disconnect/reconnect or Emergency Stop followed by Resume. Local rechecks Browser access, restart and pause state for each step; already admitted individual mutations may finish, but no later step begins after a denied admission. No admission token is exposed in the MCP arguments or receipts.

Per-step `completed` means the immediate setter postcondition was verified. Final fixed read-only checks on those same exact controls then record `finalValueMatch` as true, false, or null (unavailable), without echoing values; aggregate `finalVerified`, `finalMismatched`, and `finalUnverified` distinguish verified final preparation from resets or lost observations. Full primary success requires every field to match in this final bounded verification and the final same-document snapshot to be available. A later input/change handler can reset an earlier field, in which case the receipt reports partial preparation instead of success. Per-step `not_dispatched`, `uncertain`, and `not_attempted` distinguish stopped and unknown effects. This is not a transaction: previously completed steps are not rolled back. Inspect the same tab before continuing, and never replay the whole batch after a partial or uncertain outcome. If the document, consent, connection or target changes, the remaining steps are not dispatched. Older installed Store extensions, including any experimental v1 implementation that lacks per-field Local admission, return a clear no-action capability error; individual existing actions are still available and no automatic fallback occurs.

For an application-level async result, use a literal text condition rather than a generic settling wait:

```json
{"operation":"click","arguments":{"tab_id":123,"ref":"@e3","after":{"wait_for":"text","text":"Draft saved","snapshot":"full","timeout_ms":10000}}}
```

This returns the primary action receipt, bounded literal rendered body-text match (case-sensitive substring, up to 1,000 characters, no regex/selector), and requested snapshot in one gateway invocation. For ordinary actions the explicit observed tab and original document generation must remain unchanged; for a navigation's `after` the exact returned document generation is used. If the document changes, the connection/consent changes, the condition times out, or the follow-up snapshot fails, the original primary action receipt is preserved with failed observation state. **Do not repeat the primary action.** A successful text match is an observation at that moment, not a promise the application will stay unchanged; inspect the resulting snapshot. It also does not replace a required separate approval or submission step.

Text-conditioned ordinary actions require `compoundAction:5` and `wait:4`; text after navigation requires `wait:4`, and older workers deny these new conditions before primary dispatch. Ordinary existing `dom_stable`, `network_idle`, and `semantic_ready` options remain compatible. For a separate asynchronous read, `browser_call({operation:"wait",arguments:{tab_id:123,text:"Draft saved",snapshot:"full"}})` combines the literal text wait with a same-document full snapshot, defaulting that new snapshot's `sensitive_text` to `redact` (explicit `allow` is available). This is still a read-only wait + snapshot, not a transaction. No new arbitrary execution surface is exposed.

For a known download filename in the **isolated Agent Browser**, combine one ordinary click with verification of its single observed download:

```json
{"operation":"click","arguments":{"tab_id":123,"ref":"@e4","after_download":{"expected_name":"report.pdf","timeout_ms":30000}}}
```

Use the actual observed tab/ref and expected filename, never an absolute path or guessed destination. `after_download` cannot be combined with another `after`, modifier click or personal Chrome. Equinox Local sends the primary click once on the admitted isolated connection; only a single unambiguous, non-truncated download ID in that click's receipt is eligible. It then releases the mutation lock and waits for **that exact ID**, not the next download sequence event. A complete record must match the expected basename and reported byte size, be accepted as safe by Chrome, and refer to a normal single-link contained Downloads file. The SHA-256 is calculated in bounded memory through one verified open file descriptor, with before/after identity and path checks. This establishes the verified file bytes, not publisher authenticity. Chrome's download events are profile-global, so `association:"sole_observed_after_click"` means exactly that; it is not proof of causal tab ownership.

The primary click receipt is retained when verification fails. Missing/multiple/truncated records, name or identity mismatch, interrupted or unsafe download, timeout, replaced connection or changed file result in a partial observation (or preserve primary action uncertainty). Use a known recorded ID with the existing standalone `download_wait` when appropriate; never replay the click because its observation failed. The new shortcut uses existing Browser click v2 and downloadLifecycle v1, with no additional Chrome permission or worker operation.


For browsing/search-result discovery, `links` combines a fresh link-only AX projection and bounded native DOM metadata reads in one call:

```json
{"operation":"links","arguments":{"tab_id":123,"query":"review","scope":"document","max_links":20}}
```

It reads only observed native anchor/area destinations via Chrome DOM metadata, no caller-provided selectors, getters, page scripts, or coordinates. Query applies to accessibility names/values, not CSS; the maximum is 50 links. Relative hrefs become exact destinations only if the matching frame/document's native base URL is verified, including a valid HTML base; otherwise no URL is guessed. Each row identifies its observed ref/label and child frame when relevant, with source snapshot ID and document generation. Exact clean HTTP(S) URLs are actionable destinations; non-HTTP(S), oversize, unproven relative bases and missing native anchors return no URL. Query strings, fragments, userinfo and recognized sensitive paths are omitted/masked in `urlPreview`, never represented as exact destinations. The labels use redaction and also mask known displayed credentials from their href. Redaction is conservative and heuristic, not a universal secret detector. To follow a redacted destination, use its observed ref only after checking identity/authorization; do not navigate the preview. A root-document mutation or any child-frame row (whose freshness is not covered by the root mutation counter) clears current action refs and requests fresh observation; at-time destination data remains available. Connection/document drift discards the collection. Requires `links:1`; existing snapshots remain unchanged and older workers return a capability error without guessing.

For a native accessible table or grid, `table_read` is a structured alternative to reading many flat snapshot rows:

```json
{"operation":"table_read","arguments":{"tab_id":123,"query":"Sales","max_tables":2,"max_rows":30,"max_columns":12}}
```

It reads the exact tab's **main-frame native accessibility tree** once and follows the native table/grid → row → cell hierarchy. Query matches the table's safely observed accessibility name rather than a selector or arbitrary cell content; unnamed tables are included without a query. It preserves observed column/row-header roles and native indices/spans when present, stops at nested-table boundaries (nested tables can appear as separate results), and does not invent missing cells. Up to three tables, 50 rows/table, 16 columns/row, 300 cells total, and bounded cell text are returned; limits and incomplete/truncated observations are explicit. This is at-time observed accessibility data, not the complete server-side table or a promise of rows outside a virtualized view. No page scripts, automatic scrolling, hidden DOM scraping, or data-changing actions run. URL and contextual credential redaction is applied, including conservative masking of data beneath observed credential headers. Redaction is heuristic. Results are not action refs; take a fresh snapshot before interacting. Native editable/protected AX regions, including their descendants and nested tables, are omitted; incomplete observations are explicit and table names may be suppressed when their subtree cannot be safely verified. Requires Browser `tables:2`; older workers can continue using ordinary snapshots.



To inspect a screenshot visually in the same tool call:

```json
{"operation":"screenshot","arguments":{"tab_id":123,"inline":true}}
```

Use the actual returned tab ID. The normal verified ephemeral PNG artifact, relative path and SHA-256 receipt are preserved; an explicit `name` is optional (defaults to `screenshot`, with unique capture directory). `inline:true` adds real MCP PNG content only for captures up to 2 MiB and 12 million pixels. Larger captures return their normal artifact and `inlineImage.included:false` with the limiting budget; use an appropriate smaller clip or viewport capture. The default metadata-only path is unchanged for existing named captures. This does not add image output to ordinary action or snapshot calls. No new Chrome permissions, extension protocol or alternate browser transport is involved.

### Revealing menus, lists and asynchronously available controls

Hover/scroll frequently change what the next snapshot can see. Instead of a second connector call, request one existing view action with a bounded observation:

```jsonl
{"operation":"hover","arguments":{"tab_id":123,"ref":"@e3","after":{"snapshot":"delta"}}}
{"operation":"scroll","arguments":{"tab_id":123,"direction":"down","pixels":600,"after":{"snapshot":"full","scope":"viewport"}}}
{"operation":"scroll_into_view","arguments":{"tab_id":123,"ref":"@e3","after":{"snapshot":"full","scope":"viewport"}}}
{"operation":"wait","arguments":{"tab_id":123,"semantic_ready":{"query":"Results","roles":["heading"]},"snapshot":"full"}}
```

Use the exact returned tab ID and current observed ref. View `after` requires Browser `viewAfter:2`; it supports the existing full/delta and bounded wait options, never a second mutation. A delta must use the current matching snapshot projection. Compound view actions require the exact ref and same document; they do not use the standalone hover/scroll-into-view stale-rebinding path. The existing UI action may itself affect page state (including foreground, scrolling and hover events). A post-action wait/snapshot failure preserves the primary receipt; observe the exact tab instead of replaying it. If no current action receipt is available, treat the outcome as uncertain. An admitted view operation uses ordered, single-use Local authorization for its existing UI effects and the initial observation. Emergency Stop, runtime restart, connection, consent or document change prevents additional effects; Stop then Resume does not renew the old invocation. An already-admitted native effect may finish. If permission changes while the bounded observation is underway, its receipt is discarded, not replayed. Full semantic-ready wait plus snapshot requires Browser `wait:5` and matches the exact same document; text wait plus snapshot remains `wait:4`. Older workers can continue using the separate standalone operations.

Inventory guidance: `find` filters names/values from a fresh capped snapshot (with optional role and exact matching), returns current refs and reports snapshot identity/truncation; `snapshot(query,roles)` is preferred for targeted discovery before the cap; normal click already handles scroll-to-target when appropriate. `open` is ordinary tab navigation; `navigate` preserves observation and supports the per-navigation cache override. `reload` reloads a web page; `reload_extension` is the explicit unpacked-extension developer operation, never a Store update.

## Chrome Web Store updates

Equinox Browser is distributed and updated by the Chrome Web Store. Equinox Local's own updater does **not** overwrite, sideload or replace the extension package.

The source tree under [`extension/`](../extension/) is kept in this repository for auditability and development. Release packaging is deterministic and allowlist-based.

## Visible agent cursor

The extension can show a visible agent cursor and a local display name while an agent interacts with the page. These are user-controlled settings exposed in the popup and Control Center.

## Development

Automated browser tests were retired by maintainer decision. Browser releases still use an exact-file packaging allowlist. Readable Chrome PDF snapshots use the same bounded `pdfjs-dist` text extractor on macOS and Windows; raw PDF bytes are not exposed in tool results.

Package the extension source with:

```bash
npm run browser:package
```

Generated ZIP files are release artifacts and are intentionally not committed to Git.

**Source candidate 1.2.4 (superseded by 1.2.5):** adds `chat_bridge.recent` v10, a read-only, exact-conversation scoped recent transcript projection for the first-party Equinox Local Chat. This reads only the currently rendered user/assistant text within the selected Chrome tab, at most 12 turns, 24 messages, ~46,000 characters total, and no HTML, arbitrary page content or cookies. The existing v9 send/final capabilities remain backward compatible. 1.2.4 incorporates the 1.2.3 hidden composer focus fix. CWS submission/review remains maintainer-operated.

**Historical source candidate 1.2.5 (superseded by 1.2.6):** supersedes 1.2.4 and preserves all of its composer focus and recent-history protections. Adds `chat_bridge.live` v11: a separately labeled, ephemeral **read-only live assistant text preview** for the exact selected ChatGPT conversation/turn while generation is active. It reads at most 3,200 rendered Unicode code points and never labels partial output as a complete response or invents tool/result cards. Existing v9/v10 capabilities remain backward compatible. The Chrome Web Store ZIP must be submitted by the maintainer; developer unpacked extension verification is not Store approval.

**Native Chat installed-QA correction (2026-11-22):** In a real macOS Source Factory / current-user Chrome session, earlier Browser projections sometimes included ChatGPT's screen-reader-only H4 speaker heading in recent/live/final assistant text, including the in-progress placeholder `ChatGPT dedi:ChatGPT`. The current v12 source candidate excludes only a verified H4.sr-only speaker label when the remaining extracted text agrees with subsequent rendered child content. It does not blindly strip genuine assistant prose. Native Chat also restores existing Task Capsule associations after a restart from trusted internal data, checking the full Browser instance, tab and conversation identity. These source fixes are merged in main `a009015`, but the final fix has **not yet been verified in the reloaded developer extension**, and this is not a claim about the Chrome Web Store listing.

**Unreleased source candidate 1.2.6 / Chat Bridge v12 (ZIP prepared for maintainer submission):** Adds an optional, read-only semantic message projection to existing chat_bridge.recent, chat_bridge.live and chat_bridge.read_final responses. The v11 text, turn ids and delivery semantics remain unchanged. For a single trustworthy rendered Markdown root, the extension derives bounded Markdown TEXT for headings, emphasis, lists, code and quotes; it never sends remote HTML, external link URLs, or provider tool records. Complex DOM, media cards, multiple render roots, inconsistent or truncated content falls back to original text with richText: null. The Local bridge validates lengths (4,000 live, 5,000 per recent item with 46,000 total additional recent characters, 14,000 final), and the native renderer uses safe DOM text APIs. The previously prepared 1.2.5 ZIP remains unchanged. The new 1.2.6 CWS ZIP is staged for the maintainer; Store submission, approval and user installation are separate actions. Modern recent-history reads also refuse ambiguous multiple user/assistant units within a turn, marking the visible transcript partial rather than assigning the first reply an incorrect identity. No public release is implied by the source candidate.

**2026-11-21 live verification correction:** During the first real v11 generation, Chrome retained a hidden Stop button after the completed answer. The older ChatGPT continuation observer treated that hidden control as active generation, blocking final-answer completion and poll readiness. Source 1.2.5 now checks element visibility (connected, nonzero rectangle, non-hidden computed style) for both modern and legacy Stop controls. This is part of the same not-yet-submitted 1.2.5 candidate, not a separate Store update. The exact 3,200-character bounded assistant projection was read during a genuinely active QA turn.

**Source Factory acceptance (2026-11-22):** The installed macOS Source Factory has been verified at `a009015` with a valid deep code signature and a healthy single runtime. Authentic user-Chrome v12 transport delivered bounded semantic `richText` for completed replies and live previews, and the packaged Electron UI rendered headings, emphasis, lists and code. The exact Task Capsule drawer, keyboard focus/activation, conversation scrolling, light/dark layouts at normal and wide widths, English/Turkish labels, and Copy with restoration of the original clipboard were checked against the real GUI. **Still open:** reload the updated developer extension only after the exact ChatGPT conversation finishes generating, confirm the speaker-label fix through the newly loaded live worker, and verify selected-text Quote insertion while the composer is enabled. Continuous same-conversation Auto Continue generation has prevented a safe reload interval; these unverified items remain release blockers. Four native candidates for `a009015` passed but public Main publishing remains behind the required `native-chat-qa-gate` review. Do not equate the developer extension, prepared 1.2.6 ZIP or CI pass with a Chrome Web Store or signed public release.

**Equinox Browser 1.3.1 (2026-11-26 release preparation):** Retains actually observed public ChatGPT commentary across completed turns and reloads using bounded profile-local storage (240 rows, 512 KiB, 30 days). The extension ID, requested permissions and Chat Bridge v13 are unchanged. Unseen commentary and private reasoning are not reconstructed. The ZIP is for separate maintainer-submitted Chrome Web Store review; packaging does not publish it.

**Current source manifest:** 1.4.0. Chrome Web Store review/publication is independent of the Local Main channel. The store-installed version may differ from source.

**Historical Equinox Browser 1.3.0 (2026-11-25 release preparation):** The manifest is raised to **1.3.0 / Chat Bridge v13** without changing the pinned extension ID or permissions. The ZIP is produced for the maintainer's manual Chrome Web Store submission; an older deployed or draft version does not auto-update merely because this source version or Equinox Local's GitHub Release changes. The dated 1.2.9 checkpoint below is historical, not the current manifest.

**Historical Chrome Web Store review candidate (2026-11-22):** Manifest **1.2.9 / Chat Bridge v13** was the unreleased package candidate. The user's installed personal Chrome reports **manifest 1.2.8 / Bridge v12**, so reusing a 1.2.8 ZIP would risk a same-version collision. The public storefront displayed **1.2.2** on November 22, but the publisher's private developer dashboard redirected to Google sign-in and its pending/draft package version could not be read. The maintainer must verify the publisher dashboard version before submitting the owner-only ZIP, and select a version higher than *every* previously uploaded package. Chrome Web Store review submission does not imply installation, and automatic publishing stays off. All checkpoint-specific references below to 1.2.8 describe historical source candidates rather than the current package.

**Native Chat replacement (2026-11-24, development source):** The old first-party Chat UI and its 17 exclusive Chrome bridge operations have been retired. The extension retains the shared Telegram Chat Bridge operations (`inspect`, `deliver`, `read_final`, `model`, `stage_new`, `recent`, `live`) and the existing browser, Task Capsule, Auto Continue and Fresh Chat Resume mechanisms. The new Chat experience will mount the genuine isolated provider view inside Equinox Local. The previous Chrome-backed continuation workflow remains supported until native continuity is proven. See the [approved replacement plan](plans/native-chat-codex-replacement.md). No extension release is implied by source changes.

**Equinox Browser 1.3.2:** Preserve paragraph boundaries when checking multiline Auto Continue and Fresh Chat Resume prompts. The extension ID and permissions are unchanged. Chrome Web Store review and distribution remain separate from Equinox Local publication.

**Equinox Browser 1.3.3:** Tightens top-frame continuation sender validation and handles missing Chrome API values and incomplete browser geometry safely. Extension ID, permissions and Native Messaging protocol remain unchanged.

**Source maintenance candidate 1.3.5:** recognizes the current visible ChatGPT Stop control, preserves exact continuation identity, masks credential-bearing public URLs, repairs CDP object and network-wait lifecycles and popup refresh ordering, and fixes scrolled drag target checks. The extension retains its existing ID, permissions and protocol; Store submission and approval remain separate maintainer actions.

**Source maintenance candidate 1.3.6:** distinguishes viewport-relative CDP element geometry from document-relative screenshot clipping and annotations. Live Factory diagnostics confirmed visible references and pointer drag at a 1,500 CSS-pixel scroll offset, correct reference screenshot pixels and all four visible annotation labels, confirmation dialog handling, and concurrent network-idle waits. The prior 1.3.5 package remains unchanged; the new package retains the existing extension ID and permissions.

**Historical source maintenance candidate 1.3.8:** recovers explicitly disconnected native ports and aligns full-page screenshot limits with the host. The preceding 1.3.7 negotiates bounded Native Messaging fragmentation with updated hosts, preserves legacy frame-limit behavior, repairs same-origin iframe hit testing and Turkish stop-control detection, and prevents explicitly revoked public-progress entries from being restored across profile tabs. Existing extension identity and permissions are unchanged; live verification and Store approval are separate.

**Equinox Browser 1.4.0 (2026-12-30 source release):** improves bounded semantic observations, debugger-session and reference ownership, precise pointer target verification, and verified public ChatGPT progress ordering. The extension retains its existing ID, seven permissions and Native Messaging protocol v1. The separately prepared Chrome Web Store package requires maintainer submission and review; the Local GitHub Release does not publish the extension.
