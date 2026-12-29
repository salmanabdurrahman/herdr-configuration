/** Quota left, without rounding a partial reading to either endpoint. */
export function percentLeft(fraction) {
  if (!Number.isFinite(fraction)) return "—";
  const left = Math.max(0, Math.min(1, fraction)) * 100;
  if (left === 0) return "Limit reached";
  if (left === 100) return "100% left";
  return left < 1 ? "<1% left" : `${Math.min(99, Math.floor(left + 1e-9))}% left`;
}

/** "6d 20h", "1h 1m", "4m" — how long until a bucket refills. */
export function untilReset(reset, now = Date.now()) {
  if (!reset) return "";
  const then = Date.parse(reset);
  if (!Number.isFinite(then)) return "";
  const minutes = Math.floor((then - now) / 60_000);
  if (then <= now) return "now";
  if (minutes === 0) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** "just now", "12m ago", "3h ago". */
export function sinceLabel(at, now = Date.now()) {
  if (!at) return "never";
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** The two buckets worth showing in a row, weekly first. */
export function quotaSummary(buckets) {
  const list = Array.isArray(buckets) ? buckets : [];
  const weekly = list.find((bucket) => bucket.window === "weekly") ?? list.find((bucket) => /weekly/i.test(bucket.id ?? ""));
  const rolling =
    list.find((bucket) => bucket.window === "5h") ?? list.find((bucket) => /5h|five/i.test(`${bucket.id ?? ""} ${bucket.label}`));
  return { weekly: weekly ?? null, rolling: rolling ?? null, other: list.filter((bucket) => bucket !== weekly && bucket !== rolling) };
}

/** Where a row's color comes from, so a nearly spent bucket reads before its number does. */
export function quotaTone(fraction) {
  if (!Number.isFinite(fraction)) return "muted";
  if (fraction <= 0.10) return "blocked";
  if (fraction <= 0.30) return "warning";
  return "muted";
}

/** First letters of an email, for the avatar square. */
export function initials(email) {
  const name = String(email ?? "").split("@")[0] ?? "";
  const parts = name.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return (letters || "?").toUpperCase();
}
