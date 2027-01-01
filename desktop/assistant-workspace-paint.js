// Shared bounded, read-only, serializable structural paint proof for native catalogues.
export function createWorkspacePaintProof(expiresAt) {
    // Reject clipped or invisible ancestor chains, including hidden paint
    // (opacity, clip-path, filters) rather than trusting the element's rect.
    const paintBounds = (e) => {
        if (!e.isConnected)
            return null;
        let left = 0, top = 0, right = innerWidth, bottom = innerHeight, depth = 0, alpha = 1;
        for (let node = e; node; node = node.parentElement) {
            if (Date.now() >= expiresAt || ++depth > 96 || node.hasAttribute("hidden") || node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true")
                return null;
            const style = getComputedStyle(node), opacity = Number(style.opacity);
            alpha *= opacity;
            if (style.visibility !== "visible" || style.display === "none" || !Number.isFinite(opacity) || alpha < 0.05 || style.contentVisibility === "hidden" ||
                style.clipPath !== "none" || style.clip !== "auto" || style.filter !== "none" || style.maskImage && style.maskImage !== "none")
                return null;
            if (node instanceof HTMLElement) {
                const rect = node.getBoundingClientRect(), x = rect.left + node.clientLeft, y = rect.top + node.clientTop;
                const containPaint = /(?:^|\s)(?:paint|strict|content)(?:\s|$)/u.test(style.contain);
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
                return null;
        }
        return { left, right, top, bottom };
    };
    const shown = (e) => {
        const bound = paintBounds(e), rect = e.getBoundingClientRect();
        return !!bound && rect.width > 0 && rect.height > 0 &&
            Math.min(bound.right, rect.right) > Math.max(bound.left, rect.left) && Math.min(bound.bottom, rect.bottom) > Math.max(bound.top, rect.top);
    };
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
    return { shown, clean, paintedLeaf };
}
