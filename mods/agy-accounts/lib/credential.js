// The credential `agy` keeps and the small amount of shape this mod reads from it.
// Values are secrets: they are decoded to find the account email and are never logged,
// stored in shared state, or written anywhere except the keychain.

const WRAPPER = "go-keyring-base64:";
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Standard base64 to UTF-8 text, written out so the mod needs no host globals. */
function base64ToText(encoded) {
  const clean = encoded.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes = [];
  let bits = 0;
  let buffer = 0;
  for (const char of clean) {
    buffer = (buffer << 6) | BASE64.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  let text = "";
  for (let i = 0; i < bytes.length; ) {
    const byte = bytes[i];
    const need = byte < 0x80 ? 1 : byte < 0xe0 ? 2 : byte < 0xf0 ? 3 : 4;
    let code = need === 1 ? byte : byte & (0xff >> (need + 1));
    for (let k = 1; k < need && i + k < bytes.length; k += 1) code = (code << 6) | (bytes[i + k] & 0x3f);
    text += String.fromCodePoint(code);
    i += need;
  }
  return text;
}

/** The JSON `agy` stored, or null when the value is not one this mod understands. */
export function credentialBody(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text.startsWith(WRAPPER)) return null;
  try {
    const parsed = JSON.parse(base64ToText(text.slice(WRAPPER.length)));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** The account a stored credential belongs to, or null when it can't be told. */
export function credentialIdentity(value) {
  const body = credentialBody(value);
  if (!body) return null;
  const email = typeof body.id_token_email === "string" ? body.id_token_email.trim() : "";
  const token = body.token && typeof body.token === "object" ? body.token : {};
  const expiry = typeof token.expiry === "string" ? token.expiry : null;
  return {
    email: email || null,
    authMethod: typeof body.auth_method === "string" ? body.auth_method : null,
    expiry,
    refreshable: typeof token.refresh_token === "string" && token.refresh_token.length > 0,
  };
}

/** A short, non-reversible stamp for matching a saved account to the live one. */
export function credentialStamp(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** A keychain-friendly name for an account, stable across sessions. */
export function accountSlug(email) {
  const base = (email ?? "account").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return base || "account";
}

/** `agy` writes a single line of printable characters; anything else is refused before it
 *  reaches the keychain command. */
export function isPlainCredentialValue(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 64 * 1024 && /^[\x21-\x7e]+$/.test(value);
}
