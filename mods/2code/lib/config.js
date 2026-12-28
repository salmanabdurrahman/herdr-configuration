// Project terminal startup commands live in 2code.json at the repo root.
import { readTextFile } from "herdr";

const lines = (v) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);

export async function readProjectConfig(top, on) {
  if (!top) return { init_script: [] };
  const text = await readTextFile(`${top}/2code.json`, { on }).catch(() => null);
  if (text === null) return { init_script: [] };
  try {
    return { init_script: lines(JSON.parse(text)?.init_script) };
  } catch {
    return { init_script: [] };
  }
}
