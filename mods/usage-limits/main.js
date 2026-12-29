import { View } from "gpui-kit";
import { checking, closeOverlay, layout, props, setShared, settings, shared, theme, window } from "herdr";
import { providersFor } from "./providers/index.js";
import { KEY_PREFS, KEY_REFRESH, KEY_STATE, nowS, refreshCooling, states, viewActions } from "./actions.js";
import { runProviderHelper, readRouterUsage } from "./io/helpers.js";
import { barModel, cardModel, chooseDensity, wanted } from "./lib/view.js";
import { effectivePrefs } from "./lib/prefs.js";
import { NEVER_FETCHED, crashedState, fetchedState } from "./lib/fetch-state.js";
import { statusBar } from "./ui/bar.js";
import { limitsPanel } from "./ui/panel.js";
import { mergeRouterQuota } from "./lib/router.js";
import { settingsPanel } from "./ui/settings.js";

const FETCH_EVERY_S = 60;
const NOT_INSTALLED_FETCH_EVERY_S = 60 * 60;
const TICK_MS = 60 * 1000;
const BAR_PADDING_W = 24;
const ROUTER_REFRESH_S = 300;
const ROUTER_MANUAL_COOLDOWN_S = 30;
const KEY_ROUTER_CACHE = "usage-limits.router-quota";
let routerOwner = null;

function findBlock(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findBlock(child, id);
    if (found) return found;
  }
  return null;
}
let lastRouterAttempt = null;
const routerCooling = (now) => lastRouterAttempt != null && now - lastRouterAttempt < ROUTER_MANUAL_COOLDOWN_S;
const KEY_AGY_ACCOUNTS = "agy-accounts.v1";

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
    Object.assign(this, {
      width: 0, usageOpen: false,
      lastFetchAtS: {}, fetching: {}, pendingRefresh: {},
    });
    this.seenRefresh = shared(KEY_REFRESH) ?? 0;
    this.seenAgyEmail = states().agy?.accountEmail ?? null;
    this.agyRevision = 0;
    if (checking()) return;
    if (!this.docked) {
      this.tick(cx, true);
      cx.timer.every(TICK_MS, (next) => this.tick(next, false));
    }
    cx.timer.every(1000, (next) => {
      if (window()?.visible === false) return;
      if (!this.docked) this.fetchNewlyWanted(next, this.prefs());
      if (this.usageVisible()) {
        this.refreshRouter(next);
        const cooling = `${routerCooling(nowS())}:${refreshCooling()}`;
        if (cooling !== this.wasRouterCooling) {
          this.wasRouterCooling = cooling;
          next.notify();
        }
      }
    });
  }

  usageVisible() {
    if (!this.docked) return this.usageOpen;
    const p = props();
    const stack = findBlock(layout(), p.stack);
    return Boolean(stack && !stack.hidden && stack.active === p.child);
  }

  close() {
    if (routerOwner === this) routerOwner = null;
  }

  prefs() {
    return effectivePrefs(shared(KEY_PREFS), this.source);
  }

  syncAgyAccount() {
    const email = shared(KEY_AGY_ACCOUNTS)?.activeEmail ?? null;
    const st = states();
    if (email === this.seenAgyEmail && (st.agy?.accountEmail ?? null) === email
      && !st.agy?.lastGood) return false;
    this.seenAgyEmail = email;
    this.agyRevision++;
    if (st.agy?.lastGood || st.agy?.report || st.agy?.accountEmail !== email) {
      setShared(KEY_STATE, {
        ...st,
        agy: { report: null, lastGood: null, installed: st.agy?.installed ?? null, accountEmail: email },
      });
    }
    return true;
  }

  tick(cx, force) {
    if (!force && window()?.visible === false) return;
    const accountChanged = this.syncAgyAccount();
    const asked = shared(KEY_REFRESH) ?? 0;
    const refreshRequested = asked !== this.seenRefresh;
    if (refreshRequested) this.seenRefresh = asked;
    const st = states();
    const prefs = this.prefs();
    for (const p of this.providers) {
      if (!wanted(prefs, p, st, this.providers)) continue;
      const every = st[p.id]?.installed === false ? NOT_INSTALLED_FETCH_EVERY_S : FETCH_EVERY_S;
      const forceProvider = force || refreshRequested || (accountChanged && p.id === "agy");
      if (forceProvider || nowS() - (this.lastFetchAtS[p.id] ?? 0) >= every) {
        this.fetch(p, cx, { force: refreshRequested || (accountChanged && p.id === "agy") });
      }
    }
    cx.notify();
  }

  fetch(p, cx, { force = false } = {}) {
    if (this.fetching[p.id]) {
      if (force) this.pendingRefresh[p.id] = true;
      return;
    }
    const agyEmail = p.id === "agy" ? (shared(KEY_AGY_ACCOUNTS)?.activeEmail ?? null) : null;
    const agyRevision = this.agyRevision;
    this.fetching[p.id] = true;
    this.pendingRefresh[p.id] = false;
    this.lastFetchAtS[p.id] = nowS();
    cx.spawn(async (later) => {
      const prev = states()[p.id] ?? NEVER_FETCHED;
      const next = await runProviderHelper(p)
        .then((r) => fetchedState(prev, p, r, nowS(), agyEmail))
        .catch((e) => crashedState(prev, p, e, nowS(), agyEmail));
      this.fetching[p.id] = false;
      const currentEmail = p.id === "agy" ? (shared(KEY_AGY_ACCOUNTS)?.activeEmail ?? null) : null;
      if (p.id === "agy" && (currentEmail !== agyEmail || this.agyRevision !== agyRevision)) {
        this.pendingRefresh[p.id] = true;
      } else {
        setShared(KEY_STATE, { ...states(), [p.id]: next });
      }
      if (this.pendingRefresh[p.id]) {
        this.pendingRefresh[p.id] = false;
        this.fetch(p, later);
      }
      later.notify();
    });
  }

  fetchNewlyWanted(cx, prefs) {
    const accountChanged = this.syncAgyAccount();
    const st = states();
    const want = this.providers.filter((p) => wanted(prefs, p, st, this.providers));
    const asked = shared(KEY_REFRESH) ?? 0;
    const refresh = asked !== this.seenRefresh;
    this.seenRefresh = asked;
    for (const p of want) {
      const force = refresh || accountChanged && p.id === "agy";
      if (force || this.unwanted?.[p.id]) this.fetch(p, cx, { force });
    }
    this.unwanted = Object.fromEntries(this.providers.filter((p) => !want.includes(p)).map((p) => [p.id, true]));
  }

  visibleStates() {
    const st = states();
    const email = shared(KEY_AGY_ACCOUNTS)?.activeEmail ?? null;
    if (!st.agy) return st;
    // Render can run before the deferred account sync clears shared state.
    if ((st.agy.accountEmail ?? null) !== email) {
      return { ...st, agy: { ...st.agy, report: null, lastGood: null } };
    }
    return st.agy.lastGood ? { ...st, agy: { ...st.agy, lastGood: null } } : st;
  }

  drawPanel(t, prefs) {
    const st = this.visibleStates();
    const panel = cardModel(st, nowS(), this.providers, prefs);
    const viewport = globalThis.window?.viewport_size?.();
    const zoom = settings().zoom;
    const draw = {
      t, act: this.act, prefs, providers: this.providers, hovered: this.hovered, cooling: refreshCooling(),
      docked: this.docked,
      viewport: viewport && { width: viewport.width / zoom, height: viewport.height / zoom },
      width: this.width / zoom,
      router: shared(KEY_ROUTER_CACHE), routerLoading: Boolean(routerOwner), routerError: this.routerError,
      routerCooling: routerCooling(nowS()),
      close: (cx) => this.setUsageOpen(false, cx),
      refreshRouter: (cx) => this.refreshRouter(cx, true),
    };
    return limitsPanel(panel, draw);
  }

  setUsageOpen(open, cx) {
    this.usageOpen = open;
    if (!open) this.hovered = null;
    cx.notify();
    if (open) this.refreshRouter(cx);
  }

  refreshRouter(cx, manual = false) {
    if (checking() || !this.usageVisible() || routerOwner || window()?.visible === false) return;
    const now = nowS();
    const last = Math.max(shared(KEY_ROUTER_CACHE)?.at ?? 0, lastRouterAttempt ?? 0);
    if (manual ? routerCooling(now) : now - last < ROUTER_REFRESH_S) return;
    routerOwner = this;
    lastRouterAttempt = now;
    this.routerError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await readRouterUsage();
        if (routerOwner !== this) return;
        this.routerError = result.error ?? result.warning ?? null;
        if (!result.error && Array.isArray(result.accounts)) {
          setShared(KEY_ROUTER_CACHE, mergeRouterQuota(shared(KEY_ROUTER_CACHE), result));
        }
      } catch {
        if (routerOwner === this) this.routerError = "Could not read local 9router quota.";
      } finally {
        if (routerOwner === this) {
          routerOwner = null;
          cx.notify();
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
    return statusBar({
      model, density: chooseDensity(model, room, prefs.showBars), border: props()?.border,
      onResize: this.act.resize, open: this.usageOpen, panelCommand: props()?.panelCommand,
      onOpen: (open, cx) => this.setUsageOpen(open, cx),
      panel: this.usageOpen ? this.drawPanel(t, prefs) : null,
    }, t);
  }
}
