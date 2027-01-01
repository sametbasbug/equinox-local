// Shared bounded, read-only, serializable structural paint proof for native catalogues.
export function createWorkspacePaintProof(expiresAt) {
    // Reject clipped or invisible ancestor chains, including hidden paint
    // (opacity, clip-path, filters) rather than trusting the element's rect.
    const paintBounds = (e, failed) => {
        const no = (code) => { failed?.(code); return null; };
        if (!e.isConnected)
            return no(1);
        let left = 0, top = 0, right = innerWidth, bottom = innerHeight, depth = 0, alpha = 1;
        for (let node = e; node; node = node.parentElement) {
            if (Date.now() >= expiresAt || ++depth > 96)
                return no(2);
            if (node.hasAttribute("hidden") || node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true" || node.getAttribute("data-state") === "closed")
                return no(3);
            const style = getComputedStyle(node), opacity = Number(style.opacity);
            alpha *= opacity;
            if (style.visibility !== "visible" || style.display === "none" || style.contentVisibility === "hidden")
                return no(4);
            if (!Number.isFinite(opacity) || alpha < 0.05)
                return no(5);
            if (style.clipPath !== "none" || style.clip !== "auto")
                return no(6);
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
    const shown = (e) => {
        const bound = paintBounds(e), rect = e.getBoundingClientRect();
        return !!bound && rect.width > 0 && rect.height > 0 &&
            Math.min(bound.right, rect.right) > Math.max(bound.left, rect.left) && Math.min(bound.bottom, rect.bottom) > Math.max(bound.top, rect.top);
    };
    // Numeric failure categories only: 0 shown, 1 disconnected, 2 budget,
    // 3 hidden/inert, 4 display/visibility, 5 opacity, 6 explicit clip,
    // 7 filter/mask, 8 empty clipping bounds, 9 zero/outside physical rect.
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
