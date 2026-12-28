// Right-click menus for tabs and projects.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, theme, run, openOverlay, closeOverlay } from "herdr";
import { t } from "../lib/i18n.js";
import { reveal } from "../lib/os.js";
import { icon } from "../lib/ui.js";
import { closeEditorTab } from "../lib/editor.js";

// Match the shipped menu: one focused list, with an active row and shared activation.
export function focusMenu(menu, cx) {
  menu.at = 0;
  menu.handle = cx.focus_handle();
  menu.handle.focus();
}

export function menuKeys(root, menu, list, choose) {
  return root.role("menu").track_focus(menu.handle).on_key_down((event, cx) => {
    if (event.key === "escape") closeOverlay(props().overlay);
    else if (!list.length) return;
    else if (event.key === "down") menu.at = (menu.at + 1) % list.length;
    else if (event.key === "up") menu.at = (menu.at + list.length - 1) % list.length;
    else if (event.key === "enter") choose(list[menu.at], cx);
    else return;
    cx.stop_propagation();
    cx.notify();
  });
}

export function menuRow(row, active, label, th) {
  return row.role("menu_item").accessibility_label(label)
    .when(active, (el) => el.bg(th.selected).aria_active_descendant())
    .hover((s) => s.bg(th.hover));
}

export class Menu {
  init(p, cx) {
    this.p = p;
    focusMenu(this, cx);
  }

  items() {
    const { kind, target: x } = this.p;
    if (kind === "tab") return [
      ["square-pen", t("rename"), () => run("tab.rename", { id: x.id })],
      ["plus", t("newTab"), () => run("tab.new", { space: x.space })],
      ["x", t("close"), () => closeEditorTab(x.id)],
    ];
    if (kind !== "project") return [];
    return [
      ["square-pen", t("rename"), () => openOverlay({ mod: "2code", kind: "dialog", width: 420, height: 220, props: { part: "rename", path: x.path, machine: x.machine, name: x.name } })],
      ...(!x.machine ? [["folder", t("reveal"), () => reveal(x.path)]] : []),
      ["x", t("removeProject"), () => openOverlay({ mod: "2code", kind: "dialog", width: 440, height: 220, props: { part: "removeProject", path: x.path, machine: x.machine, name: x.name } })],
    ];
  }

  // A popup's tasks end when it closes, so an action runs to the end first and
  // the popup draws nothing meanwhile.
  pick(action, cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async () => {
      try { await action(); } finally { closeOverlay(props().overlay); }
    });
  }

  render() {
    const th = theme();
    if (this.busy) return div();
    const list = this.items();
    const root = v_flex().id("menu").size_full().p(4).gap(1).bg(th.popover).text_color(th.foreground).text_size(13);
    return menuKeys(root, this, list, (item, cx) => this.pick(item[2], cx))
      .children(list.map(([glyph, label, action], i) => menuRow(h_flex().id(`menu-${i}`).h(30).flex_none().px(8).gap(8)
        .items_center().rounded(5).cursor_pointer(), i === this.at, label, th)
        .on_click((_e, cx) => this.pick(action, cx))
        .child(icon(glyph, 14).text_color(th.muted))
        .child(div().flex_1().truncate().child(label))));
  }
}
