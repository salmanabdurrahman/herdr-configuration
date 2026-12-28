// Save the account `agy` is signed in to, and switch the machine's single agy login
// between saved accounts. One login at a time, chosen by the person: nothing here
// rotates, pools or balances accounts on its own.
import { View } from "gpui-kit";
import { checking, closeOverlay, focused, notify, props, run, setShared, spaces, terminals, theme, window } from "herdr";
import {
  deleteItem,
  hasItem,
  LIVE_ACCOUNTS,
  LIVE_SERVICE,
  readItem,
  resolveLiveAccount,
  savedService,
  supported,
  sweepTmp,
  writeItem,
} from "./io/keychain.js";
import {
  agyTerminals,
  foregroundCommand,
  getTerminalInfo,
  isAgyForeground,
  isRootAgy,
  LOGOUT_COMMAND,
  loginStatus,
  pressKey,
  probeUsage,
  sendCommand,
  terminalCommand,
} from "./io/agy.js";
import { accountSlug, credentialIdentity, credentialStamp, isPlainCredentialValue } from "./lib/credential.js";
import { readState, findSavedAccount, quotaFor, withAccount, withActiveEmail, withQuota, withStamp, withoutAccount, writeState } from "./lib/store.js";
import { accountsPanel } from "./ui/panel.js";

const REFRESH_MS = 60 * 1000;
const EXIT_POLL_MS = 250;
const EXIT_TIMEOUT_MS = 3250;
const SECOND_CTRL_C_AFTER_MS = 750;
const SIGN_OUT_POLL_MS = 400;
const SIGN_OUT_TIMEOUT_MS = 6000;

const same = (a, b) => typeof a === "string" && typeof b === "string" && a === b;

export default class AgyAccounts extends View {
  init(_props, cx) {
    this.state = readState();
    Object.assign(this, {
      supported: true,
      active: null,
      usage: null,
      busy: null,
      message: null,
      staleSessions: new Set(),
      restartContinue: true,
      readGen: 0,
      initInFlight: false,
      liveAccount: LIVE_ACCOUNTS[0],
    });
    // A check must not read the keychain or start agy, so it stops at an empty panel.
    if (checking()) {
      this.supported = false;
      this.message = { tone: "muted", text: "Nothing is read during a check." };
      return;
    }
    this.initInFlight = true;
    const initGen = ++this.readGen;
    cx.spawn(async (later) => {
      try {
        this.supported = await supported();
        if (initGen !== this.readGen) return later.notify();
        if (!this.supported) {
          if (!this.busy) this.message = { tone: "blocked", text: "This mod reads agy's login from the macOS keychain." };
          return later.notify();
        }
        await sweepTmp();
        if (initGen !== this.readGen || this.busy) return later.notify();
        await this.readActive(initGen);
        if (initGen !== this.readGen || this.busy) return later.notify();
        await this.readUsage(initGen);
      } catch (error) {
        if (initGen === this.readGen && !this.busy) {
          this.message = { tone: "blocked", text: String(error?.message ?? error) };
        }
      } finally {
        this.initInFlight = false;
      }
      return later.notify();
    });
    // A reload can cancel the read above; one quiet retry keeps the panel from
    // sitting on "reading agy's login…" until someone presses Refresh.
    cx.timer.after(2500, (later) => {
      if (this.initInFlight || this.active || this.busy || this.message) return;
      this.retryOnce(later);
    });
    cx.timer.every(REFRESH_MS, (later) => {
      if (window()?.visible === false || this.busy) return undefined;
      this.refresh(later);
      return undefined;
    });
  }

  /** Keeps only the active account's display email in shared state for topbar tooltips. */
  syncActiveEmail(email) {
    const next = withActiveEmail(this.state, email ?? null);
    if (next === this.state) return;
    this.state = next;
    writeState(this.state);
  }

  /** Keeps the saved keychain copy aligned when `agy` refreshes its live token. */
  async syncSavedToken(slug, liveValue, stamp) {
    if (!slug) return { ok: false, error: "The live login does not name an account" };
    if (!isPlainCredentialValue(liveValue)) return { ok: false, error: "That login format can't be stored safely" };
    const saved = this.state.accounts.find((entry) => entry.slug === slug);
    if (!saved || saved.stamp === stamp) return { ok: true };
    const written = await writeItem(savedService(slug), liveValue);
    if (!written.ok) return { ok: false, error: written.error };
    const check = await readItem(savedService(slug));
    if (!check.ok) return { ok: false, error: check.error };
    if (!same(check.value, liveValue)) return { ok: false, error: "The saved copy did not read back the same" };
    this.state = withStamp(this.state, slug, stamp);
    writeState(this.state);
    return { ok: true };
  }

  /** The live keychain item: the candidate `agy` names, else the newest one that exists.
   *  A CLI upgrade or downgrade can move the login to another account name, so presence
   *  alone is not enough — agy's own report decides which item is the login. */
  async readLiveItem(reportedEmail) {
    const found = [];
    for (const account of LIVE_ACCOUNTS) {
      if (!(await hasItem(LIVE_SERVICE, account))) continue;
      const item = await readItem(LIVE_SERVICE, account);
      const email = item.ok && item.value ? credentialIdentity(item.value)?.email ?? null : null;
      found.push({ account, item, email });
      if (!reportedEmail || (item.value && email === reportedEmail)) break;
    }
    if (!found.length) {
      // Nothing stored: the newest naming is where a fresh `agy login` lands.
      const account = LIVE_ACCOUNTS[0];
      return { account, item: await readItem(LIVE_SERVICE, account), email: null };
    }
    const named = reportedEmail ? found.find((entry) => entry.email === reportedEmail) : null;
    return named ?? found[0];
  }

  /** agy's live login, named and matched to a saved row. `agy login --status` decides which
   *  keychain item is live, because a CLI update can move the login to a new account name. */
  async readActive(gen = this.readGen) {
    const status = await loginStatus();
    if (gen !== this.readGen) return;
    if (status.ok && !status.signedIn) {
      this.liveAccount = LIVE_ACCOUNTS[0];
      this.active = null;
      this.usage = null;
      this.syncActiveEmail(null);
      this.message = this.signInText();
      return;
    }
    const reported = status.ok && status.signedIn ? status.email : null;
    const live = await this.readLiveItem(reported);
    const { account, item } = live;
    if (gen !== this.readGen) return;
    this.liveAccount = account;
    if (!item.ok) {
      this.active = null;
      this.message = { tone: "blocked", text: item.error };
      return;
    }
    if (!item.value) {
      this.active = null;
      this.usage = null;
      this.syncActiveEmail(null);
      // Signed out: say so and point at the screen that can sign in, instead of leaving the
      // panel on "reading agy's login…" with both footer buttons dead.
      this.message = status.ok
        ? status.signedIn
          ? {
              tone: "working",
              text: `agy reports ${status.email ?? "an account"}, but keychain item "${account}" is empty. Run \`agy login\` again.`,
            }
          : this.signInText()
        : this.signInText("agy did not answer `agy login --status`, so the panel can only guess.");
      return;
    }
    const identity = credentialIdentity(item.value);
    const stamp = credentialStamp(item.value);
    const keychainEmail = identity?.email ?? null;
    // agy's own report wins for who is signed in; the keychain email proves it is the same login.
    const mismatch = Boolean(reported && keychainEmail && reported !== keychainEmail);
    const email = mismatch ? reported : keychainEmail;
    const slug = email ? accountSlug(email) : null;
    // A mismatched item holds another account's credential: matching it to a row would copy
    // one account's token into another account's saved copy, so nothing is aligned until the
    // two reports agree again.
    let saved = mismatch ? null : findSavedAccount(this.state, { slug, stamp });
    let syncWarning = null;
    if (saved && saved.stamp !== stamp) {
      const synced = await this.syncSavedToken(saved.slug, item.value, stamp);
      if (gen !== this.readGen) return;
      if (!synced.ok) syncWarning = synced.error;
      saved = findSavedAccount(this.state, { slug: saved.slug, stamp });
    }
    this.active = {
      email: email ?? saved?.email ?? null,
      stamp,
      refreshable: Boolean(identity?.refreshable),
      expiry: identity?.expiry ?? null,
      slug: saved?.slug ?? slug,
      quota: quotaFor(saved),
      account,
      mismatch,
    };
    this.syncActiveEmail(this.active.email);
    if (mismatch) {
      this.message = {
        tone: "blocked",
        text: `agy is signed in as ${reported}, but keychain item "${account}" holds ${keychainEmail}, so switching is paused. Run \`agy logout\`, then \`agy login\`, then Refresh.`,
      };
    } else if (syncWarning) {
      this.message = {
        tone: "working",
        text: `Could not sync refreshed login backup: ${syncWarning}.`,
      };
    }
  }

  /** The line that tells the person how to sign in. Reads only; it never touches the window. */
  signInText(prefix = null) {
    const running = agyTerminals(terminals());
    const focus = focused();
    const target = running.find((terminal) => terminal.address === focus?.terminal) ?? running[0] ?? null;
    const lead = prefix ? `${prefix} ` : "";
    return target
      ? {
          tone: "working",
          text: `${lead}Signed out. Run /login in ${target.address} (or \`agy login\` in any shell), then press Save current account.`,
        }
      : {
          tone: "muted",
          text: `${lead}Signed out. Open a terminal, run /login in agy (or \`agy login\`), then press Save current account.`,
        };
  }

  /** The same line, and puts the person in front of an agy screen. Only a click may open a tab. */
  signInHelp(prefix = null) {
    const message = this.signInText(prefix);
    const running = agyTerminals(terminals());
    const focus = focused();
    const target = running.find((terminal) => terminal.address === focus?.terminal) ?? running[0] ?? null;
    if (target) {
      run("pane.focus", { terminal: target.address });
      return message;
    }
    if (spaces().some((space) => space.active)) {
      run("tab.new", { argv: ["agy"] });
      return {
        tone: "working",
        text: `${prefix ? `${prefix} ` : ""}Opened an agy tab. Run /login there, then press Save current account.`,
      };
    }
    return message;
  }

  /** Quota for the account signed in now, cached on its row together with the account that owns it. */
  async readUsage(gen = this.readGen) {
    if (!this.active) {
      // Signed out: `agy usage` has nothing to answer for and could ask for a login itself.
      this.usage = null;
      return;
    }
    const slugBefore = this.active?.slug ?? null;
    const emailBefore = this.active?.email ?? null;
    const mismatch = this.active?.mismatch === true;
    const usage = await probeUsage();
    if (gen !== this.readGen || slugBefore !== (this.active?.slug ?? null)) return;
    // Every reading belongs to whichever account agy is signed in as. While agy and the
    // keychain disagree that owner is unknown, so the number is shown but never stored.
    this.usage = { ...usage, email: usage.ok && !mismatch ? emailBefore : null };
    if (!usage.ok || !slugBefore || !emailBefore || mismatch) return;
    this.state = withQuota(this.state, slugBefore, emailBefore, usage);
    writeState(this.state);
    const saved = this.state.accounts.find((entry) => entry.slug === slugBefore);
    if (saved) this.active = { ...this.active, quota: quotaFor(saved) };
  }

  retryOnce(ctx) {
    const gen = ++this.readGen;
    ctx.spawn(async (later) => {
      try {
        if (this.busy || gen !== this.readGen) return;
        await this.readActive(gen);
        if (this.busy || gen !== this.readGen) return;
        await this.readUsage(gen);
      } catch (error) {
        if (!this.busy && gen === this.readGen) {
          this.message = { tone: "blocked", text: String(error?.message ?? error) };
        }
      } finally {
        later.notify();
      }
    });
  }

  refresh(ctx) {
    if (this.busy) return;
    const gen = ++this.readGen;
    this.busy = "refresh";
    this.message = null;
    ctx.notify();
    ctx.spawn(async (later) => {
      try {
        await this.readActive(gen);
        await this.readUsage(gen);
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  /** Saves the live login under its own keychain service, and reports what happened. */
  async saveCurrent() {
    const account = this.liveAccount ?? (await resolveLiveAccount());
    this.liveAccount = account;
    const live = await readItem(LIVE_SERVICE, account);
    if (!live.ok || !live.value) {
      this.message = { tone: "blocked", text: live.ok ? "agy has no login to save." : live.error };
      return;
    }
    if (!isPlainCredentialValue(live.value)) {
      this.message = { tone: "blocked", text: "That login format can't be stored safely." };
      return;
    }
    const identity = credentialIdentity(live.value);
    const email = identity?.email ?? null;
    if (!email) {
      this.message = { tone: "blocked", text: "agy's login does not name an account." };
      return;
    }
    const slug = accountSlug(email);
    const written = await writeItem(savedService(slug), live.value);
    if (!written.ok) {
      this.message = { tone: "blocked", text: written.error };
      return;
    }
    const check = await readItem(savedService(slug));
    if (!check.ok || !same(check.value, live.value)) {
      this.message = { tone: "blocked", text: "The saved copy did not read back the same." };
      return;
    }
    const stamp = credentialStamp(live.value);
    const existing = this.state.accounts.find((entry) => entry.slug === slug);
    this.state = withActiveEmail(
      withAccount(this.state, {
        slug,
        email,
        stamp,
        savedAt: existing?.savedAt ?? Date.now(),
        quota:
          this.usage?.ok && this.usage.email === email
            ? { at: this.usage.at, buckets: this.usage.buckets, email }
            : existing?.quota?.email === email
              ? existing.quota
              : null,
      }),
      email,
    );
    writeState(this.state);
    this.active = { ...(this.active ?? {}), email, stamp, slug, refreshable: Boolean(identity?.refreshable), account };
    this.message = { tone: "done", text: `Saved ${email}.` };
    notify({ title: "Antigravity account saved", body: email, level: "success" });
  }

  save(ctx) {
    if (this.busy) return;
    this.readGen += 1;
    this.busy = "save";
    this.message = null;
    ctx.notify();
    ctx.spawn(async (later) => {
      const gen = this.readGen;
      try {
        await this.saveCurrent();
        // Re-read so the saved row, the live login and the quota owner agree after a save.
        if (this.message?.tone !== "blocked") {
          await this.readActive(gen);
          await this.readUsage(gen);
        }
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  /** Moves the machine's agy login to a saved account, putting the old one back if the write misses. */
  use(account, ctx) {
    if (this.busy || this.initInFlight) return;
    const gen = ++this.readGen;
    this.busy = `use-${account.slug}`;
    this.message = null;
    ctx.notify();
    ctx.spawn(async (later) => {
      try {
        if (this.active?.mismatch) {
          this.message = {
            tone: "blocked",
            text: `agy and keychain item "${this.liveAccount}" disagree about the signed-in account, so a switch could write to the wrong item. Run \`agy logout\`, \`agy login\`, then Refresh.`,
          };
          return;
        }
        const target = await readItem(savedService(account.slug));
        if (!target.ok) {
          this.message = { tone: "blocked", text: target.error };
          return;
        }
        if (!target.value) {
          this.message = {
            tone: "blocked",
            text: `${account.email ?? account.slug} is no longer in the keychain. Forget it and save it again.`,
          };
          return;
        }
        const liveAccountName = this.liveAccount ?? (await resolveLiveAccount());
        this.liveAccount = liveAccountName;
        const live = await readItem(LIVE_SERVICE, liveAccountName);
        if (!live.ok || (!live.missing && !isPlainCredentialValue(live.value))) {
          this.message = { tone: "blocked", text: "Could not safely read the current login from the keychain. Switch cancelled." };
          return;
        }
        const previous = live.value;
        const liveIdentity = previous ? credentialIdentity(previous) : null;
        const liveStamp = previous ? credentialStamp(previous) : null;
        const liveSlug = liveIdentity?.email ? accountSlug(liveIdentity.email) : null;
        if (same(previous, target.value)) {
          this.message = { tone: "done", text: `${account.email ?? account.slug} is already signed in.` };
          return;
        }
        if (liveSlug && liveSlug === account.slug) {
          const synced = await this.syncSavedToken(account.slug, previous, liveStamp);
          await this.readActive(gen);
          const name = account.email ?? account.slug;
          this.message = synced.ok
            ? { tone: "done", text: `${name} is already signed in (refreshed backup synced).` }
            : {
                tone: "working",
                text: `${name} is already signed in; its saved backup could not be refreshed: ${synced.error}.`,
              };
          return;
        }
        if (previous && liveSlug) {
          const outgoing = findSavedAccount(this.state, { slug: liveSlug, stamp: liveStamp });
          if (outgoing && outgoing.stamp !== liveStamp) {
            const backedUp = await this.syncSavedToken(outgoing.slug, previous, liveStamp);
            if (!backedUp.ok) {
              this.message = {
                tone: "blocked",
                text: `Could not back up the refreshed login for ${outgoing.email ?? outgoing.slug}: ${backedUp.error}. Switch cancelled.`,
              };
              return;
            }
          }
        }
        const written = await writeItem(LIVE_SERVICE, target.value, liveAccountName);
        if (!written.ok) {
          this.message = { tone: "blocked", text: written.error };
          return;
        }
        const check = await readItem(LIVE_SERVICE, liveAccountName);
        if (!check.ok || !same(check.value, target.value)) {
          const restored = live.missing
            ? await deleteItem(LIVE_SERVICE, liveAccountName)
            : await writeItem(LIVE_SERVICE, previous, liveAccountName);
          this.message = {
            tone: "blocked",
            text: restored.ok
              ? (live.missing ? "The login did not switch; you are still signed out." : "The login did not switch; the previous account was put back.")
              : "The login did not switch, and the previous login state could not be restored. Sign in with agy again.",
          };
          return;
        }
        const identity = credentialIdentity(target.value);
        this.active = {
          email: account.email ?? identity?.email ?? null,
          stamp: account.stamp ?? credentialStamp(target.value),
          refreshable: Boolean(identity?.refreshable),
          expiry: identity?.expiry ?? null,
          slug: account.slug,
          quota: quotaFor(account),
          account: liveAccountName,
          mismatch: false,
        };
        this.syncActiveEmail(this.active.email);
        setShared("usage-limits.refresh", Date.now());
        this.staleSessions = new Set(agyTerminals(terminals()).map((t) => t.address));
        this.message = {
          tone: "done",
          text: `agy signs in as ${account.email ?? account.slug} now. Restart running sessions to move them.`,
        };
        notify({ title: "Antigravity account switched", body: account.email ?? account.slug, level: "success" });
        await this.readUsage(gen);
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  /** Polls `agy login --status` so the panel never claims a sign-out before agy agrees. */
  async waitSignedOut(pause, limitMs = SIGN_OUT_TIMEOUT_MS) {
    let waited = 0;
    while (waited < limitMs) {
      const status = await loginStatus();
      if (status.ok && !status.signedIn) return true;
      if (!status.ok) return false;
      await pause(SIGN_OUT_POLL_MS);
      waited += SIGN_OUT_POLL_MS;
    }
    return false;
  }

  /** Saves the live login, signs agy out of it, and hands the terminal back for `/login`. */
  addAccount(ctx) {
    if (this.busy || this.initInFlight) return;
    this.readGen += 1;
    this.busy = "add";
    this.message = null;
    ctx.notify();
    ctx.spawn(async (later) => {
      const pause = (ms) => new Promise((done) => later.timer.after(ms, () => done()));
      try {
        // Signed out: nothing to save or sign out of, only a terminal to sign in from.
        if (!this.active) {
          this.message = this.signInHelp();
          return;
        }
        // The account being left is saved first: signing out would otherwise lose it.
        await this.saveCurrent();
        if (this.message?.tone === "blocked") return;
        const running = agyTerminals(terminals());
        const focus = focused();
        const target = running.find((terminal) => terminal.address === focus?.terminal) ?? running[0] ?? null;
        if (!target) {
          const hasSpace = spaces().some((space) => space.active);
          if (hasSpace) {
            run("tab.new", { argv: ["agy"] });
            this.message = {
              tone: "working",
              text: "Opened a new agy tab. Run /logout, then /login with the other account, then press Save current account.",
            };
          } else {
            this.message = {
              tone: "working",
              text: "No agy terminal is running. Start agy in a tab, then press Add account again.",
            };
          }
          return;
        }
        run("pane.focus", { terminal: target.address });
        const typed = await sendCommand(target.address, LOGOUT_COMMAND);
        if (!typed) {
          this.message = { tone: "blocked", text: `${target.address} did not accept the sign-out command.` };
          return;
        }
        const signedOut = await this.waitSignedOut(pause);
        await this.readActive();
        this.message = signedOut || !this.active
          ? {
              tone: "muted",
              text: "Signed out. Run `/login` in that terminal (or `agy login`), choose the other account, then press Save current account.",
            }
          : { tone: "working", text: "agy is still signed in — confirm sign-out there, then run `/login`." };
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  forget(account, ctx) {
    if (this.busy) return;
    this.busy = `forget-${account.slug}`;
    ctx.notify();
    ctx.spawn(async (later) => {
      try {
        const removed = await deleteItem(savedService(account.slug));
        if (!removed.ok) {
          this.message = { tone: "blocked", text: removed.error };
          return;
        }
        this.state = withoutAccount(this.state, account.slug);
        writeState(this.state);
        this.message = {
          tone: "muted",
          text: `Forgot ${account.email ?? account.slug}. The live login is untouched.`,
        };
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  /** Waits for `agy` to drop back to its shell before re-launching, so nothing is typed into chat. */
  async restartOne(session, pause) {
    const before = await getTerminalInfo(session.address);
    if (!before || before.state !== "live") {
      return { ok: false, error: `${session.address} is no longer running.` };
    }
    if (isRootAgy(before)) {
      return {
        ok: false,
        error: `${session.address} runs agy directly without a shell; restart it manually so the pane stays open.`,
      };
    }
    const command = foregroundCommand(before, { cont: this.restartContinue });
    if (isAgyForeground(before)) {
      const current = terminals().find((terminal) => terminal.address === session.address);
      if (!current || current.status === "working") {
        return { ok: false, error: "Wait until the agy session is idle before restarting." };
      }
      const sentKey = await pressKey(session.address, "ctrl+c");
      if (!sentKey) return { ok: false, error: `${session.address} did not accept ctrl+c.` };
      let elapsed = 0;
      let sentSecond = false;
      let latest = before;
      while (elapsed < EXIT_TIMEOUT_MS) {
        await pause(EXIT_POLL_MS);
        elapsed += EXIT_POLL_MS;
        latest = await getTerminalInfo(session.address);
        if (!latest || latest.state !== "live") {
          return { ok: false, error: `${session.address} closed instead of returning to its shell.` };
        }
        if (!isAgyForeground(latest)) break;
        if (!sentSecond && elapsed >= SECOND_CTRL_C_AFTER_MS) {
          const current = terminals().find((terminal) => terminal.address === session.address);
          if (!current || current.status === "working") {
            return { ok: false, error: "The agy session is no longer safe to interrupt. Wait until it is idle." };
          }
          sentSecond = true;
          await pressKey(session.address, "ctrl+c");
        }
      }
      if (isAgyForeground(latest)) {
        return {
          ok: false,
          error: `${session.address} did not exit to shell; restart aborted so nothing was typed into chat.`,
        };
      }
    }
    const launched = await sendCommand(session.address, command);
    if (!launched) return { ok: false, error: `${session.address} did not accept the restart command.` };
    this.staleSessions.delete(session.address);
    return { ok: true, command };
  }

  /** Interrupts the agent in a terminal, verifies it exited to its shell, and starts it again. */
  restart(session, ctx) {
    if (this.busy) return;
    this.busy = `restart-${session.address}`;
    this.message = null;
    ctx.notify();
    ctx.spawn(async (later) => {
      const pause = (ms) => new Promise((done) => later.timer.after(ms, () => done()));
      try {
        const result = await this.restartOne(session, pause);
        this.message = result.ok
          ? { tone: "muted", text: `Restarted \`${result.command}\` in ${session.address}.` }
          : { tone: "blocked", text: result.error };
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  restartAll(ctx) {
    if (this.busy) return;
    const allTargets = agyTerminals(terminals());
    if (!allTargets.length) return;
    const targets = allTargets
      .filter((terminal) => terminal.status !== "working")
      .map((terminal) => ({ address: terminal.address, command: terminalCommand(terminal) }));
    const skippedWorking = allTargets.length - targets.length;
    if (!targets.length) {
      this.message = {
        tone: "working",
        text: `Skipped ${skippedWorking} working agy session(s). Wait until idle before restarting.`,
      };
      ctx.notify();
      return;
    }
    this.busy = "restart-all";
    this.message = null;
    ctx.notify();
    ctx.spawn(async (later) => {
      const pause = (ms) => new Promise((done) => later.timer.after(ms, () => done()));
      try {
        let okCount = 0;
        const errors = [];
        for (const session of targets) {
          const result = await this.restartOne(session, pause);
          if (result.ok) okCount += 1;
          else errors.push(`${session.address}: ${result.error}`);
        }
        const skippedNote = skippedWorking ? ` (${skippedWorking} working skipped)` : "";
        this.message = errors.length
          ? { tone: "blocked", text: `Restarted ${okCount}/${targets.length}${skippedNote}. Failed: ${errors.join("; ")}` }
          : { tone: "muted", text: `Restarted ${okCount} agy session(s) on the active account${skippedNote}.` };
      } catch (error) {
        this.message = { tone: "blocked", text: String(error?.message ?? error) };
      } finally {
        this.busy = null;
        later.notify();
      }
    });
  }

  toggleContinue(ctx) {
    this.restartContinue = !this.restartContinue;
    ctx.notify();
  }

  render() {
    const t = theme();
    const sessions = agyTerminals(terminals()).map((terminal) => ({
      address: terminal.address,
      command: terminalCommand(terminal),
      status: terminal.status ?? null,
      stale: this.staleSessions.has(terminal.address),
    }));
    const activeEntry = this.active?.slug
      ? this.state.accounts.find((entry) => entry.slug === this.active.slug) ?? null
      : null;
    const model = {
      supported: this.supported,
      busy: this.busy,
      initInFlight: this.initInFlight,
      message: this.message,
      active: this.active ? { ...this.active, quota: (activeEntry ? quotaFor(activeEntry) : null) ?? this.active.quota } : null,
      usage: this.usage,
      accounts: this.state.accounts.map((entry) => ({ ...entry, quota: quotaFor(entry) })),
      signedOut: !this.active && !this.initInFlight && !this.busy,
      sessions,
      sessionsStale: sessions.some((session) => session.stale),
      anyWorking: sessions.some((session) => session.status === "working"),
      restartContinue: this.restartContinue,
      activeUnsaved: Boolean(
        this.active &&
          !findSavedAccount(this.state, { slug: this.active.slug, stamp: this.active.stamp }),
      ),
      overlay: props()?.overlay ?? null,
      now: Date.now(),
    };
    const act = {
      refresh: (clickCx) => this.refresh(clickCx),
      save: (clickCx) => this.save(clickCx),
      addAccount: (clickCx) => this.addAccount(clickCx),
      use: (account, clickCx) => this.use(account, clickCx),
      forget: (account, clickCx) => this.forget(account, clickCx),
      restart: (session, clickCx) => this.restart(session, clickCx),
      restartAll: (clickCx) => this.restartAll(clickCx),
      toggleContinue: (clickCx) => this.toggleContinue(clickCx),
      close: () => {
        if (model.overlay) closeOverlay(model.overlay);
      },
    };
    return accountsPanel(model, t, act);
  }
}
