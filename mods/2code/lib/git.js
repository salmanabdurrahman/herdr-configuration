import { spaces, panes, focused, exec } from "herdr";

// Reads write nothing under .git, so a folder watch never feeds itself.
export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];

export async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout ? { timeout } : {}) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr || r.stdout || "").trim() };
}

// Where a space is now: its first terminal's live folder, else where it was made.
export function place(space, all = panes()) {
  if (!space) return null;
  const tabs = new Set((space.tabs ?? []).map((t) => t.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder || null;
}

// The repo a folder belongs to: its main checkout, this checkout's root and name.
export async function repoOf(folder, on) {
  if (!folder) return null;
  const r = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"], on);
  if (!r.ok) return null;
  const [common, top] = r.out.split("\n");
  const main = common.endsWith("/.git") ? common.slice(0, -5) : common;
  return { main, top, name: main.split("/").pop(), linked: main !== top };
}

// The shown space, the focused folder there and its branch.
export function here() {
  const space = spaces().find((s) => s.active), f = focused(), all = panes();
  if (f?.terminal) {
    // A terminal shown in an overlay or layout block can be on a different machine.
    const pane = all.find((p) => p.pane === f.pane && p.terminal === f.terminal)
      ?? all.find((p) => p.terminal === f.terminal);
    const on = f.terminal.includes("/") ? f.terminal.split("/")[0] : null;
    return { space, cwd: pane?.cwd || f.cwd || null, on, branch: pane?.branch ?? null };
  }
  // An editor has no terminal context. Fall back to the same live pane for both folder and branch.
  const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
  const pane = all.find((p) => tabs.has(p.tab) && p.terminal && p.cwd);
  return { space, cwd: pane?.cwd || space?.folder || null, on: space?.machine ?? null, branch: pane?.branch ?? null };
}
