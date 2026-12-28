import { nextState } from "./state.js";
import { errorReport } from "./report.js";

export const NOT_FOUND_EXIT_CODE = 127;
export const NEVER_FETCHED = { report: null, lastGood: null, installed: null };

const isSpend = (p) => p.kind === "spend";
const messageOf = (error) => String(error?.message ?? error);

export function fetchedState(prev, p, result, now, accountEmail = null) {
  const prior = p.id === "agy" ? null : prev;
  if (result.code === NOT_FOUND_EXIT_CODE) return nextState(prior, null, false, accountEmail);
  if (isSpend(p) && result.code !== 0) return nextState(prior, errorReport(p.helper, `Couldn't count ${p.name} tokens`, now), true, accountEmail);
  const report = p.parse(result.stdout, now);
  // The AGY helper does not verify ownership. Show successful live results only.
  if (p.id === "agy") return { report, lastGood: null, installed: true, ...(accountEmail ? { accountEmail } : {}) };
  return nextState(prior, report, true, accountEmail);
}

export function crashedState(prev, p, error, now, accountEmail = null) {
  const report = errorReport(p.helper, messageOf(error), now);
  if (isSpend(p)) return nextState(prev, report, true, accountEmail);
  return {
    report,
    installed: prev.installed,
    lastGood: p.id === "agy" ? null : (prev.lastGood ?? null),
    ...(accountEmail ? { accountEmail } : {}),
  };
}
