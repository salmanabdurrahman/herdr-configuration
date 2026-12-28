import { View } from "gpui-kit";
import { checking, focused, props, setShared, shared, theme, window } from "herdr";
import { activeAccountId, claudeConfigDirs, marksActiveAccount, providersFor } from "./providers/index.js";
import { KEY_PREFS, KEY_REFRESH, KEY_STATE, nowS, refreshCooling, states, viewActions } from "./actions.js";
import { runProviderHelper, readTerminalSession } from "./io/helpers.js";
import { PANEL, barModel, cardModel, chooseDensity, sessionNumbersWidth, wanted } from "./lib/view.js";
import { effectivePrefs, inPanel } from "./lib/prefs.js";
import { sessionOnBar, sessionView } from "./lib/session.js";
import { NEVER_FETCHED, crashedState, fetchedState } from "./lib/fetch-state.js";
import { statusBar } from "./ui/bar.js";
import { limitsPanel } from "./ui/panel.js";
import { settingsPanel } from "./ui/settings.js";

const FETCH_EVERY_S = 60;
const NOT_INSTALLED_FETCH_EVERY_S = 60 * 60;
const TICK_MS = 60 * 1000;
const BAR_PADDING_W = 24;
const KEY_AGY_ACCOUNTS = "agy-accounts.v1";

const sessionWanted = (prefs) => inPanel(prefs, "session") || prefs.sessionOnBar.length > 0;

function panelIsEmpty(view, panel, session, prefs) {
  const sessionPending = inPanel(prefs, "session") && (view.sessionChoices || view.sessionManual);
  return panel.empty && !session && !sessionPending;
}

export default class UsageLimits extends View {
  init(_props, cx) {
    Object.assign(this, {
      width: 0, panel: PANEL.LIMITS, leftAtMs: null, hovered: null,
      providers: providersFor(props()), activeAccount: null,
      terminal: null, session: null, sessionReadAtMs: 0, sessionBusy: false, sessionChoices: null,
      sessionChoosing: false, sessionManual: false, sessionRevision: 0,
      lastFetchAtS: {}, fetching: {}, pendingRefresh: {}, unwanted: {},
      syncPending: false,
    });
    this.act = viewActions(this);
    this.sessionWas = sessionWanted(this.prefs());
    this.seenRefresh = shared(KEY_REFRESH) ?? 0;
    this.seenAgyEmail = states().agy?.accountEmail ?? null;
    this.agyRevision = 0;
    if (checking()) return;
    this.tick(cx, true);
    cx.timer.every(TICK_MS, (next) => this.tick(next, false));
  }

  prefs() {
    return effectivePrefs(shared(KEY_PREFS), props());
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
    this.readSession(cx);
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

  forgetSession() {
    this.session = null;
    this.sessionChoices = null;
    this.activeAccount = null;
  }

  readSession(cx) {
    const numbers = sessionWanted(this.prefs());
    if (!numbers && !marksActiveAccount(this.providers)) return this.forgetSession();
    if (this.sessionBusy) return undefined;
    const { terminal, sessionRevision } = this;
    this.sessionReadAtMs = Date.now();
    if (!terminal) return this.forgetSession();
    this.sessionBusy = true;
    cx.spawn(async (later) => {
      const read = await readTerminalSession(terminal, { claudeDirs: claudeConfigDirs(this.providers), numbers });
      this.sessionBusy = false;
      if (terminal !== this.terminal || sessionRevision !== this.sessionRevision) return this.readSession(later);
      const keep = sessionWanted(this.prefs());
      this.session = keep ? read.session : null;
      this.sessionChoices = keep ? read.choices : null;
      this.sessionManual = read.manual;
      this.activeAccount = activeAccountId(this.providers, read.account);
      return later.notify();
    });
    return undefined;
  }

  followFocus(cx, prefs) {
    const focus = focused();
    const terminal = focus?.terminal ?? focus?.agent ?? null;
    const wantedNow = sessionWanted(prefs);
    if (terminal !== this.terminal) {
      Object.assign(this, { terminal, session: null, sessionChoices: null, sessionChoosing: false, sessionManual: false, activeAccount: null });
      this.readSession(cx);
    } else if (wantedNow && !this.sessionWas) {
      this.readSession(cx);
    }
    this.sessionWas = wantedNow;
  }

  fetchNewlyWanted(cx, prefs) {
    const accountChanged = this.syncAgyAccount();
    const st = states();
    const want = this.providers.filter((p) => wanted(prefs, p, st, this.providers));
    const triggered = new Set();
    for (const p of want) {
      if (this.unwanted[p.id] || (accountChanged && p.id === "agy")) {
        triggered.add(p.id);
        this.fetch(p, cx, { force: accountChanged && p.id === "agy" });
      }
    }
    this.unwanted = Object.fromEntries(this.providers.filter((p) => !want.includes(p)).map((p) => [p.id, true]));
    const asked = shared(KEY_REFRESH) ?? 0;
    if (asked === this.seenRefresh) return;
    this.seenRefresh = asked;
    for (const p of want) if (!triggered.has(p.id)) this.fetch(p, cx, { force: true });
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
    const panel = cardModel(st, nowS(), this.providers, prefs, this.activeAccount);
    const session = inPanel(prefs, "session") ? sessionView(this.session?.data, this.session?.title) : null;
    const empty = panelIsEmpty(this, panel, session, prefs);
    const draw = {
      t, act: this.act, prefs, providers: this.providers, hovered: this.hovered, cooling: refreshCooling(),
      choosing: this.sessionChoosing, choices: this.sessionChoices, manual: this.sessionManual,
    };
    return empty || this.panel === PANEL.SETTINGS ? settingsPanel(!empty, st, draw) : limitsPanel(panel, session, draw);
  }

  render(cx) {
    const prefs = this.prefs();
    if (!checking() && !this.syncPending) {
      this.syncPending = true;
      cx.spawn(async (later) => {
        this.syncPending = false;
        const latest = this.prefs();
        this.followFocus(later, latest);
        this.fetchNewlyWanted(later, latest);
      });
    }
    const t = theme();
    const model = barModel(this.visibleStates(), prefs, nowS(), this.providers, this.activeAccount);
    const numbers = sessionOnBar(this.session?.data, prefs);
    const room = this.width ? this.width - BAR_PADDING_W - sessionNumbersWidth(numbers) : Infinity;
    return statusBar({
      model, numbers, density: chooseDensity(model, room, prefs.showBars), border: props()?.border,
      panel: this.drawPanel(t, prefs), onResize: this.act.resize, onHover: this.act.hover,
    }, t);
  }
}
