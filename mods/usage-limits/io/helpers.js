import { appHome, exec } from "herdr";
import { runSh } from "./sh.js";
import { MOD } from "../lib/mod.js";

const SPEND_HELPER_DEADLINE_MS = 15 * 1000;
const helperPath = (helper) => `${appHome()}/mods/${MOD}/${helper}`;

export function runProviderHelper(p) {
  const args = [helperPath(p.helper), ...(p.args ?? [])];
  return p.kind === "spend" ? runSh(args, { timeout: SPEND_HELPER_DEADLINE_MS }) : runSh(args);
}

async function readSummary(helper, args, timeout) {
  const result = await exec("python3", ["-B", helperPath(`helpers/${helper}.py`), ...args], { timeout });
  if (result.code !== 0) throw new Error("Summary helper failed");
  return JSON.parse(result.stdout);
}

// Allow for the listener checks, Keychain prompt, and the bounded quota batch.
export const readRouterUsage = () => readSummary("router-usage", [], 100000);
