// The agent reads the admitted native receipt; this projection is not an input
// reference, target resolver, permission check or action. Only the pinned
// response shapes are rendered. Unknown or malformed shapes retain native text.
import { registerAgentProjector } from "./agent-presentation.js";
const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v) ? v : null;
const own = (v, key) => Object.hasOwn(v, key);
const json = (v) => JSON.stringify(v);
const safeInteger = (v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const safeLabel = (v) => /^[A-Za-z][A-Za-z0-9_.-]*$/u.test(v) ? v : json(v);
const legend = (geometry) => 'Use window="<HWND>" + exact selector. Indented rows; defaults enabled/on-screen/not invokable; optional state unknown. ' + (geometry ? 'rect=[x,y,width,height] in native coordinate space.' : 'Routine bounds/class/DPI omitted for selector-based reads. presentation:full for geometry/native details. Rect when shown: [x,y,width,height].');
const elementKeys = new Set(["type", "name", "selector", "id", "automationId", "className", "isEnabled", "isOffscreen", "isInvokable", "isEditable", "hasMoreChildren", "x", "y", "width", "height", "children", "value", "toggleState", "expandState", "scrollDir", "depth", "parentSelector", "ancestorPath", "windowHandle", "invokableAncestor"]);
const extraFields = (value, excluded) => Object.entries(value).filter(([k]) => !excluded.has(k)).map(([k, v]) => ` ${/^[A-Za-z][A-Za-z0-9_]*$/u.test(k) ? k : json(k)}=${json(v)}`).join("");
function formatElement(value, depth, lines, count, geometry = false) {
    const e = record(value);
    if (!e || depth > 60 || ++count.value > 10000 || typeof e.type !== "string" ||
        typeof e.isEnabled !== "boolean" || typeof e.isOffscreen !== "boolean" || typeof e.isInvokable !== "boolean" ||
        ![e.x, e.y, e.width, e.height].every(finite) || Number(e.width) < 0 || Number(e.height) < 0 ||
        (own(e, "name") && typeof e.name !== "string") || (own(e, "selector") && typeof e.selector !== "string") ||
        (own(e, "children") && !Array.isArray(e.children)) ||
        (own(e, "windowHandle") && !safeInteger(e.windowHandle)) ||
        (own(e, "isEditable") && typeof e.isEditable !== "boolean") || (own(e, "hasMoreChildren") && typeof e.hasMoreChildren !== "boolean"))
        return false;
    let row = "  ".repeat(depth) + safeLabel(e.type) + (typeof e.name === "string" ? " " + json(e.name) : "");
    const hasSelector = typeof e.selector === "string" && e.selector.length > 0;
    if (typeof e.selector === "string")
        row += " selector=" + json(e.selector);
    // The opaque native selector, not geometry, admits semantic input. Keep
    // geometry where no selector exists; the explicit full view retains every
    // coordinate for pointer-sensitive work.
    if (!hasSelector)
        count.unreferenced = (count.unreferenced ?? 0) + 1;
    if (geometry || !hasSelector)
        row += " rect=" + json([e.x, e.y, e.width, e.height]);
    if (!e.isEnabled)
        row += " disabled";
    if (e.isOffscreen)
        row += " offscreen";
    if (e.isInvokable)
        row += " invokable";
    if (own(e, "isEditable"))
        row += " editable=" + String(e.isEditable);
    if (own(e, "hasMoreChildren"))
        row += " moreChildren=" + String(e.hasMoreChildren);
    // No optional data disappears: IDs, UIA Value, toggle/expand states,
    // collapsed ancestor paths, and native invokable ancestor hints survive.
    for (const key of ["id", "automationId", "className", "value", "toggleState", "expandState", "scrollDir", "depth", "parentSelector", "ancestorPath", "windowHandle", "invokableAncestor"]) {
        if (!own(e, key))
            continue;
        // UIA class is useful for a nameless/unreferenced node, but redundant
        // for a named node with an exact discovered selector.
        if (!geometry && key === "className" && hasSelector && typeof e.name === "string" && e.name.length > 0)
            continue;
        if (!geometry && key === "invokableAncestor") {
            const ancestor = record(e[key]);
            if (ancestor && typeof ancestor.selector === "string" && ancestor.selector) {
                const omit = new Set(["x", "y", "width", "height", "className"]);
                const semantic = Object.fromEntries(Object.entries(ancestor).filter(([k, v]) => !omit.has(k) && !(k === "isEnabled" && v === true) && !(k === "isOffscreen" && v === false) && !(k === "isInvokable" && v === false)));
                row += ` ${key}=${json(semantic)}`;
                continue;
            }
        }
        row += ` ${key}=${json(e[key])}`;
    }
    if (Array.isArray(e.children) && e.children.length === 0)
        row += " children=[]";
    row += extraFields(e, elementKeys);
    lines.push(row);
    if (Array.isArray(e.children))
        for (const child of e.children)
            if (!formatElement(child, depth + 1, lines, count, geometry))
                return false;
    return true;
}
const inspectKeys = new Set(["depth", "interactive", "hideDisabled", "hideOffscreen", "windows"]);
const windowKeys = new Set(["hwnd", "title", "elementCount", "elements"]);
const semanticWindowKeys = new Set([...windowKeys, "className", "windowDpi", "scale", "dpiAwareness"]);
const searchKeys = new Set(["matchCount", "hasMore", "matches"]);
const propertyKeys = new Set(["elementId", "element", "properties"]);
const focusKeys = new Set(["hasFocus", "element"]);
const waitKeys = new Set(["found", "waitedMs", "element", "timedOut"]);
const noKeys = new Set();
function formatWindowsPayload(value, geometry = false) {
    if (Array.isArray(value)) {
        if (value.some(v => {
            const w = record(v);
            return !w || !safeInteger(w.hwnd) || !safeInteger(w.processId) ||
                (own(w, "title") && w.title !== null && typeof w.title !== "string") || !finite(w.width) || !finite(w.height);
        }))
            return null;
        if (new Set(value.map(w => w.hwnd)).size !== value.length)
            return null;
        const excluded = new Set(["hwnd", "processId", "title"]);
        return [`Windows (${value.length})`, ...value.map(w => `HWND ${w.hwnd} PID:${w.processId}${own(w, "title") ? " title=" + json(w.title) : ""}` + extraFields(w, excluded))].join("\n");
    }
    const p = record(value);
    if (!p)
        return null;
    const lines = [];
    if (Array.isArray(p.windows)) {
        if (!safeInteger(p.depth) || typeof p.interactive !== "boolean" || typeof p.hideDisabled !== "boolean" || typeof p.hideOffscreen !== "boolean" || p.windows.length > 5000)
            return null;
        lines.push(`UIA tree depth=${p.depth} interactive=${p.interactive} hideDisabled=${p.hideDisabled} hideOffscreen=${p.hideOffscreen}` + extraFields(p, inspectKeys), legend(geometry));
        const seen = new Set(), count = { value: 0, unreferenced: 0 };
        for (const value of p.windows) {
            const w = record(value);
            if (!w || !safeInteger(w.hwnd) || seen.has(w.hwnd) || (own(w, "title") && typeof w.title !== "string") || !Array.isArray(w.elements) ||
                typeof w.elementCount !== "number" || !Number.isSafeInteger(w.elementCount) || w.elementCount < 0)
                return null;
            seen.add(w.hwnd);
            const before = count.value, unreferenced = count.unreferenced, windowRows = [];
            for (const element of w.elements)
                if (!formatElement(element, 1, windowRows, count, geometry))
                    return null;
            if (count.value - before !== w.elementCount)
                return null;
            lines.push(`HWND ${w.hwnd}${typeof w.title === "string" ? " " + json(w.title) : ""} elements=${w.elementCount}` + extraFields(w, geometry || count.unreferenced > unreferenced ? windowKeys : semanticWindowKeys), ...windowRows);
        }
        return lines.join("\n");
    }
    if (Array.isArray(p.matches)) {
        if (typeof p.matchCount !== "number" || !Number.isSafeInteger(p.matchCount) || p.matchCount < 0 || typeof p.hasMore !== "boolean")
            return null;
        lines.push(`UIA search matches=${p.matchCount} hasMore=${p.hasMore}` + extraFields(p, searchKeys), legend(geometry));
        const count = { value: 0 };
        for (const element of p.matches)
            if (!formatElement(element, 0, lines, count, geometry))
                return null;
        return lines.join("\n");
    }
    if (typeof p.elementId === "string" && record(p.element) && record(p.properties)) {
        lines.push(`UIA properties elementId=${json(p.elementId)}` + extraFields(p, propertyKeys) + (geometry ? " (rect=[x,y,width,height])" : " (semantic; full for native details)"));
        const element = record(p.element);
        const properties = record(p.properties);
        // The requested UIA property dictionary is the authoritative read. If
        // its Value exactly duplicates the element summary, show it once.
        const compactElement = !geometry && own(element, "value") && own(properties, "Value") && element.value === properties.Value
            ? Object.fromEntries(Object.entries(element).filter(([key]) => key !== "value")) : element;
        if (!formatElement(compactElement, 0, lines, { value: 0 }, geometry))
            return null;
        lines.push("Properties: " + json(p.properties));
        return lines.join("\n");
    }
    if (typeof p.elementId === "string" && Object.keys(p).every(key => key === "elementId" || key === "text") && (!own(p, "text") || typeof p.text === "string")) {
        return "Native get_value text:" + extraFields(p, noKeys);
    }
    if (typeof p.hasFocus === "boolean") {
        lines.push(`UIA focused hasFocus=${p.hasFocus}` + extraFields(p, focusKeys));
        if (own(p, "element")) {
            lines.push(legend(geometry));
            if (!formatElement(p.element, 0, lines, { value: 0 }, geometry))
                return null;
        }
        return lines.join("\n");
    }
    if (typeof p.found === "boolean" && typeof p.timedOut === "boolean" && p.timedOut === false && finite(p.waitedMs)) {
        lines.push(`UIA wait found=${p.found} timedOut=${p.timedOut} waitedMs=${p.waitedMs}` + extraFields(p, waitKeys));
        if (own(p, "element")) {
            lines.push(legend(geometry));
            if (!formatElement(p.element, 0, lines, { value: 0 }, geometry))
                return null;
        }
        return lines.join("\n");
    }
    return null;
}
// Called only after the domain has validated the canonical exact target when
// a compound's existing max_chars cap would cut the native JSON mid-element.
// The final MCP projection also uses the same formatter for complete receipts.
export function projectWindowsSemanticText(text, geometry = false) {
    if (text.length > 2 * 1024 * 1024)
        return null;
    try {
        const output = formatWindowsPayload(JSON.parse(text), geometry);
        return output && Buffer.byteLength(output) < Buffer.byteLength(text) ? output : null;
    }
    catch {
        return null;
    }
}
export function boundSemanticLines(text, limit) {
    if (text.length <= limit)
        return text;
    const lines = text.split("\n"), retained = [];
    let used = 0;
    for (const line of lines) {
        if (used + line.length + 1 > limit - 180)
            break;
        retained.push(line);
        used += line.length + 1;
    }
    retained.push(`[${lines.length - retained.length} further lines omitted by max_chars. Not proof of absence; request a narrower tree or larger budget.]`);
    return retained.join("\n");
}
const macElement = /^  (elem_\d+) - (?:("[^"\r\n]*") - )?at \((-?\d+), (-?\d+)\) size (\d+)[x×](\d+)((?: - .*)?)$/u;
const macGroup = /^([^\r\n]+) \((\d+) found, (\d+) actionable\):$/u;
function projectMacObservation(text) {
    // Exact native heading and opaque snapshot; preserve all non-row fields,
    // truncation warnings, selection/coordinate references and image receipts.
    if (!/^(?:UI Text Inspection|📸 UI State Captured)\nSnapshot ID: ps1_[0-9a-f]{32}(?:\n|$)/u.test(text))
        return null;
    const semantic = text.startsWith("UI Text Inspection\n");
    const lines = text.split("\n");
    const start = lines.indexOf("UI Elements:");
    if (start < 0)
        return null;
    let count = 0;
    // Rewrite only complete counted groups. Native labels may include quotes
    // or newlines; on an ambiguous row leave the entire observation untouched.
    for (let i = start + 1; i < lines.length; i++) {
        const group = macGroup.exec(lines[i]);
        if (!group)
            continue;
        const size = Number(group[2]), actionable = Number(group[3]);
        if (!Number.isSafeInteger(size) || size < 1 || size > 5000 || actionable > size || i + size >= lines.length)
            return null;
        const compact = [];
        for (let j = 1; j <= size; j++) {
            const row = macElement.exec(lines[i + j]);
            if (!row)
                return null;
            compact.push(`  ${row[1]}${row[2] ? " " + row[2] : ""}${semantic ? "" : ` [${row[3]},${row[4]},${row[5]},${row[6]}]`}${row[7]?.replace(/^ - /u, " ") ?? ""}`);
        }
        count += size;
        lines[i] = `${group[1]} (${size}; ${actionable} actionable):`;
        lines.splice(i + 1, size, ...compact);
        i += size;
    }
    if (!count)
        return null;
    lines[start] = semantic ? "UI Elements (semantic; bounds omitted; presentation:full for geometry):" : "UI Elements [x,y,width,height]:";
    // These exact native hints are redundant after the snapshot/element IDs,
    // but every data-bearing line and unknown warning stays as returned.
    if (lines.at(-2) === "Use element IDs with click, type, and other interaction commands." &&
        lines.at(-1) === "If text looks incomplete, use `see` for a screenshot-based observation.") {
        lines.splice(-2, 2, "Use current snapshot + element ID. If incomplete, use see.");
    }
    return lines.join("\n");
}
function projectMacVerification(text) {
    if (!/^Verification satisfied after [1-9]\d* sample\(s\) in \d+(?:\.\d+)?s\.\n/u.test(text))
        return null;
    return text.replace(/^Verification satisfied after ([1-9]\d*) sample\(s\) in (\d+(?:\.\d+)?s)\./u, "Verified ($1 samples, $2).")
        .replace(/^(\d+\. [a-z_]+): satisfied — /gmu, "$1 OK — ");
}
const readHeader = /^Read-only first AX observation\. Exact target: (PID:[1-9]\d{0,9}, window_id=[1-9]\d{0,9})\. Reuse its snapshot; after:true requests a fresh tree\. No extra focus or launch\.$/u;
const launchHeader = /^First fresh AX observation\. Exact target: (PID:[1-9]\d{0,9}, window_id=[1-9]\d{0,9})\. Reuse its snapshot; after:true requests another fresh tree\. No extra focus or replay\.$/u;
const exactHeader = /^Exact target: (PID:[1-9]\d{0,9}, window_id=[1-9]\d{0,9})\. Reuse its snapshot; after:true requests a fresh tree\.$/u;
const compoundWin = /^(Exact target: PID:[1-9]\d{0,9}, window="[1-9]\d*"\. Native visible owner inventory matched before and after this separate UIA observation; not an atomic snapshot or new input authority\. Use exact selectors with this HWND\.|Original action was not replayed\. Fresh UIA evidence is an observation, not proof that the action caused it\.\nFresh exact-HWND (?:tree|value) observation:)\n([\s\S]+)$/u;
function projectCompoundWindows(text, geometry) {
    const matched = compoundWin.exec(text);
    if (!matched)
        return null;
    const suffixMatch = matched[2].match(/\nRequested value postcondition: (?:satisfied|not satisfied|unknown)\.$/u);
    const jsonText = suffixMatch ? matched[2].slice(0, -suffixMatch[0].length) : matched[2];
    const view = projectWindowsSemanticText(jsonText, geometry) ?? (jsonText.startsWith("UIA tree depth=") ? jsonText : null);
    if (!view)
        return null;
    const header = matched[1].startsWith("Exact target:") ?
        matched[1].replace(" Native visible owner inventory matched before and after this separate UIA observation; not an atomic snapshot or new input authority. Use exact selectors with this HWND.", " Owner matched before/after; separate UIA observation, not atomic.") :
        matched[1].replace("Original action was not replayed. Fresh UIA evidence is an observation, not proof that the action caused it.", "Follow-up observation; action not replayed, causality unproven.");
    return header + "\n" + view + (suffixMatch?.[0] ?? "");
}
const windowsActionNames = new Set(["click", "invoke", "set_value", "paste", "send_keys", "scroll", "scroll_into_view", "drag", "hover", "focus"]);
function projectWindowsActionReceipt(operation, text) {
    if (!windowsActionNames.has(operation))
        return null;
    try {
        const p = record(JSON.parse(text));
        if (!p || !safeInteger(p.hwnd) || own(p, "error") || own(p, "errors") ||
            !(typeof p.elementId === "string" || typeof p.keys === "string" || typeof p.from === "string" && typeof p.to === "string"))
            return null;
        // Keep every native field (warnings, exact identity, performed action,
        // coordinates and outcome annotations included), without extra nesting.
        return `Native ${operation} receipt:` + extraFields(p, noKeys);
    }
    catch {
        return null;
    }
}
const macCaveat = "The action was not replayed. Follow-up evidence is for the specified window; it does not prove causality or clear native completion-evidence debt. Unknown/truncated observations are not proof.";
const uncertain = /^\[ambiguous\]|^\[postcondition satisfied; action receipt ambiguous\]|Native action outcome may be uncertain:|(?:Follow-up observation|First AX observation|Postcondition verification|Requested screenshot) (?:unavailable|failed|did not succeed)|Follow-up ((?:observation )?exceeded|could not be packaged)|native restore\/foreground may already have occurred|no action was taken|Requested value postcondition: (?:not satisfied|unknown)|Verification (?:not satisfied|failed|timed out)/imu;
function desktopProjector(input) {
    // Successful native primary receipts can still have unavailable follow-up
    // evidence. Preserve every block unaltered when the compound is incomplete,
    // rather than mistakenly compacting a diagnostic that must remain prominent.
    if (input.outcome !== "returned" || uncertain.test(input.text) || input.arguments.include_elements === true)
        return null;
    const after = record(input.arguments.after);
    const geometry = input.arguments.include_screenshot === true || after?.observation === "both" || typeof input.arguments.class_name === "string";
    let changed = false;
    // A multiline/ambiguous native AX row invalidates the whole projection,
    // including its otherwise compressible target header.
    if (input.texts.some(text => /^(?:UI Text Inspection|📸 UI State Captured)\n/u.test(text) && text.includes("UI Elements:") && !projectMacObservation(text)))
        return null;
    const texts = input.texts.map(text => {
        let output = projectMacObservation(text) ?? projectMacVerification(text) ?? projectWindowsSemanticText(text, geometry) ?? projectCompoundWindows(text, geometry) ?? projectWindowsActionReceipt(input.operation, text);
        if (!output) {
            const read = readHeader.exec(text), launch = launchHeader.exec(text), exact = exactHeader.exec(text);
            if (read)
                output = `Exact target: ${read[1]} (read-only; no focus or launch).`;
            else if (launch)
                output = `Exact target: ${launch[1]} (fresh AX; no extra focus or replay).`;
            else if (exact)
                output = `Exact target: ${exact[1]}.`;
            else if (text.startsWith("[action receipt and follow-up]\n") && text.includes(macCaveat))
                output = text.replace(macCaveat, "Follow-up is separate evidence, not proof of causality or debt clearance. Action not replayed; incomplete evidence is not proof.");
        }
        if (output && Buffer.byteLength(output) < Buffer.byteLength(text)) {
            changed = true;
            return output;
        }
        return text;
    });
    return changed ? texts : null;
}
registerAgentProjector("desktop", ["inspect_ui", "see", "window", "app", "list_windows", "search", "get_property", "get_value", "get_focused", "wait_for", "verify_state", "click", "type", "press", "scroll", "action", "set_value", "drag", "paste", "invoke", "send_keys", "scroll_into_view", "hover", "focus"], desktopProjector);
