import { View } from "gpui-kit";
import { checking, closeOverlay, layout, props, setShared, settings, shared, theme, window } from "herdr";
import { providersFor } from "./providers/index.js";
import { KEY_AGY_SWITCH, KEY_PREFS, KEY_STATE, nowS, refreshCooling, states, viewActions } from "./actions.js";
import { runProviderHelper, readRouterUsage } from "./io/helpers.js";
import { barModel, cardModel, chooseDensity, wanted } from "./lib/view.js";
import { effectivePrefs } from "./lib/prefs.js";
import { NEVER_FETCHED, crashedState, fetchedState } from "./lib/fetch-state.js";
import { statusBar } from "./ui/bar.js";
import { limitsPanel } from "./ui/panel.js";
import { mergeRouterQuota } from "./lib/router.js";
import { settingsPanel } from "./ui/settings.js";

const FETCH_EVERY_S = 300;
const BAR_PADDING_W = 24;
const KEY_ROUTER_CACHE = "usage-limits.router-quota";
const KEY_AGY_ACCOUNTS = "agy-accounts.v1";
const ROUTER = "9router";
const attempts = new Map();
const fetching = new Map();
// A detached view's helper can outlive its callback (router timeout: 100s).
const DETACHED_GRACE_S = 120;
let routerRetryAt = 0;
let routerResult = null;
const agyAccount = () => shared(KEY_AGY_ACCOUNTS)?.activeEmail ?? null;
// A failed attempt still advances the schedule; the timer only checks eligibility.
const due = (id, observedAt, now) => now - Math.max(attempts.get(id) ?? -Infinity, observedAt ?? -Infinity) >= FETCH_EVERY_S;

function dockPath(node, id) {
  const content = node?.content;
  if (content?.mod === "usage-limits" && content.props?.page === "panel"
    && (id == null || node.id === id)) return [node];
  for (const child of node?.children ?? []) {
    const path = dockPath(child, id);
    if (path) return [node, ...path];
  }
  return null;
}

function dockVisible(path) {
  return path?.every((node, i) => !node.hidden && (node.type !== "stack"
    || (node.active ?? node.children?.[0]?.id) === path[i + 1]?.id)) ?? false;
}

export default class UsageLimits extends View {
  init(_props, cx) {
    const p = props();
    this.settingsPage = p?.page === "settings";
    this.docked = p?.page === "panel";
    this.source = this.settingsPage ? p.source : p;
    this.providers = providersFor(this.source);
    this.act = viewActions(this);
    if (this.settingsPage) {
      this.settingsFocus = cx.focus_handle();
      this.settingsFocus.focus();
      return;
    }
    this.width = 0;
    this.usageOpen = false;
    if (checking()) return;
    cx.timer.every(1000, (next) => {
      if (window()?.visible === false) return;
      if (this.canRefresh()) this.tick(next);
      // Update reset countdowns even when the status bar is showing cached data.
      const display = `${Math.floor(nowS() / 30)}:${refreshCooling()}:${fetching.size}:${routerResult?.at}`;
      if (display !== this.display) {
        this.display = display;
        next.notify();
      }
    });
  }

  usageVisible() {
    const p = props();
    if (!this.docked) return this.usageOpen && !this.dockCommand(p);
    return dockVisible(dockPath(layout(), p?.child));
  }

  // A closed dock still has a trigger. A missing dock falls back to a popup.
  dockCommand(p) {
    return p?.panelCommand && dockPath(layout(), p.child) ? p.panelCommand : undefined;
  }

  canRefresh() {
    return !checking() && this.usageVisible() && window()?.visible !== false;
  }

  close() {
    for (const job of fetching.values()) {
      if (job.owner === this) job.detachedUntil = nowS() + DETACHED_GRACE_S;
    }
  }

  prefs() {
    return effectivePrefs(shared(KEY_PREFS), this.source);
  }

  tick(cx, manual = false) {
    if (!this.canRefresh()) return;
    const now = nowS(), st = this.visibleStates(), prefs = this.prefs();
    for (const [id, job] of fetching) {
      if (job.detachedUntil != null && now >= job.detachedUntil) fetching.delete(id);
    }
    const agyEmail = agyAccount(), agySwitch = shared(KEY_AGY_SWITCH) ?? 0;
    for (const p of this.providers) {
      if (fetching.has(p.id) || !wanted(prefs, p, st, this.providers)) continue;
      const reading = st[p.id];
      const accountChanged = p.id === "agy" && ((reading?.accountEmail ?? null) !== agyEmail || (reading?.accountSwitch ?? 0) !== agySwitch);
      if (manual || accountChanged || due(p.id, reading?.report?.observedAt, now)) {
        this.fetch(p, cx, agyEmail, agySwitch);
      }
    }
    if (!fetching.has(ROUTER) && now >= routerRetryAt && (manual || due(ROUTER, shared(KEY_ROUTER_CACHE)?.at, now))) {
      this.refreshRouter(cx);
    }
    if (manual) cx.notify();
  }

  fetch(p, cx, agyEmail, agySwitch) {
    const job = { owner: this };
    fetching.set(p.id, job);
    attempts.set(p.id, nowS());
    const owner = p.id === "agy" ? agyEmail : null;
    const prev = states()[p.id] ?? NEVER_FETCHED;
    cx.spawn(async (later) => {
      try {
        const next = await runProviderHelper(p)
          .then((r) => fetchedState(prev, p, r, nowS(), owner))
          .catch((e) => crashedState(prev, p, e, nowS(), owner));
        if (fetching.get(p.id) !== job || job.detachedUntil != null) return;
        if (p.id === "agy" && (agyAccount() !== owner || (shared(KEY_AGY_SWITCH) ?? 0) !== agySwitch)) {
          attempts.delete(p.id);
          return;
        }
        setShared(KEY_STATE, { ...states(), [p.id]: p.id === "agy" ? { ...next, accountSwitch: agySwitch } : next });
      } finally {
        if (fetching.get(p.id) === job) {
          fetching.delete(p.id);
          if (job.detachedUntil == null) later.notify();
        }
      }
    });
  }

  visibleStates() {
    const st = states();
    const email = shared(KEY_AGY_ACCOUNTS)?.activeEmail ?? null;
    if (!st.agy) return st;
    // Render can run before the deferred account sync clears shared state.
    if ((st.agy.accountEmail ?? null) !== email || (st.agy.accountSwitch ?? 0) !== (shared(KEY_AGY_SWITCH) ?? 0)) {
      return { ...st, agy: { ...st.agy, report: null, lastGood: null } };
    }
    return st.agy.lastGood ? { ...st, agy: { ...st.agy, lastGood: null } } : st;
  }

  drawPanel(t, prefs) {
    const st = this.visibleStates();
    const status = Object.fromEntries(this.providers.map((p) => [p.id, { ...st[p.id], refreshing: fetching.has(p.id) }]));
    const panel = cardModel(status, nowS(), this.providers, prefs);
    const viewport = globalThis.window?.viewport_size?.();
    const zoom = settings().zoom;
    const draw = {
      t, act: this.act, prefs, providers: this.providers, hovered: this.hovered, cooling: refreshCooling(),
      docked: this.docked,
      viewport: viewport && { width: viewport.width / zoom, height: viewport.height / zoom },
      width: this.width / zoom,
      router: shared(KEY_ROUTER_CACHE), routerLoading: fetching.has(ROUTER),
      directLoading: this.providers.some((p) => fetching.has(p.id)),
      routerError: routerResult?.error, routerWarning: routerResult?.warning,
      close: (cx) => this.setUsageOpen(false, cx),
    };
    return limitsPanel(panel, draw);
  }

  setUsageOpen(open, cx) {
    this.usageOpen = open;
    if (!open) this.hovered = null;
    cx.notify();
    if (open) this.tick(cx);
  }

  refreshRouter(cx) {
    const job = { owner: this };
    fetching.set(ROUTER, job);
    attempts.set(ROUTER, nowS());
    cx.spawn(async (cx) => {
      try {
        const result = await readRouterUsage();
        if (fetching.get(ROUTER) !== job) return;
        if (result.status === 401 || result.status === 429) routerRetryAt = nowS() + FETCH_EVERY_S;
        if (job.detachedUntil != null) return;
        const valid = Array.isArray(result.accounts);
        routerResult = { at: nowS(), error: result.error ?? (!valid ? "Could not read local 9router quota." : null), warning: result.warning };
        if (!routerResult.error) setShared(KEY_ROUTER_CACHE, mergeRouterQuota(shared(KEY_ROUTER_CACHE), result));
      } catch {
        if (fetching.get(ROUTER) === job && job.detachedUntil == null) routerResult = { at: nowS(), error: "Could not read local 9router quota." };
      } finally {
        if (fetching.get(ROUTER) === job) {
          fetching.delete(ROUTER);
          if (job.detachedUntil == null) cx.notify();
        }
      }
    });
  }

  render(cx) {
    const prefs = this.prefs();
    if (this.settingsPage) {
      return settingsPanel(this.visibleStates(), { t: theme(), act: this.act, prefs, providers: this.providers, focus: this.settingsFocus },
        () => closeOverlay(props().overlay));
    }
    const t = theme();
    if (this.docked) return this.drawPanel(t, prefs);
    const model = barModel(this.visibleStates(), prefs, nowS(), this.providers);
    const room = this.width ? this.width / settings().zoom - BAR_PADDING_W : Infinity;
    const panelCommand = this.dockCommand(props());
    const open = !panelCommand && this.usageOpen;
    return statusBar({
      model, density: chooseDensity(model, room, prefs.showBars), border: props()?.border,
      onResize: this.act.resize, open, panelCommand,
      onOpen: (open, cx) => this.setUsageOpen(open, cx),
      panel: open ? this.drawPanel(t, prefs) : null,
    }, t);
  }
}
