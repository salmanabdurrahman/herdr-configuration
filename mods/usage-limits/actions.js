import { openOverlay, setShared, shared } from "herdr";
import { hoveredAfter } from "./lib/view.js";
import { spendBarOn } from "./lib/settings.js";
import { toggleFolded, togglePanel, toggleProvider, toggleShowBars, toggleShowRemaining, toggleShowResetTime, toggleSpendOnBar, toggleWindow } from "./lib/prefs.js";

export const KEY_STATE = "usage-limits.state";
export const KEY_PREFS = "usage-limits.prefs";
export const KEY_REFRESH = "usage-limits.refresh";
const REFRESH_COOLDOWN_S = 30;

export const nowS = () => Math.floor(Date.now() / 1000);
export const states = () => shared(KEY_STATE) ?? {};
export const refreshCooling = () => nowS() - Math.floor((shared(KEY_REFRESH) ?? 0) / 1000) < REFRESH_COOLDOWN_S;

function pointerActions(view) {
  return {
    hoverHeader(id, on, cx) {
      view.hovered = hoveredAfter(view.hovered, id, on);
      cx.notify();
    },
    resize(size, cx) {
      view.width = size.width;
      cx.notify();
    },
  };
}

function panelActions(view) {
  return {
    openSettings(cx) {
      if (!view.docked) view.setUsageOpen(false, cx);
      openOverlay({ mod: "usage-limits", kind: "dialog", width: 360,
        props: { page: "settings", source: view.source } });
    },
    refresh(cx) {
      if (!refreshCooling()) setShared(KEY_REFRESH, Date.now());
      cx.notify();
    },
    fold(id, cx) {
      setShared(KEY_PREFS, toggleFolded(view.prefs(), id));
      cx.notify();
    },
  };
}

function prefsActions(view) {
  const save = (change) => setShared(KEY_PREFS, change(view.prefs()));
  return {
    togglePanel: (id) => save((p) => togglePanel(p, id)),
    toggleProvider: (id) => save((p) => toggleProvider(p, id)),
    toggleWindow: (providerId, windowId, offBarByDefault) => save((p) => toggleWindow(p, providerId, windowId, offBarByDefault)),
    toggleSpendBar: (id) => save((p) => toggleSpendOnBar(p, id, spendBarOn(p, states(), id, view.providers))),
    toggleResetTime: () => save(toggleShowResetTime),
    toggleBars: () => save(toggleShowBars),
    toggleShowRemaining: () => save(toggleShowRemaining),
  };
}

export function viewActions(view) {
  return { ...pointerActions(view), ...panelActions(view), ...prefsActions(view) };
}
