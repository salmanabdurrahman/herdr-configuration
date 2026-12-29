import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { iconButton, PANEL_INSET, rule } from "./kit.js";
import { routerGroups, visibleRouterAccounts } from "../lib/router.js";
import { nowS } from "../actions.js";
import { REFRESHING } from "../lib/view.js";
import { limitsGroup, spendLine } from "./card.js";

export function limitsPanel(model, panel) {
  const { t, act, cooling, router, directLoading, routerLoading, routerError, routerWarning } = panel;
  const routerCards = routerGroups(router, nowS(), panel.prefs, { error: routerError, refreshing: routerLoading });
  const body = v_flex().id("ul-usage-body").flex_1().min_h(0).overflow_y_scrollbar().p(PANEL_INSET).gap(10);
  if (model.empty) body.child(div().text_color(t.dim).child("No direct account readings to show."));
  model.groups.forEach((g, i) => {
    if (i > 0) body.child(rule(t));
    body.child(g.kind === "spend" ? spendLine(g, t) : limitsGroup(g, model.arrows, panel));
  });
  body.child(rule(t)).child(v_flex().flex_none().gap(6)
    .child(h_flex().items_center().justify_between()
      .child(div().font_semibold().child("9router"))
      .when(routerLoading && !routerCards.length, (e) => e.child(div().text_size(11).text_color(t.dim).child(REFRESHING))))
    .when(Boolean(routerWarning || (routerError && !routerCards.length)), (e) => e.child(div().text_color(t.muted).child(routerError ?? routerWarning)))
    .when(!router && !routerError && !routerLoading, (e) => e.child(div().text_color(t.dim).child("Waiting for refresh…")))
    .when(Boolean(router?.accounts && !routerLoading && !routerError && !visibleRouterAccounts(router).length), (e) => e.child(div().text_color(t.dim).child("No active connections."))));
  for (const group of routerCards) body.child(rule(t)).child(limitsGroup(group, routerCards.length >= 3, panel));
  // Leave room for the status bar, bottom clearance, and a window-edge margin.
  const width = Math.min(460, Math.max(0, (panel.viewport?.width ?? 484) - 24));
  const height = Math.min(420, Math.max(0, (panel.viewport?.height ?? 476) - 56));
  return v_flex().id("ul-usage-panel").min_w(0).min_h(0)
    .when(panel.docked, (el) => el.size_full().bg(t.background).on_size_change(act.resize))
    .when(!panel.docked, (el) => el.w(width).h(height).rounded(8).border(1).border_color(t.border).shadow_lg().bg(t.popover))
    .text_color(t.foreground).text_size(12)
    .child(h_flex().h(panel.docked ? 34 : 40).px(PANEL_INSET).flex_none().items_center().gap(6).border_b(1).border_color(t.border)
      .when(!panel.docked, (el) => el.child(iconButton({ id: "ul-close", icon: "back", label: "Close Usage", enabled: true, onClick: panel.close }, t)))
      .child(div().flex_1().font_semibold().child("Usage"))
      .child(iconButton({ id: "ul-refresh", icon: "refresh", label: cooling ? "Refresh is on cooldown" : directLoading || routerLoading ? "Refresh sources not already running" : "Refresh all usage", enabled: !cooling, onClick: act.refresh }, t))
      .child(iconButton({ id: "ul-settings", icon: "gear", label: "Settings", enabled: true, onClick: (cx) => act.openSettings(cx) }, t)))
    .child(body);
}
