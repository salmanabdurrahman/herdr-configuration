import { appHome, exec, hc, notify, run, spaces } from "herdr";

// Opens a terminal tab in a space and types `commands` into its shell, one per
// line, like 2code's startup commands (so shell functions and aliases work and
// the lines land in history). `tab.new {task}` only types into agents, so the
// new tab's terminal is found and fed with `hc send`.
const pendingBySpace = new Map();

export async function openTerminal(_cx, { space, name, folder, commands = [] }) {
  const targetSpace = space ?? spaces().find((s) => s.active)?.id;
  const args = { ...(targetSpace ? { space: targetSpace } : {}), ...(name ? { name } : {}), ...(folder ? { folder } : {}) };
  if (!commands.length) return run("tab.new", args);
  if (!targetSpace) return null;
  const prev = pendingBySpace.get(targetSpace) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    try {
      // Only the command acknowledgement identifies the shell we created.
      const result = await exec("herdr-app", ["do", "tab.new", JSON.stringify(args)], { cwd: appHome(), timeout: 5000 });
      if (result.code !== 0) throw new Error("Could not create terminal tab");
      const { space: owner, tab, terminal } = JSON.parse(result.stdout);
      if (owner !== targetSpace || typeof tab !== "string" || !tab || typeof terminal !== "string" || !terminal)
        throw new Error("Missing terminal tab identity");
      for (const line of commands) await hc(["send", terminal, line]);
      return terminal;
    } catch {
      notify({ title: "Could not run terminal startup commands", level: "error" });
      return null;
    }
  });
  pendingBySpace.set(targetSpace, next);
  try { return await next; }
  finally { if (pendingBySpace.get(targetSpace) === next) pendingBySpace.delete(targetSpace); }
}
