// Herdr keeps an editor's creation props with its pane. Register only the
// tab and pane IDs returned by the host, never the next tab that appears.
import { spaces, panes, run, exec, appHome, shared, setShared, openOverlay, notify } from "herdr";

const EDITORS = "2code.editorTabs";
const DIRTY = "2code.editorDirty";
const REQUESTS = "2code.editorRequests";
const session = `${Date.now()}-${Math.random()}`;
let sequence = 0;

export const fileKey = (path, on) => `${on ?? ""}:${path}`;
export const baseName = (path) => path.split(/[\\/]/).pop() || path;

function read(key) {
  const value = shared(key);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function update(key, id, value) {
  const all = read(key);
  if (value === undefined && !(id in all)) return;
  if (all[id] === value) return;
  const next = { ...all };
  if (value === undefined) delete next[id]; else next[id] = value;
  setShared(key, next);
}

function liveEditor(tab, entry, all = panes()) {
  return entry && all.some((p) => p.tab === tab && p.pane === entry.pane && p.mod === "2code");
}

export function editorOf(tab) {
  const entry = read(EDITORS)[tab];
  return liveEditor(tab, entry) ? entry : null;
}

export function editorTab(token) {
  if (!token) return null;
  const all = panes();
  return Object.entries(read(EDITORS)).find(([tab, entry]) => entry?.token === token && liveEditor(tab, entry, all))?.[0] ?? null;
}

export function isDirty(tab) {
  return read(DIRTY)[tab] === true;
}

export function setDirty(tab, dirty) {
  if (tab) update(DIRTY, tab, dirty);
}

// Keep entries for live tabs even while a machine's panes are unavailable.
export function pruneEditors() {
  const live = new Set(spaces().flatMap((s) => s.tabs.map((t) => t.id)));
  for (const key of [EDITORS, DIRTY, REQUESTS]) {
    const all = read(key), entries = Object.entries(all);
    const kept = entries.filter(([tab]) => live.has(tab));
    if (kept.length !== entries.length) setShared(key, Object.fromEntries(kept));
  }
}

const pendingBySpace = new Map();

// Shows a file: its tab if one is open in the space, else a new tab.
export async function openFile(_cx, { space, path, on = null, root }) {
  const s = space ? spaces().find((x) => x.id === space) : spaces().find((x) => x.active);
  if (!s) return;
  const prev = pendingBySpace.get(s.id) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    const cur = spaces().find((x) => x.id === s.id);
    if (!cur) return;
    const all = read(EDITORS);
    const open = cur.tabs.find(({ id }) => liveEditor(id, all[id]) && all[id].path === path && all[id].on === on);
    if (open) return run("tab.select", { id: open.id });
    const token = `${session}-${++sequence}`;
    // The CLI acknowledges the created tab and pane; in-mod run() returns null.
    const args = { space: s.id, name: baseName(path), mod: "2code", props: { part: "editor", path, on, root, token } };
    try {
      const result = await exec("herdr-app", ["do", "tab.new", JSON.stringify(args)], { cwd: appHome(), timeout: 5000 });
      if (result.code !== 0) throw new Error("Could not create editor tab");
      const { space: owner, tab, pane } = JSON.parse(result.stdout);
      if (owner !== s.id || typeof tab !== "string" || !tab || typeof pane !== "string" || !pane) throw new Error("Missing editor tab identity");
      update(EDITORS, tab, { path, on, pane, token });
    } catch {
      notify({ title: "Could not confirm the editor tab", level: "error" });
    }
  });
  pendingBySpace.set(s.id, next);
  try { return await next; }
  finally { if (pendingBySpace.get(s.id) === next) pendingBySpace.delete(s.id); }
}

export function closeEditorTab(tab, pane) {
  const file = editorOf(tab);
  const close = () => pane ? run("pane.close", { pane }) : run("tab.close", { id: tab });
  if (pane && file && pane !== file.pane) return close();
  if (!file && panes().some((p) => p.tab === tab && p.mod === "2code" && (!pane || p.pane === pane))) {
    notify({ title: "Editor tab not registered", body: "Save your edits before closing this tab from Herdr.", level: "warning" });
    return;
  }
  if (file && typeof read(DIRTY)[tab] !== "boolean") {
    notify({ title: "Editor is still opening", level: "warning" });
    return;
  }
  if (!file || !isDirty(tab)) return close();
  run("tab.select", { id: tab });
  openOverlay({ mod: "2code", kind: "dialog", width: 440, height: 200,
    props: { part: "unsaved", path: file.path, tab, pane: pane ?? null, token: file.token } });
}

export function requestEditor({ tab, pane, token }, action) {
  const entry = editorOf(tab);
  if (!entry || entry.token !== token || (pane && entry.pane !== pane)) return;
  update(REQUESTS, tab, { pane, token, action, session, id: ++sequence });
}

export function editorRequest(tab, token) {
  const req = read(REQUESTS)[tab];
  return req?.session === session && req.token === token ? req : null;
}

export function takeEditorRequest(tab, token, req) {
  const current = editorRequest(tab, token);
  if (!current || current.id !== req.id) return false;
  update(REQUESTS, tab, undefined);
  return true;
}
