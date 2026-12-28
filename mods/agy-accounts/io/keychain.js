// `agy` keeps its Google login in the macOS keychain as a generic password under
// service `gemini`. Newer CLI builds renamed its account from `antigravity` to
// `antigravity-unified`, so both names are listed (newest first); reading only one
// name silently returns an older, stale credential and blames the wrong account.
// The panel then asks `agy login --status` which account is really signed in and uses
// the item that agrees with it (see `readLiveItem` in main.js). Saved accounts live
// beside the login under their own service names, so switching is a copy between
// items — one account at a time, exactly what `agy` itself can hold.
//
// Credentials never travel through argv: writes are fed to `security -i` on stdin
// from a 0600 command file that is removed afterwards, because `exec` has no stdin.
import * as fs from "fs/promises";
import { appHome, exec } from "herdr";

export const LIVE_SERVICE = "gemini";
/** Keychain accounts `agy` has used for its login, newest CLI naming first. */
export const LIVE_ACCOUNTS = ["antigravity-unified", "antigravity"];
/** The account label this mod uses for its own `herdr-agy-*` items; `agy` never reads them. */
const SAVED_ACCOUNT = "antigravity";
const SECURITY = "/usr/bin/security";
const READ_TIMEOUT_MS = 20_000;
const ITEM_CHECK_TIMEOUT_MS = 8_000;
const WRITE_TIMEOUT_MS = 30_000;
const TMP_DIR = `${appHome()}/mods/agy-accounts/.tmp`;
const SAFE = /^[A-Za-z0-9._:-]+$/;
const PLAIN = /^[\x21-\x7e]+$/;

const ITEM_NOT_FOUND = 44;
const INTERACTION_NOT_ALLOWED = 36;
const ACCESS_REFUSED = new Set([51, 128]);

export const savedService = (slug) => `herdr-agy-${slug}`;

function failureMessage(code, stderr, { redact = false } = {}) {
  if (code === INTERACTION_NOT_ALLOWED) return "The keychain is locked. Unlock it and try again.";
  if (ACCESS_REFUSED.has(code)) return "The keychain refused access. Allow it when macOS asks.";
  if (redact) return `Keychain error ${code}.`;
  const detail = String(stderr ?? "").trim().split("\n").pop() ?? "";
  return detail ? `Keychain error ${code}: ${detail}` : `Keychain error ${code}.`;
}

function quoteSecurityArg(value) {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Whether this machine keeps the login in a keychain at all. */
export async function supported() {
  try {
    const result = await exec("uname", ["-s"], { timeout: 5000 });
    return result.code === 0 && result.stdout.trim() === "Darwin";
  } catch {
    return false;
  }
}

/** Whether an item exists, without reading its secret. */
export async function hasItem(service, account = SAVED_ACCOUNT) {
  try {
    const result = await exec(SECURITY, ["find-generic-password", "-s", service, "-a", account], {
      timeout: ITEM_CHECK_TIMEOUT_MS,
    });
    return result.code === 0;
  } catch {
    return false;
  }
}

/** The keychain account `agy` stores its login under right now. */
export async function resolveLiveAccount() {
  for (const account of LIVE_ACCOUNTS) {
    if (await hasItem(LIVE_SERVICE, account)) return account;
  }
  // Signed out with nothing stored yet: write where the current CLI looks.
  return LIVE_ACCOUNTS[0];
}

/** Reads one item; `value` is null when the item does not exist. */
export async function readItem(service, account = SAVED_ACCOUNT) {
  try {
    const result = await exec(
      SECURITY,
      ["find-generic-password", "-s", service, "-a", account, "-w"],
      { timeout: READ_TIMEOUT_MS },
    );
    if (result.code === 0) return { ok: true, value: result.stdout.trim(), missing: false };
    if (result.code === ITEM_NOT_FOUND) return { ok: true, value: null, missing: true };
    return { ok: false, error: failureMessage(result.code, result.stderr) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

/** Writes (or replaces) one item without ever putting the value in argv. */
export async function writeItem(service, value, account = SAVED_ACCOUNT) {
  if (!SAFE.test(service)) return { ok: false, error: "Unsupported account name." };
  if (!PLAIN.test(value)) return { ok: false, error: "That credential can't be written safely." };
  let path = null;
  try {
    // The folder and its 0600 command file come from one shell so the umask, the mode and
    // the name are set before anything is written: the sandbox's fs takes only `recursive`
    // for mkdir and no mode for writeFile, so a world-readable credential would otherwise
    // be possible. `chmod` also repairs a folder an earlier run left too open.
    const made = await exec(
      "/bin/bash",
      [
        "-c",
        'umask 077 && mkdir -p "$1" && chmod 700 "$1" && mktemp "$1/cmd-XXXXXXXX"',
        "agy-accounts",
        TMP_DIR,
      ],
      { timeout: 5000 },
    );
    if (made.code !== 0) return { ok: false, error: "Could not create a temporary command file." };
    path = made.stdout.trim();
    if (!path.startsWith(`${TMP_DIR}/`)) {
      return { ok: false, error: "Could not create a temporary command file." };
    }
    await fs.writeFile(
      path,
      `add-generic-password -U -s ${quoteSecurityArg(service)} -a ${quoteSecurityArg(account)} -w ${quoteSecurityArg(value)}\n`,
    );
    const result = await exec("/bin/bash", ["-c", 'exec "$1" -i < "$2"', "agy-accounts", SECURITY, path], {
      timeout: WRITE_TIMEOUT_MS,
    });
    if (result.code === 0) return { ok: true };
    return { ok: false, error: failureMessage(result.code, result.stderr, { redact: true }) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  } finally {
    if (path) await fs.unlink(path).catch(() => {});
  }
}

/** Removes command files a crash left behind. */
export async function sweepTmp() {
  try {
    const names = await fs.readdir(TMP_DIR);
    for (const name of names) {
      if (name.startsWith("cmd-")) await fs.unlink(`${TMP_DIR}/${name}`).catch(() => {});
    }
  } catch {
    // Nothing to sweep.
  }
}

/** Removes one saved item; a missing item counts as done. */
export async function deleteItem(service, account = SAVED_ACCOUNT) {
  try {
    const result = await exec(
      SECURITY,
      ["delete-generic-password", "-s", service, "-a", account],
      { timeout: READ_TIMEOUT_MS },
    );
    if (result.code === 0 || result.code === ITEM_NOT_FOUND) return { ok: true };
    return { ok: false, error: failureMessage(result.code, result.stderr) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}
