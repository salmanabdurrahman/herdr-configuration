// The panel: the live account, the saved ones, and the sessions still holding the old login.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { initials, percentLeft, quotaSummary, quotaTone, sinceLabel, untilReset } from "../lib/quota.js";

function toneColor(t, tone) {
  if (tone === "blocked") return t.blocked;
  if (tone === "working") return t.blocked;
  if (tone === "done") return t.done;
  if (tone === "foreground") return t.foreground;
  if (tone === "dim") return t.dim;
  return t.muted;
}

function button({ id, label, on, t, tone = "foreground", primary = false, disabled = false, hoverBg }) {
  let el = h_flex()
    .id(id)
    .items_center()
    .justify_center()
    .px(10)
    .py(4)
    .rounded(6)
    .bg(primary ? t.solid : t.raised)
    .text_size(12)
    .text_color(primary ? t.solid_foreground : toneColor(t, tone))
    .child(div().child(label));
  if (disabled) return el.opacity(0.45);
  el = el.cursor_pointer().hover((style) => primary ? style.opacity(0.85) : style.bg(hoverBg ?? t.hover));
  return on ? el.on_click((_e, clickCx) => { clickCx.stop_propagation(); on(clickCx); }) : el;
}

function quotaRows(buckets, now, t) {
  const { weekly, rolling, other } = quotaSummary(buckets);
  const primary = [rolling, weekly].filter(Boolean);
  const shown = primary.length ? primary : other;
  return v_flex().min_w(0).gap(2).text_color(t.muted)
    .when(!shown.length, (el) => el.child(div().text_color(t.dim).child("No reading yet")))
    .children(shown.map((bucket) => {
      const tone = quotaTone(bucket.remaining);
      const color = tone === "blocked" ? (t.ansi1 ?? t.blocked)
        : tone === "warning" ? (t.ansi3 ?? t.done) : t.foreground;
      const left = untilReset(bucket.reset, now);
      const label = bucket.window === "weekly" ? "Weekly" : bucket.window === "5h" ? "5h" : bucket.label ?? "Quota";
      return h_flex().gap(5).items_center().flex_wrap()
        .child(div().child(label))
        .child(div().text_color(Number.isFinite(bucket.remaining) ? color : t.dim).child(percentLeft(bucket.remaining)))
        .when(Boolean(left), (el) => el.child(div().text_color(t.dim).child(left === "now" ? "reset due" : `resets in ${left}`)));
    }));
}

function header(model, t, act) {
  return h_flex()
    .flex_none()
    .items_center()
    .justify_between()
    .w_full()
    .gap(8)
    .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Antigravity accounts"))
    .child(
      h_flex()
        .items_center()
        .gap(6)
        .child(
          button({
            id: "refresh",
            label: model.busy === "refresh" ? "Checking…" : "Refresh",
            on: act.refresh,
            t,
            disabled: Boolean(model.busy),
          }),
        )
        .when(Boolean(model.overlay), (row) =>
          row.child(button({ id: "close", label: "Done", on: act.close, t, primary: true })),
        ),
    );
}

function activeCard(model, t) {
  const active = model.active;
  const usage = model.usage;
  const buckets = usage?.ok ? usage.buckets : active?.quota?.buckets ?? null;
  const updated = model.busy === "refresh" ? "Refreshing…"
    : usage?.ok ? `Updated ${sinceLabel(usage.at, model.now)}`
    : active?.quota?.at ? `Cached · ${sinceLabel(active.quota.at, model.now)}` : "";
  return v_flex()
    .flex_none()
    .w_full()
    .gap(4)
    .p(10)
    .rounded(8)
    .bg(t.raised)
    .border(1)
    .border_color(t.border)
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .w_full()
        .child(div().text_size(11).text_color(t.muted).child("SIGNED IN"))
        .child(div().text_size(11).text_color(t.muted).child(updated)),
    )
    .child(
      div()
        .text_size(13)
        .font_semibold()
        .text_color(t.foreground)
        .truncate()
        .child(active?.email ?? (model.supported ? (model.signedOut ? "signed out" : "reading agy's login…") : "macOS keychain only")),
    )
    .child(quotaRows(buckets, model.now, t).text_size(12))
    .when(Boolean(active?.account), (card) =>
      card.child(div().text_size(11).text_color(t.dim).child(`keychain: gemini / ${active.account}`)),
    )
    .when(Boolean(usage && !usage.ok), (card) =>
      card.child(div().text_size(11).text_color(t.blocked).child(usage.error ?? "quota unavailable")),
    )
    .when(Boolean(active && !active.refreshable), (card) =>
      card
        .child(div().text_size(11).text_color(t.blocked).child("This login has no refresh token; it expires when the token does.")),
    );
}

function accountRow(account, model, t, act) {
  const active = Boolean(model.active?.slug && model.active.slug === account.slug);
  const buckets = account.quota?.buckets ?? [];
  let row = h_flex()
    .id(`account-${account.slug}`)
    .flex_none()
    .items_center()
    .gap(10)
    .p(8)
    .w_full()
    .rounded(8)
    .bg(active ? t.selected : t.raised)
    .border(1)
    .border_color(active ? t.accent : t.border);
  return row
    .child(
      h_flex()
        .items_center()
        .justify_center()
        .w(24)
        .h(24)
        .rounded(6)
        .bg(active ? t.accent : t.raised)
        .text_size(11)
        .font_semibold()
        .text_color(active ? t.accent_foreground : t.muted)
        .child(initials(account.email)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(13).text_color(t.foreground).truncate().child(account.email ?? account.slug))
        .child(quotaRows(buckets, model.now, t).text_size(11))
        .when(Boolean(account.quota?.at), (el) => el.child(div().text_size(11).text_color(t.dim).child(`seen ${sinceLabel(account.quota.at, model.now)}`))),
    )
    .child(
      h_flex()
        .items_center()
        .gap(6)
        .child(
          active
            ? div().text_size(11).text_color(t.accent).px(8).child("active")
            : button({
                id: `use-${account.slug}`,
                label: model.busy === `use-${account.slug}` ? "Switching…" : "Use",
                on: (clickCx) => act.use(account, clickCx),
                t,
                disabled: Boolean(model.busy) || Boolean(model.initInFlight),
              }),
        )
        .child(
          button({
            id: `forget-${account.slug}`,
            label: "Forget",
            on: (clickCx) => act.forget(account, clickCx),
            t,
            tone: "muted",
            disabled: Boolean(model.busy),
          }),
        ),
    );
}

function sessionsBlock(model, t, act) {
  if (!model.sessions.length) return null;
  const staleCount = model.sessions.filter((session) => session.stale).length;
  const headline = model.sessionsStale
    ? `${staleCount} agy session(s) still hold the old account. Restart to move.`
    : `${model.sessions.length} agy session(s) running.`;
  return v_flex()
    .flex_none()
    .w_full()
    .gap(5)
    .p(8)
    .rounded(8)
    .bg(t.raised)
    .border(1)
    .border_color(model.sessionsStale ? t.working : t.border)
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .w_full()
        .gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(model.sessionsStale ? t.blocked : t.muted).child(headline))
        .child(
          h_flex()
            .items_center()
            .gap(6)
            .child(
              button({
                id: "toggle-continue",
                label: model.restartContinue ? "Resume: on" : "Resume: off",
                on: act.toggleContinue,
                t,
                tone: model.restartContinue ? "foreground" : "dim",
                disabled: Boolean(model.busy) || Boolean(model.initInFlight),
              }),
            )
            .when(model.sessions.length > 1, (row) =>
              row.child(
                button({
                  id: "restart-all",
                  label: model.busy === "restart-all" ? "Restarting…" : "Restart all",
                  on: act.restartAll,
                  t,
                  disabled: Boolean(model.busy) || Boolean(model.initInFlight),
                }),
              ),
            ),
        ),
    )
    .when(Boolean(model.anyWorking), (block) =>
      block.child(
        div()
          .text_size(11)
          .text_color(t.blocked)
          .child("A session is working right now — wait until idle before restarting or switching."),
      ),
    )
    .children(
      model.sessions.map((session) => {
        const tag = session.status ? ` · ${session.status}` : "";
        return h_flex()
          .items_center()
          .justify_between()
          .w_full()
          .gap(8)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_size(11)
              .text_color(session.stale ? t.blocked : t.muted)
              .truncate()
              .child(`${session.address}  ${session.command}${tag}`),
          )
          .child(
            button({
              id: `restart-${session.address}`,
              label: model.busy === `restart-${session.address}` ? "Restarting…" : "Restart",
              on: (clickCx) => act.restart(session, clickCx),
              t,
              disabled: Boolean(model.busy) || session.status === "working",
            }),
          );
      }),
    );
}

function emptyState(model, t) {
  if (model.accounts.length) return null;
  return div()
    .w_full()
    .p(8)
    .text_size(12)
    .text_color(t.muted)
    .child(
      "No saved accounts yet. Save the account agy is signed in to now, sign in to another one with agy, and save that too — switching then costs a click.",
    );
}

function footer(model, t, act) {
  const message = model.message;
  return v_flex()
    .flex_none()
    .w_full()
    .gap(6)
    .child(
      h_flex()
        .items_center()
        .justify_between()
        .w_full()
        .gap(8)
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(11)
            .text_color(t.muted)
            .child(`${model.accounts.length} saved · one agy login at a time`),
        )
        .child(
          h_flex()
            .items_center()
            .gap(6)
            .child(
              button({
                id: "add-account",
                label: model.busy === "add" ? "Signing out…" : "Add account",
                on: act.addAccount,
                t,
                disabled: Boolean(model.busy) || !model.supported,
              }),
            )
            .child(
              button({
                id: "save-current",
                label: model.busy === "save" ? "Saving…" : "Save current account",
                on: act.save,
                t,
                primary: true,
                disabled: Boolean(model.busy) || !model.active,
              }),
            ),
        ),
    )
    .when(Boolean(model.activeUnsaved), (block) =>
      block.child(
        div()
          .text_size(11)
          .text_color(t.blocked)
          .child("This agy login is not saved yet — press Save current account."),
      ),
    )
    .when(Boolean(message), (block) =>
      block.child(div().text_size(11).text_color(toneColor(t, message?.tone)).child(message?.text ?? "")),
    );
}

/** The whole panel. `model` carries every value; nothing is read from the host here. */
export function accountsPanel(model, t, act) {
  const rows = model.accounts.map((account) => accountRow(account, model, t, act));
  const empty = emptyState(model, t);
  const sessions = sessionsBlock(model, t, act);
  const saved = v_flex()
    .flex_none()
    .w_full()
    .gap(6)
    .child(div().text_size(11).text_color(t.muted).child("SAVED"))
    .children(rows);
  const body = [activeCard(model, t)];
  if (sessions) body.push(sessions);
  body.push(empty ? saved.child(empty) : saved);
  return v_flex()
    .size_full()
    .min_h(0)
    .gap(10)
    .p(14)
    .bg(t.popover)
    .text_size(13)
    .child(header(model, t, act))
    .child(v_flex().id("accounts-body").flex_1().min_h(0).gap(10).overflow_y_scrollbar().children(body))
    .child(footer(model, t, act));
}
