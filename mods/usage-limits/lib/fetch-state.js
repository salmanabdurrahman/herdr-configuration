import { nextState } from "./state.js";
import { errorReport } from "./report.js";

export const NOT_FOUND_EXIT_CODE = 127;
export const NEVER_FETCHED = { report: null, lastGood: null, installed: null };

const isSpend = (p) => p.kind === "spend";
const messageOf = (error) => String(error?.message ?? error);

export function fetchedState(prev, p, result, now, accountEmail = null) {
  if (result.code === NOT_FOUND_EXIT_CODE) return nextState(prev, null, false, accountEmail);
  if (isSpend(p) && result.code !== 0) return nextState(prev, errorReport(p.helper, `Couldn't count ${p.name} tokens`, now), true, accountEmail);
  return nextState(prev, p.parse(result.stdout, now), true, accountEmail);
}

export function crashedState(prev, p, error, now, accountEmail = null) {
  const report = errorReport(p.helper, messageOf(error), now);
  if (isSpend(p)) return nextState(prev, report, true, accountEmail);
  const sameAccount = !accountEmail || !prev?.accountEmail || prev.accountEmail === accountEmail;
  return {
    ...prev,
    report,
    lastGood: sameAccount ? (prev?.lastGood ?? null) : null,
    ...(accountEmail ? { accountEmail } : {}),
  };
}
