import { basename } from "node:path";

const MAX_BLOB = 8 * 1024 * 1024;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

// Decode only the wire fields needed for token accounting. Never read step content.
function reader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_BLOB) throw Error("Invalid metadata");
  let offset = 0;
  return {
    get remaining() { return bytes.length - offset; },
    readVarint() {
      let result = 0n;
      for (let bit = 0; bit <= 63 && offset < bytes.length; bit += 7) {
        const byte = bytes[offset++];
        if (bit === 63 && byte > 1) break;
        result |= BigInt(byte & 127) << BigInt(bit);
        if (byte < 128) return result;
      }
      throw Error("Invalid metadata integer");
    },
    take(length) {
      if (length < 0 || length > this.remaining) throw Error("Invalid metadata length");
      const start = offset;
      offset += length;
      return bytes.subarray(start, offset);
    },
  };
}

function fields(bytes) {
  const input = reader(bytes);
  const values = new Map();
  for (let read = 0; input.remaining; read++) {
    if (read >= 50000) throw Error("Too many metadata fields");
    const tag = input.readVarint(), id = Number(tag >> 3n), wire = Number(tag & 7n);
    if (id < 1 || id > 536870911) throw Error("Invalid metadata tag");
    let value;
    if (wire === 0) value = input.readVarint();
    else {
      const length = wire === 2 ? Number(input.readVarint()) : wire === 1 ? 8 : wire === 5 ? 4 : -1;
      const payload = input.take(length);
      if (wire === 2) value = payload;
    }
    if (value !== undefined) {
      if (!values.has(id)) values.set(id, []);
      values.get(id).push(value);
    }
  }
  return values;
}

const blob = (value, id) => value.get(id)?.find((item) => item instanceof Uint8Array);
const text = (bytes) => bytes?.length <= 256 ? Buffer.from(bytes).toString("utf8") : "";
function integer(value, id) {
  const n = value.get(id)?.find((item) => typeof item === "bigint") ?? 0n;
  if (n > MAX_SAFE) throw Error("Unsafe metadata integer");
  return Number(n);
}

function stepTime(metadata, response) {
  if (!metadata || !response) return null;
  const step = fields(metadata), evidence = blob(step, 9), stamp = blob(step, 1);
  if (!evidence || !stamp || text(blob(fields(evidence), 11)) !== response) return null;
  const time = fields(stamp), seconds = integer(time, 1), nanos = integer(time, 2);
  const ms = seconds * 1000 + Math.floor(nanos / 1e6);
  return seconds && nanos < 1e9 && Number.isSafeInteger(ms) && Number.isFinite(+new Date(ms)) ? ms : null;
}

export async function* agyEvents(file) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  const session = basename(file, ".db");
  try {
    db.exec("BEGIN");
    const rows = db.prepare(`SELECT idx, CASE WHEN length(data) <= ${MAX_BLOB} THEN data END AS data FROM gen_metadata ORDER BY idx`);
    const stamp = db.prepare(`SELECT CASE WHEN length(metadata) <= ${MAX_BLOB} THEN metadata END AS metadata FROM steps WHERE idx = ?`);
    let malformed = false, recognized = false, hasRows = false;
    for (const row of rows.iterate()) {
      hasRows = true;
      try {
        const outer = fields(row.data);
        const generations = outer.get(1) ?? [];
        if (!generations.length) throw Error("Unknown AGY metadata");
        const packed = blob(outer, 2);
        const stepIndex = packed?.length ? reader(packed).readVarint() : null;
        const metadata = stepIndex != null && stepIndex <= MAX_SAFE ? stamp.get(Number(stepIndex))?.metadata : null;
        for (const [index, bytes] of generations.entries()) {
          const generation = fields(bytes), raw = blob(generation, 4);
          if (!raw) continue;
          recognized = true;
          const usage = fields(raw), response = text(blob(usage, 11));
          const input = integer(usage, 2), output = integer(usage, 3), cache = integer(usage, 5);
          const tokens = integer(usage, 1) + input + output + cache;
          // Output already includes reasoning. Reject inconsistent metadata, not zero it.
          if (integer(usage, 9) + integer(usage, 10) !== output || !Number.isSafeInteger(tokens)) throw Error("Inconsistent AGY usage");
          if (!input && !output && !cache) continue;
          yield { key: response ? `response:${response}` : `generation:${session}:${row.idx}:${index}`, session,
            model: text(blob(generation, 19)), time: stepTime(metadata, response), tokens };
        }
      } catch { malformed = true; }
    }
    if (malformed || (hasRows && !recognized)) throw Error("Some AGY metadata unavailable");
  } finally { db.close(); }
}
