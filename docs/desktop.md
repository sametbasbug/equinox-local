# Native desktop workflow

Use `desktop_call` for local application UI. For web pages, prefer the
Equinox Browser gateway instead. macOS and Windows share the gateway, but
their Accessibility and UI Automation identifiers, capture semantics and
permission models are different. Use known operations directly. Live
`capabilities` discovery is useful only for unfamiliar operations or fields.
There is no preliminary desktop status, catalog refresh or permission-probe
step required before ordinary commands; the native bridge admits each call.
Use `status` for diagnosis, `refresh` for an intentionally refreshed catalog,
and `restart` only for a malfunctioning engine. On macOS, explicit status
refreshes native compatibility and permission evidence. Control Center
readiness without a permission probe can reuse the current connection’s bounded
60-second catalog instead of repeatedly launching a version check.

## Observe, act, observe

Start with a text-only observation when labels, values or controls suffice.
Identify the exact window before acting. Use an explicitly requested
screenshot for layout, visible overlays or unavailable semantic evidence.

| | macOS (Peekaboo) | Windows (winapp) |
| --- | --- | --- |
| Window inventory | `window`, `action:"list"` | `list_windows` |
| Semantic read | `inspect_ui`, exact `app_target:"PID:<id>"` and `window_id` | `inspect_ui`, exact `window:"<HWND>"` |
| Visual read | `see`, exact window; `pixels_only:true` for visual-only read without AX, or optional window-local `roi` for combined read | `screenshot`, exact target; native can composite owned dialogs |
| Combined read | `see` includes a semantic snapshot | `inspect_ui` with `include_screenshot:true` (exact HWND, no selector/ancestors) |
| Post-action read | `after:true` on supported exact-target operations | `after:true` on supported exact-HWND operations |

For an already-running macOS app with a known exact PID, acquire its
first semantic observation in one read-only call:

```json
{"operation":"window","arguments":{"action":"list","app":"PID:<id>","after":true}}
```

This requires a complete matching inventory and exactly one native
on-screen semantic window. For multiple windows, use
`"after":{"target_title":"Exact window title"}` to select one exact title
within that PID. A successful response returns the bounded fresh AX
snapshot and exact window ID without the redundant inventory. A malformed,
partial, ambiguous or unobservable inventory retains bounded diagnostics
instead; no application launch, focus or input is performed. Direct
`inspect_ui`/normal `see` with an exact `target_title` use the same strict
inventory validation.

When the desired task actually requires starting an app, combine the native
launch and first semantic observation:

```json
{"operation":"app","arguments":{"action":"launch","name":"<app name>","after":true}}
```

The launch/readiness operation retains its existing foreground and permission
rules. `after` requests window readiness and a bounded fresh AX tree only
following a successful exact-PID launch receipt. If no unique matching window
is confirmed, Local retains the launch receipt and available inventory. No
additional launch, focus or screenshot is attempted. A cold launch that can
activate an app still requires native explicit foreground admission. Local
paths and file URIs in `openTargets` are subject to agent file access policy.

For example, after an explicit macOS exact-window inspection:

```json
{"operation":"set_value","arguments":{"snapshot":"<observed snapshot>","on":"<observed element ID>","value":"example","after":true}}
```

The gateway resolves the follow-up target from its retained, unexpired
exact-window snapshot. The native engine still decides whether the original
snapshot can be acted on; no implicit PID is inserted into background
`type` or `press` requests. Copy native element IDs exactly. A new
observation has its own snapshot and element IDs. Do not reuse element
references from an older observation or infer targets from the shape of an
ID.

The macOS shorthand also works for `action` and bounded same-window
background `drag` with a known exact snapshot, and for `paste` with a
matching explicit numeric PID and window ID. A cross-window drag may not
use this shorthand. Paste file sources remain subject to the configured
agent file access policy.

An object is useful when the default tree is not sufficient. macOS
`after` supports `max_depth`, `max_elements`, `max_children`,
`observation:"tree"|"region"|"window"|"none"` and existing exact state
predicates. Region requires an exact window-local ROI; none requires
predicates. Explicit predicates may also request
`verification_timeout_ms` (100–5,000 ms; default 1,500) and
`stable_samples` (2–10; default 2) for a bounded asynchronous UI
postcondition. These are native polling settings, not repeated mutations.
Native ambiguity and completion-evidence rules remain authoritative; the
wrapper does not automatically invoke verification a second time or
replay the action.

For Windows when the exact PID is already known, acquire a window and
its first bounded semantic tree in one agent call without launching or
focusing an app:

```json
{"operation":"list_windows","arguments":{"pid":1234,"after":{"target_title":"Exact window title"}}}
```

Use `after:true` for exactly one native-visible same-PID window, or use
`after.window` with an exact observed HWND to select that row. The gateway
matches the native window inventory, requests an exact-HWND UIA tree and
checks the owner inventory again before returning the tree. Missing,
multiple, differently owned (including hosted app frames), unsafe numeric
handles or changed identity fail with available inventory; there is no
largest-window or foreground guessing. It is a read-only observation
with matching before/after owner evidence, not an atomic process-generation
binding or an input reference. Existing app launch behavior is unchanged.

For example, after an exact Windows HWND and selector have been observed:

```json
{"operation":"set_value","arguments":{"window":"<HWND>","selector":"<observed selector>","value":"example","after":{"observation":"both","depth":8,"interactive":false}}}
```

Windows `after` supports a UIA tree, exact selector value, native
screenshot or both. Native screenshots may composite owned dialogs even
for an exact HWND; inspect the scope receipt. The pinned winapp CLI can
restore a minimized target or foreground it during a capture fallback
even when explicit `focus` and `capture_screen` are omitted. Neither a
screenshot nor `include_screenshot:true` guarantees background-only
operation; request text-only UIA if foreground changes must be avoided.
This differs from the Windows short `capture` sampler, whose background
mode does not fall back to screen capture. See the [pinned upstream
screenshot and desktop-turn behavior](https://github.com/microsoft/winappCli/blob/v0.9.0/docs/ui-automation.md).
Tree follow-up defaults to depth 6 and interactive
elements; supply `depth`, `interactive`, `hide_disabled` or
`hide_offscreen` when the task needs a different scope. The default text
preview is bounded at 16,000 characters; `max_chars` can request up to
100,000. A truncated preview retains the start and end; it is never proof
that a control is absent. An expected value is compared only against the
actual UIA Value property, not an accessible Name fallback.

Agent MCP desktop observations are concise by default. macOS semantic
`inspect_ui` shows current snapshot and element IDs, accessible labels, values,
and meaningful state; routine element bounds are omitted. `see` keeps native
geometry and the image coordinate reference. Windows semantic UIA results
show one exact HWND and an indented control tree with native selectors, labels,
values, meaningful disabled/offscreen/invokable/editable state, incomplete-tree
markers and ancestor/alternate action references. Routine selector-based
bounds/class/DPI and redundant ancestor details are not echoed. Selectorless
rows, explicit visual combinations and class-filter queries retain geometry;
actual requested UIA property values remain exact. This is a presentation, not
a new source of input authority.

Top-level `presentation:"full"` suppresses the agent projection of the
selected operation receipt; it does not select a different execution or
expand a receipt already bounded by the operation. On macOS it retains
native observation text and geometry. On Windows set `arguments.view:"full"`
up front for native formatted JSON and bounded raw follow-up data, including
when a supported action requests a UIA follow-up. Full requests do not
perform an extra observation. The compact Windows compound view applies
its existing text budget to complete semantic lines when native JSON would
otherwise be clipped. Missing rows remain explicit and never establish
absence. Canonical target/ownership checks and replay evidence are unchanged;
unknown, malformed, failed or uncertain receipts remain prominent. CLI and
internal batch receipts retain their canonical representation.

## Evidence and visual payloads

A compound call performs one admitted action and the explicitly requested
observation, not a transaction or a second action. Do not repeat an input
merely because its follow-up failed or its native action receipt was
ambiguous. An observed state does not prove what caused it. The wrapper
does not clear the native completion-evidence debt or infer successful
dispatch.

For a macOS window with unavailable or unnecessary AX evidence, request an
exact pixels-only observation directly:

```json
{"operation":"see","arguments":{"pixels_only":true,"app_target":"PID:<id>","window_id":1234,"resolution_cap":960}}
```

If the exact PID and unique exact on-screen title are already known, use
`target_title` instead of `window_id`. The bundled ScreenCaptureKit helper
resolves the title only within that PID and refuses missing or multiple
matches. A permitted screen recording of that specific window stops at the
first complete frame; it does not wait a recording duration, generate a
contact sheet, touch Accessibility, focus an app, capture the display, or
request new permissions. It verifies the owner, process launch identity,
window identity and dimensions before retaining a single managed PNG.
Pixels-only reads do not create an AX snapshot or an input coordinate
reference. Use the separate native action admission workflow before input.

The resolution cap defaults to 960 pixels on the long side (320–1,440).
A bounded image is returned inline; oversized images retain their verified
PNG in the managed capture directory for an explicit `image_view` read.
Omit `path`, `roi`, `snapshot`, and semantic traversal options for this mode.
For a combined AX and image observation, use normal `see` instead. This
option is macOS-specific; on Windows use the existing `screenshot` for
an exact observed HWND.

Screenshots are separate observations from text; background pixels can be
stale. Windows native screenshots may include a composite of the selected
window and owned dialogs; they are explicitly labeled from native metadata.
Do not interpret composite pixels as a single exact-window input coordinate.
The short exact-window background `capture` sampler does not silently fall
back to recording the screen. Explicit user-authorized foreground capture is
a distinct operation. No screenshots are added to semantic-only reads or
normal post-action trees.

Omit paths for temporary managed captures. The response identifies the
retained file; choose an explicit authorized destination only for durable
exports. A combined follow-up screenshot that exceeds the output cap returns
the bounded receipt (including the retained capture path when available) and an explicit inline-media omission notice;
it does not repeat the action or fabricate a smaller coordinate context.
For an existing PNG capture, use the Files gateway's `image_view` with a
pixel `region` and optional 1–4× zoom when a cropped inspection is useful:
this reads the original pixels in memory without recapture or copying to
ChatGPT. An image crop is an inspection, not a new native input reference.

The Windows bridge binds PNG inspection to the admitted regular-file identity and a bounded descriptor read; changed or replaced files fail rather than importing unrelated bytes. The native permissions, exact-window admission, Desktop Agent Access,
Emergency Stop, replay guard and bounded capture policies remain in force.
Pending requests are checked again after asynchronous native preflight, just
before each dispatch; Stop/Resume cannot revive a previously queued request.
Previously admitted native work may already have effects. Where Windows
paste changes the clipboard before a later input is blocked or fails, the
clipboard step is not repeated automatically.
