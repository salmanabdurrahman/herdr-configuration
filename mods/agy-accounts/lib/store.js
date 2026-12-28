// What this mod remembers between sessions. Only account identity and quota are kept here:
// the credentials themselves stay in the keychain and are never written to shared state.
import { shared, setShared } from "herdr";

export const KEY = "agy-accounts.v1";

const text = (value) => (typeof value === "string" ? value : null);
const number = (value) => (Number.isFinite(value) ? value : null);

function cleanAccount(raw) {
  if (!raw || typeof raw !== "object") return null;
  const slug = text(raw.slug);
  if (!slug) return null;
  const quota = raw.quota && typeof raw.quota === "object" ? raw.quota : null;
  return {
    slug,
    email: text(raw.email),
    stamp: text(raw.stamp),
    savedAt: number(raw.savedAt) ?? 0,
    quota: quota && Array.isArray(quota.buckets)
      ? { at: number(quota.at) ?? 0, buckets: quota.buckets, email: text(quota.email) }
      : null,
  };
}

/** The stored state, always shaped. */
export function readState() {
  const raw = shared(KEY);
  const accounts = Array.isArray(raw?.accounts) ? raw.accounts.map(cleanAccount).filter(Boolean) : [];
  return { accounts, activeEmail: text(raw?.activeEmail) };
}

export function writeState(state) {
  setShared(KEY, { accounts: state.accounts, activeEmail: state.activeEmail ?? null });
}

export function withActiveEmail(state, email) {
  const next = text(email);
  return state.activeEmail === next ? state : { ...state, activeEmail: next };
}

/** Adds or replaces one saved account, keeping the rest as they were. */
export function withAccount(state, account) {
  const others = state.accounts.filter((entry) => entry.slug !== account.slug);
  return { ...state, accounts: [...others, account].sort((a, b) => a.savedAt - b.savedAt) };
}

export function withoutAccount(state, slug) {
  return { ...state, accounts: state.accounts.filter((entry) => entry.slug !== slug) };
}

/** Finds a saved account by stable slug first, falling back to credential stamp. */
export function findSavedAccount(state, { slug = null, stamp = null } = {}) {
  if (slug) {
    const bySlug = state.accounts.find((entry) => entry.slug === slug);
    if (bySlug) return bySlug;
  }
  return stamp ? state.accounts.find((entry) => entry.stamp === stamp) ?? null : null;
}

/** Updates the stored credential stamp after a live token refresh. */
export function withStamp(state, slug, stamp) {
  return {
    ...state,
    accounts: state.accounts.map((entry) => (entry.slug === slug ? { ...entry, stamp } : entry)),
  };
}

/** A row's quota is only its own: readings taken before the owner was recorded are dropped,
 *  because a stale keychain item used to stamp another account's numbers onto this row. */
export function quotaFor(account) {
  const quota = account?.quota;
  if (!quota || !quota.at || !Array.isArray(quota.buckets) || !quota.buckets.length) return null;
  if (!quota.email) return null;
  if (account.email && quota.email !== account.email) return null;
  return quota;
}

/** The same cached quota, refreshed, so a row shows what it last read while active.
 *  `email` names the account the reading came from; a row never shows another's numbers. */
export function withQuota(state, slug, email, usage) {
  if (!usage?.ok || !email) return state;
  return {
    ...state,
    accounts: state.accounts.map((entry) =>
      entry.slug === slug && entry.email === email
        ? { ...entry, quota: { at: usage.at, buckets: usage.buckets, email } }
        : entry,
    ),
  };
}
