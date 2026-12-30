# Native desktop engine evaluation

## Decision question

Equinox Local owns the agent-facing desktop contract, admission, recovery, task context and distribution. The current native implementations use the pinned Peekaboo engine on macOS and winapp on Windows. A replacement is justified by a measured improvement in the **whole workflow**, not by a new tool name, a smaller dependency count, or unsupported claims about native-agent parity.

The initial preferred direction is to keep the proven mutation and semantic engine while evaluating a smaller Local-owned read/capture plane and process/lifecycle improvements. An independently built engine must earn a transition; existing protected input, OS permission and exact-window semantics are not disposable. A reusable library can be a legitimate implementation of a Local-owned host even if we do not rewrite every platform API integration. Clearly disclose such dependencies.

## Baseline and candidate measurement

For each target platform record the exact runtime, native engine and fixture version. Compare current engine and candidate on the same machine, app, target window, native permission grants and expected evidence. Alternate in warm/cold runs, record at least ten warm and three cold samples where feasible, failures, median and observed tail/range. Separate native engine/host time, model-facing calls, local bridge/serialization, hosted connector time, and user-visible final verification. Do not treat the hosted delay as the native engine's processing time.

Record native helper process count, actual resident/physical memory where observable (summed RSS overcounts shared pages), package bytes/runtime dependencies and cold startup cost. Native screenshot comparisons require the same pixel region, resolution and capture semantics; separately report thumbnail/contact sheet/storage versus requested full-resolution still. Compare useful semantic fields/selection evidence rather than simply stripping data.

## Required acceptance beyond one fixture

| Workflow | Comparison required |
| --- | --- |
| App/window acquisition | Exact process and window identity, title ambiguity, multiple/hosted windows, stale ownership and no implicit foreground. |
| Semantic read | Comparable AX/UIA hierarchy, roles, labels, values, actual selected/disabled state, native identifiers, pruning and bounded truncation; no protected value disclosure. |
| Visual read | Exact owned window/physical region, mixed DPI and multi-monitor geometry, minimized/occluded/unsupported behavior made explicit; no silent display/foreground fallback. |
| Input | Exact current target and scoped action, text/key/click/scroll/drag/paste/menu/dialog and platform-native patterns; no implicit focus, stale reference or unsafe coordinate guess. |
| Follow-up | One admitted action then bounded same-window verification with exact outcome/uncertainty, no duplicate input on error, stale state or transport failure. |
| Ownership & permissions | Stable signed Local app ownership on macOS, native Accessibility and Screen Recording checks without requesting new permissions; Windows UIA/UIPI and process ownership, no new privilege or bypass. Stop/revocation rechecked immediately before input and after queued locks. |
| Lifecycle | No orphan helper or process after shutdown/update, bounded startup and failures; no alternate remote control system, support current platform architectures and existing signed distribution model. |

Use synthetic fixtures for precise assertions, then explicitly authorized representative native, Electron/WebView and standard Windows applications across both architectures/platforms where available. Existing engines, wrappers and host approval semantics remain until a candidate demonstrates equal correctness on required workflows plus a material repeatable improvement in local cost, context or calls. Physical Windows tests must use Windows; a cross-compile or Mac-source review is not live proof. On macOS, an external temporary test executable does not establish the installed stable application's TCC grant. A controlled candidate must use the existing stable signed owner without weakening permission behavior; if it cannot obtain an existing grant, stop rather than requesting broader access for a benchmark.

## Rollout

1. Improve active engine wrappers, reduce duplicated agent calls and unnecessary processes, and clarify native behavior that cannot guarantee exact pixels or background focus. Verify the installed development source.
2. Where the baseline demonstrates a bottleneck, test a read-only Native candidate (exact window inventory/semantic projection or one-frame capture) behind the existing gateway and admission boundary. Start with isolated owned fixtures; no product-wide fallback or engine switch. Compare local latency, resource footprint and safety.
3. A persistent Windows native-library host is a potential route to reduce repeated CLI process startup. Verify library licensing, package distribution and architecture, UIA COM thread/cache requirements, precise HWND/PID identity and physical coordinates, explicit no-activation behavior, and existing desktop input arbitration. Windows mutation replacement is a distinct gated milestone, not a consequence of faster reads.
4. Only after representative live evidence and independent review decide whether to keep the existing engine, use a smaller native host with pinned library, or replace a platform engine. Removing shipping dependencies is separate from the current source optimization; signed Main publication remains separately authorized.
