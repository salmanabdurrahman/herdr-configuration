import { div, svg } from "gpui-kit";
import { Button, h_flex, v_flex, Popover } from "gpui-base";
import { run } from "herdr";
import { DIMMED, ICON_SIZE, activeAccountDot, divider, levelColor, limitNumberColor, modIcon, providerIcon, usageBar } from "./kit.js";
import { DENSITY } from "../lib/view.js";

const BAR_W = 30;

const ACCOUNT_TAG_GAP = 4;

const label = (text, t, muted = false) => div().text_size(10.5).text_color(muted ? t.muted : t.dim).child(text);

const accountTag = (tag, t) => div().flex_none().whitespace_nowrap().text_size(10.5).text_color(t.foreground).font_semibold().child(tag);

function groupIcon(g, t) {
  const icon = providerIcon(g.providerId, g.icon, t.foreground);
  if (g.tag == null) return icon;
  return h_flex().gap(ACCOUNT_TAG_GAP).items_center().flex_none().child(icon).child(accountTag(g.tag, t));
}

function segment(s, density, t, muted = false) {
  return h_flex().gap(5).items_center().flex_none()
    .when(Boolean(s.hint), (e) => e.tooltip(s.hint))
    .when(density < DENSITY.NO_LABELS, (e) => e.child(label(s.short, t, muted)))
    .when(density === DENSITY.FULL, (e) => e.child(usageBar(BAR_W, s.fill, s.tick, levelColor(s.level, t), t)))
    .child(div().whitespace_nowrap().text_color(limitNumberColor(s.level, s.text, t)).child(density === DENSITY.BRIEF ? s.brief : s.text));
}

function spendSegment(today, t, muted = false) {
  return h_flex().gap(5).items_center().flex_none()
    .child(label("today", t, muted))
    .child(div().whitespace_nowrap().text_color(t.foreground).child(today));
}

function providerGroup(g, density, t) {
  const muted = Boolean(g.dim);
  return h_flex().id(`ul-${g.providerId}`).gap(density === DENSITY.FULL ? 10 : 8).items_center().flex_none()
    .opacity(g.dim ? DIMMED : 1)
    .when(g.active === true, (e) => e.child(activeAccountDot(t)))
    .child(groupIcon(g, t))
    .when(g.mark != null, (e) => e.child(div().text_color(muted ? t.muted : t.dim).child(g.mark)))
    .children(g.segments.map((s) => segment(s, density, t, muted)))
    .when(g.spend != null, (e) => e.child(spendSegment(g.spend, t, muted)));
}

function limitsTrigger({ model, density }, t) {
  const content = h_flex().id("ul-content").gap(14).items_center().flex_none();
  if (model.empty) content.child(div().id("ul-empty").child(svg(modIcon("gauge")).size(14)));
  model.groups.forEach((g, i) => {
    if (i > 0) content.child(divider(t));
    content.child(providerGroup(g, density, t));
  });
  return content;
}

export function statusBar(bar, t) {
  return h_flex().id("root").size_full().px(12).items_center().justify_end().overflow_hidden()
    .bg(t.chrome).when(bar.border !== false, (e) => e.border_t(1).border_color(t.border)).text_size(11.8).text_color(t.muted)
    .on_size_change(bar.onResize)
    .child(bar.panelCommand
      ? Button.new("ul-usage-dock").accessibility_label("Toggle Usage panel").tooltip("Toggle Usage panel")
        .cursor_pointer().focus((s) => s.bg(t.selected)).on_click(() => run(bar.panelCommand)).child(limitsTrigger(bar, t))
      : Popover.new("ul-usage").anchor("bottom_right").open(bar.open)
      .on_open_change(bar.onOpen)
      .trigger(limitsTrigger(bar, t).cursor_pointer().tooltip("Usage"))
      .when(bar.open, (e) => e.content(v_flex().child(bar.panel).child(div().h(12).flex_none()))));
}
