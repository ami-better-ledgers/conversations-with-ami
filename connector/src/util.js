export class ToolError extends Error {}

export const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });

export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

export function reqInt(v, name, min, max) {
  const n = Number.parseInt(v, 10);
  if (!Number.isInteger(n) || n < min || n > max) throw new ToolError(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}
export function reqStr(v, name, max) {
  const s = String(v ?? "").trim();
  if (!s) throw new ToolError(`${name} is required.`);
  return s.slice(0, max);
}
export const optStr = (v, max) => String(v ?? "").trim().slice(0, max);
export function reqWho(v) {
  if (v !== "guest" && v !== "ami") throw new ToolError('who must be "guest" or "ami".');
  return v;
}

// Where a photo lives. Episode photos use the same keys as the Studio page, so both see the same pair.
export const photoKey = (episode, who, shortNumber) => shortNumber ? `shorts/${episode}-${shortNumber}/${who}` : `episodes/${episode}/${who}`;

const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function sha256Hex(s) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
}
const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(24)));

// Signed, expiring link to a finished file (thumbnails/ and previews/ only).
export async function signedLink(env, origin, key, days = 30) {
  if (!env.LINK_SECRET) throw new ToolError("Link signing isn't set up (LINK_SECRET is missing).");
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  return `${origin}/f/${b64u(key)}?exp=${exp}&sig=${await hmac(env.LINK_SECRET, `${key}|${exp}`)}`;
}
export async function verifyLink(env, b64key, exp, sig) {
  if (!env.LINK_SECRET) return null;
  let key; try { key = unb64u(b64key); } catch { return null; }
  if (!/^(thumbnails|previews)\//.test(key) || key.includes("..")) return null;
  if (!/^\d+$/.test(String(exp)) || Number(exp) < Date.now() / 1000) return null;
  const want = await hmac(env.LINK_SECRET, `${key}|${exp}`);
  if (want.length !== String(sig).length) return null;
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ String(sig).charCodeAt(i);
  return diff === 0 ? key : null;
}
