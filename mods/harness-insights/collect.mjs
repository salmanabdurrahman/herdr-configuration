import { open, readdir, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { agyEvents } from "./agy.mjs";

const MAX_FILE = 32 * 1024 * 1024;
const MAX_BYTES = 256 * 1024 * 1024;
const MAX_FILES = 1000;
const MAX_DAYS = 90;
const count = (n) => Number.isSafeInteger(n) && n >= 0 ? n : 0;
const label = (v, fallback = "Unknown") => typeof v === "string" && /^[\w][\w .:/+@-]{0,119}$/.test(v) && !v.includes("@") ? v : fallback;

const NO_MODEL = "Model not recorded";
const MAX_REPORTED_MODELS = 3;

function piModel(model, provider) {
  if (provider !== "9router" || typeof model !== "string") return { model: label(model, NO_MODEL) };
  const clean = model.trim().replace(/[ \t]*\[[\w -]{1,30}\]$/, "");
  if (!label(clean, null)) return { model: NO_MODEL };
  // 9router splits at the first slash; custom routes can serve namespaced models.
  const slash = clean.indexOf("/");
  if (slash < 0) return { model: clean };
  const route = clean.slice(0, slash), name = clean.slice(slash + 1);
  if (!/^[\w.-]+$/.test(route) || !label(name, null) || name.split("/").some((part) => !part.trim())) {
    return { model: NO_MODEL };
  }
  return { model: name, route };
}

function dayOf(value) {
  const d = new Date(value ?? NaN);
  return Number.isFinite(+d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null;
}

export async function* piEvents(file) {
  const handle = await open(file, "r");
  const size = (await handle.stat()).size;
  if (!size || size > MAX_FILE) {
    await handle.close();
    if (size > MAX_FILE) throw Error("Session exceeds read limit");
    return;
  }
  const lines = createInterface({ input: handle.createReadStream({ end: size - 1 }), crlfDelay: Infinity });
  try {
    let session = null, malformed = false;
    for await (const line of lines) {
      let entry;
      if (!line.trim()) continue;
      try { entry = JSON.parse(line); } catch { malformed = true; continue; }
      if (entry?.type === "session") { session = entry.id; continue; }
      if (!session || !entry?.id) continue;
      const part = entry.type === "message" ? (["assistant", "toolResult"].includes(entry.message?.role) ? entry.message : null)
        : ["usage", "compaction", "branch_summary"].includes(entry.type) ? entry : null;
      const u = part?.usage;
      if (!u) continue;
      const tokens = count(u.input) + count(u.output) + count(u.cacheRead) + count(u.cacheWrite) || count(u.totalTokens);
      if (!tokens) continue;
      const time = dayOf(entry.timestamp) ? entry.timestamp : part.timestamp;
      const model = part.responseModel ?? part.model;
      // Copied entries keep their metadata; an undated id is only unique within its session.
      const key = dayOf(time) ? JSON.stringify([entry.id, time, part.provider, model, tokens]) : JSON.stringify([session, entry.id]);
      const requested = piModel(part.model, part.provider);
      const hasRequest = part.provider === "9router" && requested.model !== NO_MODEL;
      const identity = hasRequest ? requested : piModel(model, part.provider);
      const reported = hasRequest ? piModel(part.responseModel, part.provider) : null;
      const response = reported && reported.model !== NO_MODEL
        ? (reported.route ? `${reported.route}/${reported.model}` : reported.model) : null;
      const requestedId = requested.route ? `${requested.route}/${requested.model}` : requested.model;
      yield { key, time, session, ...identity, response: response !== requestedId ? response : null, tokens };
    }
    if (malformed || !session) throw Error("Incomplete Pi session");
  } finally { lines.close(); }
}

async function source(root, extension, depth, events) {
  const output = { status: "ok", skipped: 0, undated: 0, periods: {} };
  const files = [];
  async function walk(dir, remaining) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (remaining && entry.isDirectory()) await walk(path, remaining - 1);
      if (entry.isFile() && entry.name.endsWith(extension)) files.push({ path, info: await lstat(path) });
    }
  }
  try { await walk(root, depth); }
  catch (e) { return { ...output, status: e.code === "ENOENT" ? "missing" : "unavailable" }; }
  const now = new Date();
  const cutoff = (days) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1));
  const today = dayOf(now), recent = cutoff(MAX_DAYS);
  const start = { 7: cutoff(7), 30: cutoff(30), all: "" };
  const periods = Object.fromEntries(Object.keys(start).map((p) => [p, { tokens: 0, sessions: new Set(), days: {}, models: new Map() }]));
  const seen = new Set(), undated = new Map();
  const record = (event) => {
    if (seen.has(event.key)) return;
    seen.add(event.key);
    const day = dayOf(event.time);
    const model = JSON.stringify([label(event.model), event.route ?? null]);
    if (!day) output.undated++;
    for (const [period, value] of Object.entries(periods)) {
      if (period !== "all" && (!day || day < start[period] || day > today)) continue;
      value.tokens += event.tokens;
      value.sessions.add(event.session);
      const bucket = value.models.get(model) ?? { tokens: 0, reported: new Set(), moreReported: false };
      bucket.tokens += event.tokens;
      if (event.response && !bucket.reported.has(event.response)) {
        if (bucket.reported.size < MAX_REPORTED_MODELS) bucket.reported.add(event.response);
        else bucket.moreReported = true;
      }
      value.models.set(model, bucket);
      if (day && day >= recent && day <= today) value.days[day] = (value.days[day] ?? 0) + event.tokens;
    }
  };
  let bytes = 0;
  files.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs);
  for (const [i, { path, info }] of files.entries()) {
    if (i >= MAX_FILES || info.size > MAX_FILE || bytes + info.size > MAX_BYTES || !info.isFile()) { output.skipped++; continue; }
    bytes += info.size;
    try {
      for await (const event of events(path)) {
        if (seen.has(event.key)) continue;
        // Prefer a duplicate with a verified timestamp over an undated copy.
        if (!dayOf(event.time)) {
          if (!undated.has(event.key)) undated.set(event.key, event);
        } else {
          undated.delete(event.key);
          record(event);
        }
      }
    } catch { output.skipped++; }
  }
  for (const event of undated.values()) record(event);
  if (output.skipped) output.status = periods.all.tokens ? "partial" : "unavailable";
  for (const [p, value] of Object.entries(periods)) {
    output.periods[p] = { tokens: value.tokens, sessions: value.sessions.size, days: value.days,
      models: [...value.models].sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 10).map(([key, bucket]) => {
        const [name, route] = JSON.parse(key);
        const { tokens, reported, moreReported } = bucket;
        if (reported.size) return [name, tokens, route, [...reported], moreReported];
        return route ? [name, tokens, route] : [name, tokens];
      }) };
  }
  return output;
}

const home = homedir();
const pi = process.env.PI_CODING_AGENT_SESSION_DIR || join(process.env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent"), "sessions");
const results = {
  pi: await source(pi, ".jsonl", 1, piEvents),
  agy: await source(join(home, ".gemini", "antigravity-cli", "conversations"), ".db", 0, agyEvents),
};
console.log(JSON.stringify({ at: Date.now(), sources: results }));
