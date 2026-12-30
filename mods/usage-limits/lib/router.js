import { cardModel } from "./view.js";
import { makeWindow, okReport, toEpoch, unavailableReport } from "./report.js";
import { PROVIDERS } from "../providers/index.js";

const LABELS = {
  session: "5-hour", weekly: "Weekly", monthly: "Monthly", "5-hour": "5-hour",
  review_session: "Review (5h)", review_weekly: "Review (Weekly)",
  spark_session: "Spark (5h)", spark_weekly: "Spark (Weekly)",
  gemini_session: "Gemini (5h)", gemini_weekly: "Gemini (Weekly)",
  gemini_argon_session: "Gemini 4 Argon (5h)", gemini_argon_weekly: "Gemini 4 Argon (Weekly)",
  claude_gpt_session: "Claude & GPT (5h)", claude_gpt_weekly: "Claude & GPT (Weekly)",
  "gemini-3.1-flash-image": "Gemini 3.1 Flash Image",
};
const number = (n) => typeof n === "number" && Number.isFinite(n);

function quotaWindow(id, raw) {
  if (!raw || raw.unlimited === true) return null;
  const { total, remaining, remainingPercentage, used } = raw;
  const ratio = number(remainingPercentage) ? remainingPercentage
    : number(total) && total > 0 && number(remaining) ? remaining / total * 100
    : number(total) && total > 0 && number(used) ? (1 - used / total) * 100 : null;
  if (ratio == null || ratio < 0 || ratio > 100) return null;
  const key = id.toLowerCase();
  const label = Object.hasOwn(LABELS, key) ? LABELS[key]
    : /^window_\d+$/.test(key) ? `Quota ${key.slice(7)}` : "Quota";
  const durationSec = key === "session" || key === "5-hour" ? 18000 : key === "weekly" ? 604800 : null;
  return makeWindow({ id, short: label, long: label, percent: 100 - ratio, resetsAt: toEpoch(raw.resetAt), durationSec });
}

const windowsFor = (account) => Object.entries(account.quotas ?? {}).map(([id, raw]) => quotaWindow(id, raw)).filter(Boolean);

export function mergeRouterQuota(previous, current) {
  const prior = new Map((previous?.accounts ?? []).filter((a) => a.key).map((a) => [a.key, a]));
  return { ...current, accounts: current.accounts.map((account) => {
    const saved = account.key && prior.get(account.key);
    if (!account.error || windowsFor(account).length || !saved || saved.provider !== account.provider || !windowsFor(saved).length) return account;
    return { ...account, quotas: saved.quotas, observedAt: saved.observedAt ?? previous.at,
      error: account.error ?? "No new quota reading" };
  }) };
}

export const visibleRouterAccounts = (router) => (router?.accounts ?? []).filter(({ provider }) =>
  provider !== "openai-compatible" && !provider.startsWith("openai-compatible-"));

const providerId = ({ provider }) => provider === "antigravity" ? "agy" : provider;

export function routerGroups(router, now, prefs, { error, refreshing } = {}) {
  const accountsByProvider = new Map();
  for (const account of visibleRouterAccounts(router)) {
    const id = providerId(account);
    if (!accountsByProvider.has(id)) accountsByProvider.set(id, []);
    accountsByProvider.get(id).push(account);
  }
  const orderedAccounts = [...accountsByProvider.values()].flatMap((accounts) => accounts.sort((a, b) => a.slot - b.slot));
  const providers = [], states = {};
  for (const account of orderedAccounts) {
    const provider = providerId(account);
    const known = PROVIDERS.find((p) => p.id === provider);
    const id = `router-${account.key ?? `${account.provider}-${account.slot}`}`;
    const name = `${known?.name ?? "9router connection"} · ${account.slot}`;
    providers.push({ id, name, icon: known?.icon ?? "mods/usage-limits/icons/gauge.svg", iconId: known?.id ?? "router" });
    const windows = windowsFor(account);
    const reading = windows.length ? okReport("9router", now, windows, null, account.observedAt ?? router.at) : null;
    const failed = error ?? account.error;
    states[id] = failed
      ? { refreshing, report: unavailableReport("9router", failed, now), lastGood: reading }
      : { refreshing, report: reading ?? unavailableReport("9router", Object.values(account.quotas ?? {}).some((window) => window?.unlimited === true)
          ? "Unlimited" : "Quota not available", now) };
  }
  const model = cardModel(states, now, providers, prefs);
  return model.groups.map((group) => ({ ...group, iconId: providers.find((p) => p.id === group.providerId)?.iconId }));
}
