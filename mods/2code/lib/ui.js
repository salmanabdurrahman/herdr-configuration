import { div, svg, image } from "gpui-kit";
import { Button } from "gpui-base";
import { t } from "./i18n.js";

export const ICON = "mods/2code/icons";
export const SIDEBAR_RAIL_WIDTH = 160;
export const icon = (name, size = 14) => svg(`${ICON}/${name}.svg`).size(size).flex_none();
export const stop = (_e, cx) => cx.stop_propagation();

// The tab strip and project sidebar use the same terminal name and icon.
export function tabPane(tab, panes) {
  return panes.find((p) => p.tab === tab.id && p.terminal && p.program?.agent)
    ?? panes.find((p) => p.tab === tab.id && p.terminal);
}

export function terminalTabName(tab, pane) {
  return tab.named ? tab.name : (pane?.title || pane?.program?.name || t("terminal"));
}

export function terminalTabIcon(pane, color, size = 14) {
  const program = pane?.program;
  if (!program?.icon || program.shell) return icon("terminal", size).text_color(color);
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(color)
    : image(program.icon).size(size).flex_none();
}

// Keep the working pulse visible over selected and raised surfaces.
export function dot(status, t) {
  if (status === "working") return div().size(7).flex_none().rounded(4).bg(t.working).loop("opacity", { from: 0.85, to: 1, period: 1200 });
  if (status === "blocked") return div().size(7).flex_none().rounded(4).bg(t.blocked);
  if (status === "done") return div().size(7).flex_none().rounded(4).bg(t.done);
  return null;
}

const urgency = { blocked: 3, done: 2, working: 1, idle: 0 };
export const worst = (statuses) => statuses.filter(Boolean).sort((a, b) => (urgency[b] ?? -1) - (urgency[a] ?? -1))[0] ?? null;

export const alpha = (hex, aa) => {
  if (typeof hex !== "string" || !hex.startsWith("#")) return hex;
  if (hex.length === 4 || hex.length === 5) return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}${aa}`;
  return `${hex.slice(0, 7)}${aa}`;
};

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export function tabFocus(event, cx) {
  if (event.key !== "tab" || event.modifiers?.control || event.modifiers?.alt || event.modifiers?.platform) return;
  cx.stop_propagation();
  if (event.modifiers?.shift) globalThis.window.focus_prev();
  else globalThis.window.focus_next();
}

// A plain button: `label` is text or an element.
export function button(id, t, label, onClick, { primary = false, disabled = false } = {}) {
  return Button.new(id).disabled(disabled).tab_stop(!disabled).focus((s) => s.border_color(t.accent)).h(30).px(12).flex().items_center().justify_center().rounded(6).text_size(12.5)
    .border_1().border_color(primary ? t.solid : t.border)
    .bg(primary ? (disabled ? t.raised : t.solid) : t.background)
    .text_color(primary ? (disabled ? t.dim : t.solid_foreground) : t.foreground)
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.85)).on_click(onClick))
    .child(label);
}
