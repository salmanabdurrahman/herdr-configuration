import { div } from "gpui-kit";
import { Checkbox, h_flex, v_flex } from "gpui-base";
import { iconButton, providerIcon, rule } from "./kit.js";
import { settingsRows } from "../lib/settings.js";

const PANEL_BOX_W = 40;
const WINDOW_INDENT = 21;
const DATA_NOTE = "Data comes from local provider files and usage APIs.";

function checkBox(id, { on, name, onToggle }, t) {
  return Checkbox.new(id).tab_stop(true).accessibility_label(name).checked(on)
    .flex().items_center().gap(8).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
    .focus((s) => s.bg(t.selected).border_color(t.accent)).border_1().border_color(t.popover)
    .on_change((_checked, cx) => { onToggle(); cx.notify(); })
    .child(div().size(13).flex_none().rounded(3).border(1).border_color(on ? t.accent : t.input).bg(on ? t.accent : t.popover)
      .flex().items_center().justify_center().text_size(9).text_color(t.accent_foreground).child(on ? "✓" : ""));
}

function withBox(id, box, t) {
  const { label, extra } = box;
  return checkBox(id, box, t).py(3).min_w(0)
    .children(label)
    .when(extra != null, (e) => e.child(div().min_w(0).text_color(t.dim).truncate().child(extra)));
}

function panelBox(id, box, t) {
  return checkBox(id, box, t).w(PANEL_BOX_W).flex_none().justify_end().py(3);
}

function check(box, t) {
  const { id, indent = 0, panel = null } = box;
  if (panel == null) return withBox(id, box, t).pl(indent);
  return h_flex().id(id).items_stretch().pl(indent).rounded(4)
    .hover((s) => s.bg(t.hover))
    .child(withBox(`${id}-bar`, box, t).flex_1())
    .child(panelBox(`${id}-panel`, panel, t));
}

const text = (content, color) => div().text_color(color).child(content);

function providerChecks(row, act, t) {
  const p = row.provider;
  const color = row.dim ? t.dim : t.foreground;
  const panel = { name: `${p.name} in panel`, on: row.inPanel, onToggle: () => act.togglePanel(p.id) };
  const onToggle = row.kind === "spend" ? () => act.toggleSpendBar(p.id) : () => act.toggleProvider(p.id);
  const head = check({ id: `p-${p.id}`, name: `${p.name} in status bar`, on: row.on, label: [providerIcon(p.id, p.icon, color), text(p.name, color)], onToggle, extra: row.reason, panel }, t);
  const windows = row.windows.map((w) => check({
    id: `w-${p.id}-${w.id}`, name: `${p.name}: ${w.long}`, on: w.on, label: [text(w.long, row.on ? t.muted : t.dim)], onToggle: () => act.toggleWindow(p.id, w.id, w.offBarByDefault), indent: WINDOW_INDENT,
  }, t));
  return [head, ...windows];
}

function header(close, t) {
  return h_flex().gap(6).items_center().h(24)
    .child(iconButton({ id: "ul-back", icon: "back", label: "Close usage settings", enabled: true, onClick: close }, t))
    .child(div().font_semibold().child("Settings"));
}

export function settingsPanel(states, panel, close) {
  const { t, act, prefs, focus } = panel;
  return v_flex().id("ul-settings").w_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(12)
    .track_focus(focus)
    .on_key_down((event, cx) => {
      if (event.key !== "tab" || event.modifiers?.control || event.modifiers?.alt || event.modifiers?.platform) return;
      cx.stop_propagation();
      if (event.modifiers?.shift) globalThis.window.focus_prev();
      else globalThis.window.focus_next();
    })
    .child(header(close, t).flex_none().px(12).h(40).border_b(1).border_color(t.border))
    .child(v_flex().id("ul-settings-body").min_h(0).p(12).gap(10).overflow_y_scrollbar()
      .child(h_flex().flex_none().items_center().text_size(11).text_color(t.dim)
        .child(div().child("Bar")).child(div().flex_1()).child(div().child("Panel")))
      .child(v_flex().flex_none().gap(1).children(settingsRows(prefs, states, panel.providers).flatMap((row) => providerChecks(row, act, t))))
      .child(rule(t))
      .child(check({ id: "opt-reset-time", name: "Always show time to reset", on: prefs.showResetTime, label: [text("Always show time to reset", t.foreground)], onToggle: act.toggleResetTime }, t).flex_none())
      .child(check({ id: "opt-bars", name: "Show bars", on: prefs.showBars, label: [text("Show bars", t.foreground)], onToggle: act.toggleBars }, t).flex_none())
      .child(check({ id: "opt-remaining", name: "Show remaining quota", on: prefs.showRemaining, label: [text("Show remaining quota", t.foreground)], onToggle: act.toggleShowRemaining }, t).flex_none())
      .child(rule(t))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(DATA_NOTE)));
}
