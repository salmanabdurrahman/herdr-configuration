import { View, div } from "gpui-kit";
import { Button, h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, nextCommand, settings, theme } from "herdr";
import { dashboard } from "./view.js";

const COLLECTOR = "mods/harness-insights/collect.mjs";

export default class Insights extends View {
  init(_props, cx) {
    this.harness = "all";
    this.period = "30";
    this.focus = cx.focus_handle();
    if (checking()) return;
    cx.spawn(async (later) => {
      for (;;) if (await nextCommand() === "focus") this.focus.focus();
    });
    this.refresh(cx);
  }

  refresh(cx) {
    if (this.loading || checking()) return;
    this.loading = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (later) => {
      try {
        const result = await exec("node", [`${appHome()}/${COLLECTOR}`], { cwd: appHome(), timeout: 30000 });
        if (result.code !== 0) throw Error("Collector failed");
        const data = JSON.parse(result.stdout);
        if (!data.sources?.pi || !data.sources?.agy || !Number.isFinite(data.at)) throw Error("Invalid summary");
        this.data = data;
      } catch {
        this.error = "Could not read local usage. Check that Node.js 24 is on Herdr’s PATH, then retry.";
      } finally {
        this.loading = false;
        later.notify();
      }
    });
  }

  render() {
    const t = theme();
    const control = (id, text, click, active = false, disabled = false) => Button.new(id)
      .disabled(disabled).tab_stop(!disabled).selected(active).h(28).px(9).rounded(5).flex().items_center()
      .bg(active ? t.selected : t.raised).text_color(disabled ? t.dim : t.foreground)
      .focus((s) => s.bg(t.selected).border_color(t.accent)).border_1().border_color(t.border)
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(click)).child(text);
    const choices = (field, items) => h_flex().gap(4).flex_wrap().children(items.map(([id, title]) =>
      control(`${field}-${id}`, title, (_e, cx) => { this[field] = id; cx.notify(); }, this[field] === id)));
    return v_flex().id("insights").size_full().min_h(0).min_w(0).bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.focus).on_key_down((e, cx) => {
        if (e.key !== "tab" || e.modifiers?.control || e.modifiers?.alt || e.modifiers?.platform) return;
        cx.stop_propagation();
        if (e.modifiers?.shift) globalThis.window.focus_prev();
        else globalThis.window.focus_next();
      })
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); })
      .child(h_flex().flex_none().flex_wrap().min_w(0).px(12).py(8).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
        .child(div().flex_none().whitespace_nowrap().pr(4).font_semibold().child("Insights"))
        .child(choices("harness", [["all", "All harnesses"], ["pi", "Pi"], ["agy", "AGY"]]))
        .child(choices("period", [["7", "7 days"], ["30", "30 days"], ["all", "All time"]]))
        .child(control("refresh", this.loading ? "Reading…" : "Refresh", (_e, cx) => this.refresh(cx), false, Boolean(this.loading))))
      .child(v_flex().id("insights-body").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(12)
        .when(Boolean(this.error), (el) => el.child(div().text_color(t.muted).child(this.error)))
        .when(this.loading && !this.data, (el) => el.child(div().text_color(t.dim).child("Reading local sessions…")))
        .when(Boolean(this.data), (el) => el.child(dashboard(this.data, this.harness, this.period, (this.width ?? 500) / settings().zoom, t))));
  }
}
