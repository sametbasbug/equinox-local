// Explicit rectangular clipping proof. A clip-path inset(0px) is a
// border-box clip, not "hidden"; intersect it like any real clip instead
// of excluding the whole document. Never accept arbitrary shapes, URLs,
// non-axis-aligned transforms or ambiguous geometry; a rounded inset
// contributes only a conservative central inscribed rectangle.
export function applyWorkspaceExplicitClip(node, style, bounds, expiresAt) {
    const legacy = style.clip.trim(), direct = style.clipPath.trim(), canonical = style.getPropertyValue("clip-path").trim(), alias = style.getPropertyValue("-webkit-clip-path").trim();
    // A genuinely unavailable computed style (e.g. detached CSSOM) gives
    // empty strings, not "none". Only the exact canonical property plus
    // alias may establish no clip if the convenience property is empty.
    const path = direct || (canonical && canonical === alias ? canonical : "");
    const legacyActive = ["absolute", "fixed"].includes(style.position) && legacy !== "auto" && !/^rect\(auto,\s*auto,\s*auto,\s*auto\)$/iu.test(legacy);
    const legacyMatch = legacyActive ? /^rect\(([^()]*)\)$/u.exec(legacy) : null;
    const legacyTokens = legacyMatch ? legacyMatch[1].split(/,\s*/u).map(v => v.trim()) : [];
    const numeric = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:px|%)$/u;
    if (legacyActive && (legacyTokens.length !== 4 || legacyTokens.some(v => v !== "auto" && v !== "0" && (!numeric.test(v) || v.endsWith("%")))))
        return 10;
    if (path === "none" && !legacyActive)
        return 0;
    const shape = path.startsWith("inset(") ? 1 : path.startsWith("rect(") ? 2 : path.startsWith("xywh(") ? 3 : path.startsWith("polygon(") ? 4 : path.startsWith("circle(") ? 5 : path.startsWith("ellipse(") ? 6 : path.startsWith("path(") ? 7 : path.startsWith("url(") ? 8 : 9;
    // Static decomposition: 600 + shape*10 + failure (700 base if rounded). Shape 1 inset,
    // 2 rect, 3 xywh, 4 polygon, 5 circle, 6 ellipse, 7 path, 8 URL,
    // 9 other. Failure 1 grammar, 2 tokens, 3 box type, 4 perspective,
    // 5 rotate, 6 scale, 7 zoom, 8 transform, 9 physical rect.
    const rounded = /\bround\b/u.test(path);
    const keywords = ["border-box", "padding-box", "content-box", "margin-box", "fill-box", "stroke-box", "view-box"];
    const box = keywords.includes(path) ? path : null, shapePath = path.startsWith("shape(");
    // Shape-nine detail codes: 9000 + kind*10 + failure, kind 1 empty
    // CSSOM, 2–8 exact box keyword (in the order above), 9 shape(),
    // 10 other. No raw CSS value, generated path, URL or text.
    const kind9 = !path ? 1 : box ? keywords.indexOf(box) + 2 : shapePath ? 9 : 10;
    const fail = (reason) => path === "none" ? 10 : shape === 9 ? 9000 + kind9 * 10 + reason : (rounded ? 700 : 600) + shape * 10 + reason;
    const match = path === "none" || box ? null : /^(inset|rect|xywh|polygon|shape)\(([^()]*)\)(?: border-box)?$/u.exec(path);
    if (path !== "none" && !box && !match)
        return fail(1);
    if (!(node instanceof HTMLElement) || style.display === "contents" || style.display === "inline")
        return fail(3);
    const raw = match?.[2]?.trim() ?? "", parts = raw.split(/\s+round\s+/u);
    if (parts.length > 2 || ["polygon", "shape"].includes(match?.[1] ?? "") && parts.length !== 1)
        return fail(2);
    const tokens = parts[0].trim().split(/\s+/u);
    const valid = (v) => numeric.test(v) || v === "0";
    // Axis-aligned translation preserves border coordinates; exact
    // scale/rotation/zoom/3D uncertainty is still refused with reason.
    let depth = 0;
    for (let p = node; p; p = p.parentElement) {
        if (Date.now() >= expiresAt || ++depth > 96)
            return 2;
        const s = getComputedStyle(p);
        if (s.perspective !== "none")
            return fail(4);
        if (!["none", "0deg"].includes(s.rotate))
            return fail(5);
        if (!["none", "1", "1 1", "1 1 1"].includes(s.scale))
            return fail(6);
        if (s.zoom && s.zoom !== "1" && s.zoom !== "normal")
            return fail(7);
        if (s.transform !== "none") {
            try {
                const m = new DOMMatrixReadOnly(s.transform);
                if (m.m11 !== 1 || m.m22 !== 1 || m.m33 !== 1 || m.m44 !== 1 || [m.m12, m.m13, m.m14, m.m21, m.m23, m.m24, m.m31, m.m32, m.m34, m.m43].some(v => v !== 0))
                    return fail(8);
            }
            catch {
                return fail(8);
            }
        }
    }
    const rects = node.getClientRects(), r = node.getBoundingClientRect();
    if (rects.length !== 1 || r.width <= 0 || r.height <= 0)
        return fail(9);
    const length = (v, axis) => v.endsWith("%") ? Number.parseFloat(v) * axis / 100 : Number.parseFloat(v);
    if (legacyActive) {
        const lengths = legacyTokens.map((v, i) => v === "auto" ? [0, r.width, r.height, 0][i] : Number.parseFloat(v));
        if (lengths.some(n => !Number.isFinite(n)))
            return 10;
        bounds.top = Math.max(bounds.top, r.top + lengths[0]);
        bounds.right = Math.min(bounds.right, r.left + lengths[1]);
        bounds.bottom = Math.min(bounds.bottom, r.top + lengths[2]);
        bounds.left = Math.max(bounds.left, r.left + lengths[3]);
    }
    if (box) {
        // Geometry-box clips include rounded corners. For HTML layout boxes
        // compute the exact reference rectangle and conservative center;
        // SVG-specific geometry and ambiguous CSS units remain unsupported.
        const px = (v) => /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)px$/u.test(v) ? Number.parseFloat(v) : v === "0" ? 0 : NaN;
        const edges = [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].map(px);
        const pads = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(px);
        const margins = [style.marginTop, style.marginRight, style.marginBottom, style.marginLeft].map(px);
        if ([...edges, ...pads].some(v => !Number.isFinite(v) || v < 0) || box === "margin-box" && margins.some(v => !Number.isFinite(v)))
            return fail(2);
        let left = 0, top = 0, right = r.width, bottom = r.height;
        if (["padding-box", "content-box", "fill-box"].includes(box)) {
            top += edges[0];
            right -= edges[1];
            bottom -= edges[2];
            left += edges[3];
            if (box !== "padding-box") {
                top += pads[0];
                right -= pads[1];
                bottom -= pads[2];
                left += pads[3];
            }
        }
        else if (box === "margin-box") {
            top -= margins[0];
            right += margins[1];
            bottom += margins[2];
            left -= margins[3];
        }
        // CSS layout boxes map fill-box to content-box and stroke/view-box
        // to border-box. For margin-box retain at most the border region.
        const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map(v => v.trim().split(/\s+/u));
        if (radii.some(v => v.length < 1 || v.length > 2 || v.some(x => !valid(x) || Number.parseFloat(x) < 0)))
            return fail(2);
        let rx = Math.max(...radii.map(v => length(v[0], Math.max(r.width, right - left)))), ry = Math.max(...radii.map(v => length(v[1] ?? v[0], Math.max(r.height, bottom - top))));
        if (box === "margin-box") {
            rx += Math.max(0, margins[1], margins[3]);
            ry += Math.max(0, margins[0], margins[2]);
            left = Math.max(left, 0);
            top = Math.max(top, 0);
            right = Math.min(right, r.width);
            bottom = Math.min(bottom, r.height);
        }
        if (!Number.isFinite(rx) || !Number.isFinite(ry))
            return fail(2);
        left += rx;
        right -= rx;
        top += ry;
        bottom -= ry;
        if (right <= left || bottom <= top)
            return 8;
        bounds.top = Math.max(bounds.top, r.top + top);
        bounds.right = Math.min(bounds.right, r.left + right);
        bounds.bottom = Math.min(bounds.bottom, r.top + bottom);
        bounds.left = Math.max(bounds.left, r.left + left);
    }
    if (match) {
        let left = 0, top = 0, right = r.width, bottom = r.height;
        if (match[1] === "polygon" || match[1] === "shape") {
            const segments = parts[0].split(",").map(v => v.trim());
            const pts = [];
            if (match[1] === "polygon") {
                if (["nonzero", "evenodd"].includes(segments[0] ?? ""))
                    segments.shift();
                const pairs = segments.map(v => v.split(/\s+/u));
                if (pairs.length !== 4 || pairs.some(v => v.length !== 2 || v.some(x => !valid(x))))
                    return fail(2);
                pts.push(...pairs.map(v => [length(v[0], r.width), length(v[1], r.height)]));
            }
            else {
                // Exact absolute straight-edge shape() equivalent of a polygon.
                // No arcs, curves, relative commands, calc() or unknown path data.
                const start = /^(?:(?:nonzero|evenodd) )?from (\S+) (\S+)$/u.exec(segments.shift() ?? "");
                if (!start || !valid(start[1]) || !valid(start[2]) || segments.pop() !== "close" || segments.length < 3 || segments.length > 4)
                    return fail(2);
                pts.push([length(start[1], r.width), length(start[2], r.height)]);
                for (const segment of segments) {
                    const line = /^line to (\S+) (\S+)$/u.exec(segment), h = /^hline to (\S+)$/u.exec(segment), v = /^vline to (\S+)$/u.exec(segment), previous = pts.at(-1);
                    if (line && valid(line[1]) && valid(line[2]))
                        pts.push([length(line[1], r.width), length(line[2], r.height)]);
                    else if (h && valid(h[1]))
                        pts.push([length(h[1], r.width), previous[1]]);
                    else if (v && valid(v[1]))
                        pts.push([previous[0], length(v[1], r.height)]);
                    else
                        return fail(2);
                }
                if (pts.length === 5 && pts[0][0] === pts[4][0] && pts[0][1] === pts[4][1])
                    pts.pop();
            }
            if (pts.length !== 4)
                return fail(2);
            const xs = [...new Set(pts.map(p => p[0]))], ys = [...new Set(pts.map(p => p[1]))];
            if (xs.length !== 2 || ys.length !== 2 || pts.some(p => p.some(x => !Number.isFinite(x))) || new Set(pts.map(p => p.join(","))).size !== 4 ||
                pts.some((p, i) => { const q = pts[(i + 1) % 4]; return (p[0] === q[0]) === (p[1] === q[1]); }))
                return fail(2);
            left = Math.min(...xs);
            right = Math.max(...xs);
            top = Math.min(...ys);
            bottom = Math.max(...ys);
        }
        else if (match[1] === "inset") {
            if (tokens.length < 1 || tokens.length > 4 || tokens.some(v => !valid(v)))
                return fail(2);
            const e = tokens.length === 1 ? [tokens[0], tokens[0], tokens[0], tokens[0]] : tokens.length === 2 ? [tokens[0], tokens[1], tokens[0], tokens[1]] : tokens.length === 3 ? [tokens[0], tokens[1], tokens[2], tokens[1]] : tokens;
            top = length(e[0], r.height);
            right = r.width - length(e[1], r.width);
            bottom = r.height - length(e[2], r.height);
            left = length(e[3], r.width);
        }
        else if (match[1] === "rect") {
            if (tokens.length !== 4 || tokens.some(v => !valid(v) && v !== "auto"))
                return fail(2);
            const e = tokens.map((v, i) => v === "auto" ? [0, r.width, r.height, 0][i] : length(v, i % 2 ? r.width : r.height));
            [top, right, bottom, left] = e;
        }
        else {
            if (tokens.length !== 4 || tokens.some(v => !valid(v)))
                return fail(2);
            left = length(tokens[0], r.width);
            top = length(tokens[1], r.height);
            right = left + length(tokens[2], r.width);
            bottom = top + length(tokens[3], r.height);
        }
        if ([left, right, top, bottom].some(v => !Number.isFinite(v)) || right <= left || bottom <= top)
            return 8;
        if (parts.length === 2) {
            // Conservative central inscribed rectangle: use unscaled maximum
            // horizontal/vertical radius, so even CSS proportional reduction
            // cannot enlarge the admitted area into an actually rounded corner.
            const corners = parts[1].split("/").map(v => v.trim().split(/\s+/u));
            if (corners.length > 2 || corners.some(v => v.length < 1 || v.length > 4 || v.some(x => !valid(x) || Number.parseFloat(x) < 0)))
                return fail(2);
            const rx = Math.max(...corners[0].map(v => length(v, Math.max(r.width, right - left)))), ry = Math.max(...(corners[1] ?? corners[0]).map(v => length(v, Math.max(r.height, bottom - top))));
            if (!Number.isFinite(rx) || !Number.isFinite(ry))
                return fail(2);
            left += rx;
            right -= rx;
            top += ry;
            bottom -= ry;
            if (right <= left || bottom <= top)
                return 8;
        }
        bounds.top = Math.max(bounds.top, r.top + top);
        bounds.right = Math.min(bounds.right, r.left + right);
        bounds.bottom = Math.min(bounds.bottom, r.top + bottom);
        bounds.left = Math.max(bounds.left, r.left + left);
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
        // Positive rectangle intersection with the viewport is already a
        // necessary condition of the full proof. Cull offscreen rows before
        // expensive ancestor/CSS traversal; visibility is never broadened.
        const rect = e.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight)
            return false;
        const bound = paintBounds(e);
        return !!bound && Math.min(bound.right, rect.right) > Math.max(bound.left, rect.left) && Math.min(bound.bottom, rect.bottom) > Math.max(bound.top, rect.top);
    };
    // Numeric failure categories only: 0 shown, 1 disconnected, 2 budget,
    // 3 hidden/inert, 4 display/visibility, 5 opacity, 6 explicit clip,
    // 7 filter/mask, 8 empty clipping bounds, 9 zero/outside physical rect,
    // 10 unsupported legacy clip; 6xx/7xx exact clip-path shape/failure;
    // 9xxx exact shape-nine subtype/failure, never CSS text.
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
