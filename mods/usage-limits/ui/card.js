import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { DIMMED, PANEL_INSET, LEFT_COLUMN_W, NO_READING, PERCENT_COLUMN_W, activeAccountDot, levelColor, limitNumberColor, modIcon, numberCell, providerIcon, usageBar } from "./kit.js";
import { REFRESHING } from "../lib/view.js";

const PANEL_BAR_W = 110;
const DOCK_LABEL_W = 144;
const ROW_GAP = 8;
const DOCK_ROW_COLUMNS = DOCK_LABEL_W + PERCENT_COLUMN_W + LEFT_COLUMN_W + 3 * ROW_GAP + 2 * PANEL_INSET;
const FOLDED_BAR_W = 44;
const THIS_SESSION = "this session";

const thisSession = (folded, t) => h_flex().gap(4).items_center().flex_none().text_size(10.5).text_color(t.accent)
  .child(activeAccountDot(t)).when(!folded, (e) => e.child(THIS_SESSION));

function cardRow(r, providerId, t, barWidth, docked, dimmed = false) {
  const sub = dimmed ? t.muted : t.dim;
  return v_flex().gap(3)
    .child(h_flex().id(`ul-row-${providerId}-${r.id}`).w_full().gap(ROW_GAP).items_center()
      .when(r.hint != null, (e) => e.tooltip(r.hint))
      .child(div().flex_1().min_w(0).when(docked, (el) => el.max_w(DOCK_LABEL_W))
        .truncate().text_color(t.muted).child(r.long))
      .when(barWidth > 0, (el) => el.child(usageBar(barWidth, r.fill, r.tick, levelColor(r.level, t), t)))
      .child(numberCell(PERCENT_COLUMN_W, r.percent).text_color(limitNumberColor(r.level, r.percent, t)))
      .child(numberCell(LEFT_COLUMN_W, r.left).text_size(11).text_color(sub)))
    .when(r.detail !== "", (e) => e.child(div().text_size(11).text_color(sub).truncate().child(r.detail)));
}

function groupBody(g, { t, width, docked }) {
  // Keep the label compact; give extra dock width to the bar, not a trailing gap.
  const barWidth = docked && width
    ? Math.max(0, Math.floor(width - DOCK_ROW_COLUMNS), Math.min(PANEL_BAR_W, Math.floor(width - 210)))
    : PANEL_BAR_W;
  const body = [];
  if (g.age != null) body.push(div().text_size(11).text_color(t.dim).child(g.age));
  body.push(v_flex().gap(6).opacity(g.dim ? DIMMED : 1).children(g.rows.map((r) => cardRow(r, g.providerId, t, barWidth, docked, Boolean(g.dim)))));
  return body;
}

export function failure(text, t) {
  return div().flex_1().min_w(0).truncate().text_size(11).text_color(levelColor("hot", t)).child(`! ${text}`);
}

export function rightLabel(text, t) {
  return div().flex_1().min_w(0).flex().justify_end()
    .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(text));
}

function header(g, arrows, panel) {
  const { t, act } = panel;
  const id = g.providerId;
  const arrow = g.folded ? "chevron-right" : "chevron-down";
  return h_flex().id(`ul-head-${id}`).gap(6).items_center().cursor_pointer()
    .on_hover((on, cx) => act.hoverHeader(id, on, cx))
    .on_click((_e, cx) => act.fold(id, cx))
    .child(providerIcon(g.iconId ?? id, g.icon, t.foreground))
    .child(div().min_w(0).truncate().font_semibold().child(g.name))
    .when(g.plan != null, (e) => e.child(div().flex_none().px(5).rounded(4).bg(t.raised).text_size(10).text_color(t.accent).child(g.plan)))
    .when(g.active === true, (e) => e.child(thisSession(g.folded, t)))
    .when(g.folded || arrows || panel.hovered === id, (e) => e.child(svg(modIcon(arrow)).size(12).text_color(t.dim)));
}

function foldedNumbers(g, s, { t, docked, width }) {
  const opacity = g.dim ? DIMMED : 1;
  const sub = g.dim ? t.muted : t.dim;
  return h_flex().gap(8).items_center().flex_none()
    .when(!g.failed && (!docked || !width || width >= 260), (e) => e.child(div().opacity(opacity).child(usageBar(FOLDED_BAR_W, s.fill, s.tick, levelColor(s.level, t), t))))
    .child(numberCell(PERCENT_COLUMN_W, s.percent).opacity(opacity).text_color(limitNumberColor(s.level, s.percent, t))
      .when(Boolean(s.hint), (el) => el.tooltip(s.hint)))
    .child(numberCell(LEFT_COLUMN_W, s.left).opacity(opacity).text_size(11).text_color(sub));
}

function groupWithoutSummary(g, head, panel) {
  const { t } = panel;
  if (g.folded && g.failed && !g.refreshing) return v_flex().flex_none().gap(8).child(head.child(failure(g.status, t)));
  head.w_full().child(div().flex_1().min_w(0))
    .when(g.refreshing || g.failed || g.active !== true, (e) => e.child(div().min_w(0).truncate().text_size(11)
      .text_color(g.failed && !g.refreshing ? levelColor("hot", t) : t.dim).child(g.refreshing ? REFRESHING : g.status)));
  if (g.folded) return v_flex().flex_none().gap(8).child(head);
  return v_flex().flex_none().gap(8).child(head).children(groupBody(g, panel));
}

export function limitsGroup(g, arrows, panel) {
  const head = header(g, arrows, panel);
  const s = g.folded ? g.summary : null;
  if (!s) return groupWithoutSummary(g, head, panel);
  const { t } = panel;
  return v_flex().flex_none().gap(8).child(head
    .child(g.refreshing ? rightLabel(REFRESHING, t) : g.failed ? failure(g.status, t) : rightLabel(g.foldedLabel ?? s.long, t))
    .child(foldedNumbers(g, s, panel)));
}

export function spendLine(g, t) {
  const opacity = g.failed ? DIMMED : 1;
  const sub = g.dim || g.failed ? t.muted : t.dim;
  return h_flex().flex_none().gap(6).items_center().opacity(g.dim && !g.failed ? DIMMED : 1)
    .child(providerIcon(g.providerId, g.icon, t.foreground))
    .child(div().flex_none().font_semibold().child(g.name))
    .child(g.refreshing ? rightLabel(REFRESHING, t) : g.failed ? failure(g.status, t) : rightLabel("Tokens today / 7d", t))
    .child(h_flex().gap(8).items_center().flex_none()
      .child(numberCell(PERCENT_COLUMN_W, g.today ?? NO_READING).opacity(opacity).text_color(g.today == null ? sub : t.foreground))
      .child(numberCell(LEFT_COLUMN_W, g.week ?? NO_READING).opacity(opacity).text_color(g.week == null ? sub : t.muted)));
}
