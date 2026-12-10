import { clipboard, Menu } from "electron";
import type { BrowserWindow, MenuItemConstructorOptions, WebContents } from "electron";

/** Native edit actions target the WebContents that opened the menu, including
 * embedded Assistant tabs, rather than the focused top-level shell. */
export function installContextMenu(owner: BrowserWindow, contents: WebContents, language: () => "en" | "tr"): void {
  contents.on("context-menu", (_event, params) => {
    if (owner.isDestroyed() || contents.isDestroyed()) return;
    const tr = language() === "tr";
    const { editFlags, isEditable } = params;
    const items: MenuItemConstructorOptions[] = [];
    const action = (en: string, turkish: string, enabled: boolean, run: () => void): MenuItemConstructorOptions => ({
      label: tr ? turkish : en, enabled,
      click: () => { if (!owner.isDestroyed() && !contents.isDestroyed()) run(); },
    });
    if (isEditable) {
      items.push(
        action("Undo", "Geri al", editFlags.canUndo, () => contents.undo()),
        action("Redo", "Yinele", editFlags.canRedo, () => contents.redo()),
        { type: "separator" },
        action("Cut", "Kes", editFlags.canCut, () => contents.cut()),
      );
    }
    if (isEditable || editFlags.canCopy) {
      items.push(action("Copy", "Kopyala", editFlags.canCopy, () => contents.copy()));
    }
    if (isEditable) {
      items.push(action("Paste", "Yapıştır", editFlags.canPaste, () => contents.paste()));
    }
    if (params.linkURL && !isEditable) {
      if (items.length) items.push({ type: "separator" });
      items.push(action("Copy link address", "Bağlantı adresini kopyala", true, () => clipboard.writeText(params.linkURL)));
    }
    if (isEditable || editFlags.canSelectAll) {
      if (items.length) items.push({ type: "separator" });
      items.push(action("Select all", "Tümünü seç", editFlags.canSelectAll, () => contents.selectAll()));
    }
    if (!items.length) return;
    // Cursor position is already in native window coordinates; WebContentsView
    // event coordinates can be relative to the embedded view.
    Menu.buildFromTemplate(items).popup({
      window: owner,
      ...(params.frame ? { frame: params.frame } : {}),
      sourceType: params.menuSourceType,
    });
  });
}
