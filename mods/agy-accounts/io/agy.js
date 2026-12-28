// Reading quota and steering a running `agy`. Quota comes from `agy usage --json`,
// which answers from the account signed in right now and spends no model turn.
import { exec, hc, home } from "herdr";

const USAGE_TIMEOUT_MS = 60_000;

const candidates = () => ["agy", `${home()}/.local/bin/agy`];

async function runAgy(args) {
  let lastError = null;
  let lastResult = null;
  for (const bin of candidates()) {
    try {
      // The updater is off so a probe never pulls a new CLI mid-session.
      const result = await exec("/usr/bin/env", ["AGY_CLI_DISABLE_AUTO_UPDATE=true", bin, ...args], {
        timeout: USAGE_TIMEOUT_MS,
      });
      if (result.code === 127) {
        lastResult = result;
        continue;
      }
      return result;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastResult) return lastResult;
  throw lastError ?? new Error("agy was not found");
}

/** What `agy` itself reports as signed in: the only authority on which account is live.
 *  Reads no secret and spends no model turn. `ok: false` means the answer is unknown
 *  (an older CLI without `login --status`), never that nobody is signed in. */
export async function loginStatus() {
  try {
    const result = await runAgy(["login", "--status"]);
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const match = output.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (result.code === 0) return { ok: true, signedIn: true, email: match ? match[0] : null };
    if (result.code === 1) return { ok: true, signedIn: false, email: null };
    return { ok: false, signedIn: false, email: null, error: `\`agy login --status\` exited ${result.code}` };
  } catch (error) {
    return { ok: false, signedIn: false, email: null, error: String(error?.message ?? error) };
  }
}

/** The buckets `agy usage --json` reports, or an error message. */
export async function probeUsage() {
  try {
    const result = await runAgy(["usage", "--json"]);
    if (result.code !== 0) {
      const detail = String(result.stderr ?? "").trim().split("\n").pop() ?? "";
      return { ok: false, error: detail || `agy usage exited ${result.code}` };
    }
    const document = JSON.parse(result.stdout);
    const groups = document?.command?.data?.groups;
    if (!Array.isArray(groups)) return { ok: false, error: "agy returned no quota groups" };
    const buckets = [];
    for (const group of groups) {
      for (const bucket of group?.buckets ?? []) {
        const fraction = Number(bucket?.remaining_fraction);
        if (!Number.isFinite(fraction)) continue;
        buckets.push({
          id: typeof bucket.id === "string" ? bucket.id : null,
          label: typeof bucket.name === "string" ? bucket.name : "",
          group: typeof group.name === "string" ? group.name : "",
          window: typeof bucket.window === "string" ? bucket.window : "",
          remaining: fraction,
          reset: typeof bucket.reset_time === "string" ? bucket.reset_time : null,
        });
      }
    }
    return { ok: true, buckets, at: Date.now() };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

/** agy signs out from its own `/logout`; a second account needs that before `/login`. */
export const LOGOUT_COMMAND = "/logout";

const AGY_BIN = /(^|\/)agy$/;
const RESUME_FLAGS = new Set(["-c", "--continue", "-r", "--resume", "--conversation"]);

const shellQuote = (part) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(part) ? part : `'${part.replace(/'/g, "'\\''")}'`);

/** Terminals whose program is the Antigravity CLI. */
export function agyTerminals(terminals) {
  return (terminals ?? []).filter((terminal) => {
    if (terminal?.app === "antigravity") return true;
    if (terminal?.program?.key === "antigravity") return true;
    const first = Array.isArray(terminal?.argv) ? terminal.argv[0] : null;
    return typeof first === "string" && AGY_BIN.test(first);
  });
}

/** Reads detailed terminal state (including `foreground.argv`) from `herdr-core`. */
export async function getTerminalInfo(address) {
  try {
    const result = await hc(["get", address, "--json"]);
    if (result.code !== 0) return null;
    const info = JSON.parse(result.stdout);
    return info && typeof info === "object" ? info : null;
  } catch {
    return null;
  }
}

export const isRootAgy = (info) => typeof info?.argv?.[0] === "string" && AGY_BIN.test(info.argv[0]);

export const isAgyForeground = (info) =>
  info?.foreground?.name === "agy" ||
  (typeof info?.foreground?.argv?.[0] === "string" && AGY_BIN.test(info.foreground.argv[0]));

/** Reconstructs the exact `agy` command from `hc get`, optionally appending `--continue`. */
export function foregroundCommand(info, { cont = false } = {}) {
  const fg = Array.isArray(info?.foreground?.argv) ? info.foreground.argv.filter((p) => typeof p === "string" && p) : [];
  const base = fg.length && AGY_BIN.test(fg[0]) ? fg : ["agy"];
  const args = [...base];
  const hasResume = args.some(
    (part) => RESUME_FLAGS.has(part) || part.startsWith("--conversation=") || part.startsWith("--resume="),
  );
  if (cont && !hasResume) args.push("--continue");
  return args.map(shellQuote).join(" ");
}

/** How a terminal started its agent, for display before `hc get` inspects foreground argv. */
export function terminalCommand(terminal) {
  if (terminal?.program?.key === "antigravity" || terminal?.app === "antigravity") return "agy";
  const argv = Array.isArray(terminal?.argv) ? terminal.argv.filter((part) => typeof part === "string" && part) : [];
  if (!argv.length) return "agy";
  return argv.map(shellQuote).join(" ");
}

/** Pastes a line into a terminal and submits with Enter (`hc send` already presses Enter). */
export async function sendCommand(address, text) {
  try {
    const result = await hc(["send", address, text]);
    return result.code === 0;
  } catch {
    return false;
  }
}

/** Presses named keys (`ctrl+c`, `enter`, etc.) via `hc keys`. */
export async function pressKey(address, ...keys) {
  try {
    const result = await hc(["keys", address, ...keys]);
    return result.code === 0;
  } catch {
    return false;
  }
}
