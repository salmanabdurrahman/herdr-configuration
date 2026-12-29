// 2code's tab strip: terminals and open files side by side, line style, then
// a New Terminal button.
import { div, image, svg } from "gpui-kit";
import { Button, h_flex, ScrollHandle } from "gpui-base";
import { panes, focused, run, theme, settings, openOverlay, shared, exec, appHome } from "herdr";
import { fileIcon } from "../lib/fileIcons.js";
import { editorOf, isDirty, baseName, pruneEditors, closeEditorTab } from "../lib/editor.js";
import { t } from "../lib/i18n.js";
import { readProjectConfig } from "../lib/config.js";
import { repoOf, here } from "../lib/git.js";
import { openTerminal } from "../lib/terminal.js";
import { icon, dot, tabPane, terminalTabName, terminalTabIcon } from "../lib/ui.js";
import { openDiffDialog } from "./diff.js";

export class Tabs {
  static COMMANDS = ["newTerminal", "diff", "find", "closeTab", "closePane", "tabMenu"];

  command(name, cx) {
    if (name === "closeTab" || name === "closePane") {
      this.closeFromKey(name === "closePane", cx);
      return;
    }
    if (name === "tabMenu") {
      const { tab, space } = focused() ?? {};
      if (tab && space) this.tabMenu(tab, space);
    }
    if (name === "newTerminal") this.newTerminal(cx);
    if (name === "diff") openDiffDialog();
    if (name === "find") {
      const { space, cwd, on } = here();
      if (cwd) openOverlay({ mod: "2code", kind: "dialog", width: 640, height: 0.6, props: { part: "finder", space: space?.id, cwd, on } });
    }
  }

  init(_props, cx) {
    this.scroll = ScrollHandle.new();
    cx.timer.every(5000, () => pruneEditors());
  }

  closeFromKey(paneOnly, cx) {
    const target = focused();
    if (!target?.tab || (paneOnly && !target.pane)) return;
    cx.spawn(async () => {
      try {
        // Native close keys stop at modal overlays; mod commands do not.
        const result = await exec("herdr-app", ["status"], { cwd: appHome(), timeout: 5000 });
        if (result.code !== 0) return;
        const { layout, tab, focused_pane, overlays } = JSON.parse(result.stdout);
        if (layout !== "2code" || tab !== target.tab || focused_pane !== target.pane || !Array.isArray(overlays) || overlays.length) return;
        const current = focused();
        if (current?.tab === target.tab && current.pane === target.pane) {
          closeEditorTab(target.tab, paneOnly ? target.pane : null);
        }
      } catch {
        // Without a confirmed window target, don't close anything.
      }
    });
  }

  newTerminal(cx) {
    const { space, cwd, on } = here();
    // A composition terminal can be on a different machine from the target space.
    if (on !== (space?.machine ?? null)) {
      cx.spawn(async (cx) => { await openTerminal(cx, { space: space?.id }); });
      return;
    }
    cx.spawn(async (cx) => {
      const repo = await repoOf(cwd, on);
      const config = await readProjectConfig(repo?.main, on);
      await openTerminal(cx, { space: space?.id, folder: cwd ?? undefined, commands: config.init_script });
    });
  }

  tabMenu(id, space) {
    openOverlay({ mod: "2code", kind: "popup", width: 200, props: { part: "menu", kind: "tab", target: { id, space } } });
  }

  tab(c, th, all) {
    const file = editorOf(c.id);
    const pane = tabPane(c, all) ?? all.find((p) => p.tab === c.id);
    const name = file ? baseName(file.path) : terminalTabName(c, pane);
    const glyph = file ? image(fileIcon(file.path, false, false, Boolean(settings().dark))).size(14).flex_none()
      : terminalTabIcon(pane, th.muted);
    const unsaved = Boolean(file && isDirty(c.id));
    return h_flex().id(`tab-${c.id}`).h(28).px(10).gap(7).items_center().flex_none().max_w(220).rounded(7).cursor_pointer()
      .border_1().border_color(c.active ? th.border : th.chrome)
      .bg(c.active ? th.raised : th.chrome)
      .text_color(c.active ? th.foreground : th.muted).hover((s) => s.text_color(th.foreground))
      .on_click(() => run("tab.select", { id: c.id }))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.tabMenu(c.id, here().space?.id); })
      .child(glyph)
      .child(div().min_w(0).truncate().child(name))
      .when(Boolean(c.zoomed), (el) => el.child(div().id(`tab-zoom-${c.id}`).flex_none().tooltip(t("paneZoomed")).accessibility_label(t("paneZoomed"))
        .child(svg("mods/pane/unzoom.svg").size(12).flex_none().text_color(th.accent))))
      .when(Boolean(dot(c.status, th)), (el) => el.child(dot(c.status, th)))
      .when(unsaved, (el) => el.child(div().size(7).rounded(4).bg(th.foreground).flex_none()))
      .child(Button.new(`tab-close-${c.id}`).tab_stop(c.active).accessibility_label(t("close")).focus((s) => s.bg(th.selected)).size(16).flex().items_center().justify_center().rounded(4).text_color(th.dim)
        .hover((s) => s.bg(th.hover).text_color(th.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); closeEditorTab(c.id); })
        .child(icon("x", 11)));
  }

  render(cx) {
    const th = theme();
    shared("2code.locale");
    const tabs = here().space?.tabs ?? [];
    const all = panes();
    // Keep the shown tab in view when it changes (a new file or terminal).
    const active = tabs.findIndex((c) => c.active), activeId = tabs[active]?.id;
    if (activeId !== this.activeId) { this.activeId = activeId; if (active >= 0) this.scroll.scroll_to_item(active); }
    return h_flex().size_full().px(6).gap(3).items_center().bg(th.chrome).border_b(1).border_color(th.border).text_size(13)
      // overflow_x_scrollbar() wraps the strip, so it takes the free width (flex_1) to scroll in.
      .child(h_flex().id("tab-strip").flex_1().h_full().min_w(0).gap(3).items_center().overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(tabs.map((c) => this.tab(c, th, all))))
      .child(h_flex().h_full().flex_none().items_center()
        .child(Button.new("tab-new").tab_stop(true).focus((s) => s.bg(th.selected)).flex().h_full().px(10).gap(6).items_center().cursor_pointer().text_color(th.dim)
          .hover((s) => s.text_color(th.foreground))
          .on_click((_e, cx) => this.newTerminal(cx))
          .child(icon("plus", 13)).child(t("newTerminal"))));
  }
}
