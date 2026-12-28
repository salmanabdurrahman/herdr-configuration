export function nextState(prev, report, installed, accountEmail = null) {
  const sameAccount = !accountEmail || !prev?.accountEmail || prev.accountEmail === accountEmail;
  const lastGood = sameAccount ? (prev?.lastGood ?? null) : null;
  const owner = accountEmail ? { accountEmail } : {};
  if (!installed) return { report: null, lastGood, installed: false, ...owner };
  if (report.status === "ok") return { report, lastGood: report, installed: true, ...owner };
  const { fallback } = report;
  const fallbackIsFresher = fallback && fallback.observedAt != null && (!lastGood || fallback.observedAt > lastGood.observedAt);
  return { report, lastGood: fallbackIsFresher ? fallback : lastGood, installed: true, ...owner };
}
