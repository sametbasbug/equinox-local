// Explicit rectangular clipping proof. A clip-path inset(0px) is a
// border-box clip, not "hidden"; intersect it like any real clip instead
// of excluding the whole document. Never accept arbitrary shapes, URLs,
// rounded corners, non-axis-aligned transforms or ambiguous geometry.
export function applyWorkspaceExplicitClip(node, style, bounds, expiresAt) {
    const legacy = style.clip.trim(), path = style.clipPath.trim();
    // The legacy clip property applies only to absolutely positioned
    // elements (absolute/fixed). A computed rect on an ordinary layout
    // box does not establish a clipping rectangle.
    const legacyActive = ["absolute", "fixed"].includes(style.position) && legacy !== "auto" && !/^rect\(auto,\s*auto,\s*auto,\s*auto\)$/iu.test(legacy);
    const legacyMatch = legacyActive ? /^rect\(([^()]*)\)$/u.exec(legacy) : null;
    const legacyTokens = legacyMatch ? legacyMatch[1].split(/,\s*/u).map(v => v.trim()) : [];
    const numeric = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:px|%)$/u;
    if (legacyActive && (legacyTokens.length !== 4 || legacyTokens.some(v => v !== "auto" && v !== "0" && (!numeric.test(v) || v.endsWith("%")))))
        return 10;
    if (path === "none" && !legacyActive)
        return 0;
    const match = path === "none" ? null : /^inset\(([^()]*)\)(?: border-box)?$/u.exec(path);
    if (path !== "none" && !match || !(node instanceof HTMLElement) || style.display === "contents" || style.display === "inline")
        return path !== "none" ? 6 : 10;
    const tokens = match ? match[1].trim().split(/\s+/u) : [];
    if (match && (tokens.length < 1 || tokens.length > 4 || tokens.some(t => !numeric.test(t) && t !== "0")))
        return 6;
    // Axis-aligned translation preserves the border rectangle. Reject
    // rotations, scales, perspective, zoom and fragmented boxes rather
    // than overestimating the actual visible polygon.
    let depth = 0;
    for (let p = node; p; p = p.parentElement) {
        if (Date.now() >= expiresAt || ++depth > 96)
            return 2;
        const s = getComputedStyle(p);
        if (s.perspective !== "none" || !["none", "0deg"].includes(s.rotate) || !["none", "1", "1 1", "1 1 1"].includes(s.scale) || s.zoom && s.zoom !== "1" && s.zoom !== "normal")
            return path !== "none" ? 6 : 10;
        if (s.transform !== "none") {
            try {
                const m = new DOMMatrixReadOnly(s.transform);
                if (m.m11 !== 1 || m.m22 !== 1 || m.m33 !== 1 || m.m44 !== 1 || [m.m12, m.m13, m.m14, m.m21, m.m23, m.m24, m.m31, m.m32, m.m34, m.m43].some(v => v !== 0))
                    return path !== "none" ? 6 : 10;
            }
            catch {
                return path !== "none" ? 6 : 10;
            }
        }
    }
    const rects = node.getClientRects(), r = node.getBoundingClientRect();
    if (rects.length !== 1 || r.width <= 0 || r.height <= 0)
        return path !== "none" ? 6 : 10;
    if (legacyActive) {
        const lengths = legacyTokens.map((v, i) => v === "auto" ? [0, r.width, r.height, 0][i] : Number.parseFloat(v));
        if (lengths.some(n => !Number.isFinite(n)))
            return 10;
        bounds.top = Math.max(bounds.top, r.top + lengths[0]);
        bounds.right = Math.min(bounds.right, r.left + lengths[1]);
        bounds.bottom = Math.min(bounds.bottom, r.top + lengths[2]);
        bounds.left = Math.max(bounds.left, r.left + lengths[3]);
    }
    if (match) {
        const expanded = tokens.length === 1 ? [tokens[0], tokens[0], tokens[0], tokens[0]] : tokens.length === 2 ? [tokens[0], tokens[1], tokens[0], tokens[1]] : tokens.length === 3 ? [tokens[0], tokens[1], tokens[2], tokens[1]] : tokens;
        const lengths = expanded.map((v, i) => { const n = Number.parseFloat(v); return v.endsWith("%") ? n * (i % 2 ? r.width : r.height) / 100 : n; });
        // CSS reduces overlapping inset percentages proportionally. We
        // conservatively reject those cases instead of calculating a larger
        // region than the actual visible shape.
        if (lengths.some(n => !Number.isFinite(n)) || lengths[0] + lengths[2] >= r.height || lengths[1] + lengths[3] >= r.width)
            return 8;
        bounds.top = Math.max(bounds.top, r.top + lengths[0]);
        bounds.right = Math.min(bounds.right, r.right - lengths[1]);
        bounds.bottom = Math.min(bounds.bottom, r.bottom - lengths[2]);
        bounds.left = Math.max(bounds.left, r.left + lengths[3]);
    }
    return bounds.right > bounds.left && bounds.bottom > bounds.top ? 0 : 8;
}
// Shared bounded, read-only, serializable structural paint proof for native catalogues.
export function createWorkspacePaintProof(expiresAt, explicitClip = applyWorkspaceExplicitClip) {
    // Reject clipped or invisible ancestor chains, including hidden paint
    // (opacity, clip-path, filters) rather than trusting the element's rect.
    // All catalogue readers use this instance for one synchronous DOM
    // observation, never across a click, animation wait or IPC poll.
    const styleCache = new WeakMap(), clipCache = new WeakMap();
    const styleFor = (node) => { let style = styleCache.get(node); if (!style) {
        style = getComputedStyle(node);
        styleCache.set(node, style);
    } return style; };
    const rawPaintBounds = (e, failed) => {
        const no = (code) => { failed?.(code); return null; };
        if (!e.isConnected)
            return no(1);
        let left = 0, top = 0, right = innerWidth, bottom = innerHeight, depth = 0, alpha = 1;
        for (let node = e; node; node = node.parentElement) {
            if (Date.now() >= expiresAt || ++depth > 96)
                return no(2);
            if (node.hasAttribute("hidden") || node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true" || node.getAttribute("data-state") === "closed")
                return no(3);
            const style = styleFor(node), opacity = Number(style.opacity);
            alpha *= opacity;
            if (style.visibility !== "visible" || style.display === "none" || style.contentVisibility === "hidden")
                return no(4);
            if (!Number.isFinite(opacity) || alpha < 0.05)
                return no(5);
            let clip = clipCache.get(node);
            if (!clip) {
                const bounds = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
                clip = { code: explicitClip(node, style, bounds, expiresAt), bounds };
                clipCache.set(node, clip);
            }
            if (clip.code)
                return no(clip.code);
            left = Math.max(left, clip.bounds.left);
            right = Math.min(right, clip.bounds.right);
            top = Math.max(top, clip.bounds.top);
            bottom = Math.min(bottom, clip.bounds.bottom);
            if (style.filter !== "none" || style.maskImage && style.maskImage !== "none")
                return no(7);
            // Overflow does not establish a clipping box on display:contents or a
            // non-replaced inline text wrapper. Their positive descendant range
            // still has to pass every real clipping ancestor and the viewport.
            const noClipBox = style.display === "contents" || style.display === "inline" && /^(?:SPAN|B|I|EM|STRONG|SMALL|LABEL)$/u.test(node.tagName);
            if (node instanceof HTMLElement && !noClipBox) {
                const rect = node.getBoundingClientRect(), x = rect.left + node.clientLeft, y = rect.top + node.clientTop;
                const containPaint = /(?:^|\s)(?:paint|strict|content)(?:\s|$)/u.test(style.contain) || style.contentVisibility === "auto";
                if (containPaint || ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX)) {
                    left = Math.max(left, x);
                    right = Math.min(right, x + node.clientWidth);
                }
                if (containPaint || ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowY)) {
                    top = Math.max(top, y);
                    bottom = Math.min(bottom, y + node.clientHeight);
                }
            }
            if (right - left <= 0 || bottom - top <= 0)
                return no(8);
        }
        return { left, right, top, bottom };
    };
    const boundCache = new WeakMap();
    const paintBounds = (e, failed) => { if (Date.now() >= expiresAt) {
        failed?.(2);
        return null;
    } let entry = boundCache.get(e); if (!entry) {
        let code = 0;
        const bounds = rawPaintBounds(e, v => { code = v; });
        entry = { bounds, code };
        boundCache.set(e, entry);
    } if (!entry.bounds) {
        failed?.(entry.code);
        return null;
    } return { ...entry.bounds }; };
    const shown = (e) => {
        const bound = paintBounds(e), rect = e.getBoundingClientRect();
        return !!bound && rect.width > 0 && rect.height > 0 &&
            Math.min(bound.right, rect.right) > Math.max(bound.left, rect.left) && Math.min(bound.bottom, rect.bottom) > Math.max(bound.top, rect.top);
    };
    // Numeric failure categories only: 0 shown, 1 disconnected, 2 budget,
    // 3 hidden/inert, 4 display/visibility, 5 opacity, 6 explicit clip,
    // 7 filter/mask, 8 empty clipping bounds, 9 zero/outside physical rect,
    // 10 unsupported legacy clip; 6 unsupported clip-path geometry.
    const audit = (e) => { let code = 0; const b = paintBounds(e, v => { code = v; }); if (!b)
        return code; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && Math.min(b.right, r.right) > Math.max(b.left, r.left) && Math.min(b.bottom, r.bottom) > Math.max(b.top, r.top) ? 0 : 9; };
    const clean = (v, max) => { const x = (v ?? "").trim(); return x && x.length <= max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x) ? x : ""; };
    const paintedLeaf = (node, max) => {
        if (!(node instanceof HTMLElement) || node.children.length || !shown(node) || node.childNodes.length > 16)
            return "";
        const text = clean(node.textContent, max), bounds = paintBounds(node), style = getComputedStyle(node);
        const transparent = (color) => color === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\)$/u.test(color);
        if (transparent(style.color) || transparent(style.webkitTextFillColor) || Number.parseFloat(style.fontSize) <= 0)
            return "";
        if (!text || !bounds || clean(node.innerText, max) !== text)
            return "";
        let glyphs = 0;
        for (const child of node.childNodes) {
            if (Date.now() >= expiresAt)
                return "";
            if (child.nodeType !== Node.TEXT_NODE) {
                if (child.nodeType !== Node.COMMENT_NODE)
                    return "";
                continue;
            }
            if (!child.textContent?.trim())
                continue;
            const range = document.createRange();
            range.selectNodeContents(child);
            const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
            if (!rects.length || rects.length > 64 || rects.some(rect => rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1))
                return "";
            glyphs += rects.length;
        }
        return glyphs ? text : "";
    };
    const activePopup = () => {
        const nodes = document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"]');
        return nodes.length > 80 || Array.from(nodes).some(n => n.matches("dialog[open]") || shown(n) ||
            n.matches('[aria-modal="true"],[data-state="open"],[role="dialog"],[role="alertdialog"]') && !n.closest('[hidden],[inert],[data-state="closed"]') &&
                n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0 && getComputedStyle(n).display !== "none" && getComputedStyle(n).visibility === "visible");
    };
    return { shown, clean, paintedLeaf, audit, activePopup };
}
