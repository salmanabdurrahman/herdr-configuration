import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const varint = (n) => {
  const bytes = [];
  for (; n >= 128; n = Math.floor(n / 128)) bytes.push((n % 128) + 128);
  return Buffer.from([...bytes, n]);
};
const block = (...fields) => Buffer.concat(fields);
const number = (key, n) => block(varint(key * 8), varint(n));
const bytes = (key, value) => {
  const b = Buffer.from(value);
  return block(varint(key * 8 + 2), varint(b.length), b);
};

test("collector counts distinct usage, marks incomplete sources, and exports summaries only", () => {
  const home = mkdtempSync(join(tmpdir(), "herdr-insights-fixture-"));
  const pi = join(home, "pi"), agy = join(home, ".gemini", "antigravity-cli", "conversations");
  mkdirSync(pi); mkdirSync(agy, { recursive: true });
  const now = Date.now(), timestamp = new Date(now).toISOString();
  const entry = { type: "message", id: "entry", timestamp, message: { role: "assistant", model: "gemini-test", content: "fixture-body-not-exported", usage: { input: 40, output: 10, totalTokens: 50 } } };
  const writeSession = (name, entries) => writeFileSync(join(pi, `${name}.jsonl`), [{ type: "session", id: name }, ...entries].map(x => JSON.stringify(x)).join("\n") + "\n");
  writeSession("parent", [entry, { type: "usage", id: "warm", timestamp, model: "gemini-test", usage: { cacheRead: 20 } }]);
  writeSession("fork", [entry, { type: "compaction", id: "summary", timestamp, model: "gemini-test", usage: { totalTokens: 30 } },
    { type: "message", id: "tool", timestamp, message: { role: "toolResult", usage: { input: 5, cacheWrite: 5 } } },
    { type: "message", id: "sol", timestamp, message: { role: "assistant", model: "gpt-6.2-sol", provider: "9router", usage: { input: 60 } } },
    { type: "usage", id: "routed", timestamp, model: "cx/gpt-6.2-sol[fixture-tag]", provider: "9router", usage: { cacheRead: 15 } },
    { type: "usage", id: "unrecognized", timestamp, model: "vk/anthropic//model", provider: "9router", usage: { input: 4 } },
    { type: "usage", id: "smpd", timestamp, model: "smpd/gemini/gemini-3.5-flash-lite", provider: "9router", usage: { input: 12 } },
    { type: "usage", id: "vk", timestamp, model: "vk/anthropic/claude-sonnet-4.6 [fixture-tag]", provider: "9router", usage: { input: 11 } },
    { type: "usage", id: "other-route", timestamp, model: "another/gemini/gemini-3.5-flash-lite", provider: "9router", usage: { input: 3 } },
    { type: "usage", id: "nonrouter", timestamp, model: "org/native-model", provider: "other", usage: { input: 2 } }]);

  writeSession("routed-gemini", [
    ...["n", "h", "alt", "fallback", "n"].map((suffix, i) => ({ type: "message", id: `gemini-${i}`, timestamp,
      message: { role: "assistant", provider: "9router", model: "ag/gemini-3.8-flash-high", responseModel: `gemini-3.8-flash-${suffix}`, usage: { input: 20 } } })),
    { type: "usage", id: "bare-gemini", timestamp, provider: "9router", model: "gemini-3.8-flash-high", usage: { input: 22 } },
    { type: "usage", id: "response-only", timestamp, provider: "9router", responseModel: "gemini-3.8-flash-n", usage: { input: 8 } },
    { type: "usage", id: "direct-response", timestamp, provider: "other", model: "requested-model", responseModel: "direct-model", usage: { input: 1 } },
  ]);

  const file = join(agy, "conversation.db"), db = new DatabaseSync(file);
  db.exec("CREATE TABLE gen_metadata (idx INTEGER, data BLOB); CREATE TABLE steps (idx INTEGER, metadata BLOB)");
  const usage = (response) => block(number(1, 5), number(2, 10), number(3, 12), number(5, 8), number(9, 9), number(10, 3), bytes(11, response));
  const generation = (response) => bytes(1, block(bytes(4, usage(response)), bytes(19, "gemini-test")));
  const stamp = block(bytes(1, number(1, Math.floor(now / 1000))), bytes(9, usage("response-a")));
  db.prepare("INSERT INTO steps VALUES (?, ?)").run(1, stamp);
  const insert = db.prepare("INSERT INTO gen_metadata VALUES (?, ?)");
  insert.run(1, generation("response-a"));
  insert.run(2, block(generation("response-a"), bytes(2, varint(1))));
  insert.run(3, generation("response-b"));
  insert.run(4, Buffer.from([0xff]));
  db.close();

  const original = readFileSync(file);
  const raw = execFileSync(process.execPath, [fileURLToPath(new URL("./collect.mjs", import.meta.url))], {
    env: { ...process.env, HOME: home, USERPROFILE: home, PI_CODING_AGENT_SESSION_DIR: pi }, encoding: "utf8",
  });
  const { sources } = JSON.parse(raw);
  assert.equal(sources.pi.periods[7].tokens, 348);
  const models = sources.pi.periods[7].models;
  for (const row of [
    ["gemini-3.8-flash-high", 100, "ag", ["gemini-3.8-flash-n", "gemini-3.8-flash-h", "gemini-3.8-flash-alt"], true],
    ["gemini-3.8-flash-high", 22], ["gemini-3.8-flash-n", 8],
    ["gemini-test", 100], ["gpt-6.2-sol", 60], ["gpt-6.2-sol", 15, "cx"],
    ["Model not recorded", 14], ["gemini/gemini-3.5-flash-lite", 12, "smpd"],
    ["anthropic/claude-sonnet-4.6", 11, "vk"], ["gemini/gemini-3.5-flash-lite", 3, "another"],
  ]) assert.deepEqual(models.find(([name, , route]) => name === row[0] && route === row[2]), row);
  assert.equal(models.length, 10);
  assert.equal(sources.pi.periods.all.sessions, 3);
  assert.equal(sources.agy.periods[7].tokens, 35);
  assert.equal(sources.agy.periods.all.tokens, 70);
  assert.equal(sources.agy.undated, 1);
  assert.equal(sources.agy.status, "partial");
  assert.doesNotMatch(raw, /fixture-body|fixture-tag|response-[ab]|conversation|\.jsonl/);
  assert.deepEqual(readFileSync(file), original);
  assert.deepEqual(readdirSync(agy), ["conversation.db"]);
});
