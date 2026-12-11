// /upload/<token>  (PUT)  accepts one photo for the exact place a tool reserved.
// /f/<key>?exp&sig (GET)  serves a finished thumbnail or preview if the signature is valid and unexpired.
import { sniffType } from "../../functions/api/studio/episode-photos.js";
import { MAX_PHOTO_BYTES, json, sha256Hex, verifyLink } from "./util.js";
import { ensureTables, logCall } from "./log.js";

export async function handleUpload(request, env, url) {
  if (request.method !== "PUT") return json({ error: "Send the photo with PUT." }, 405, { Allow: "PUT" });
  const token = url.pathname.slice("/upload/".length);
  if (!/^[a-f0-9]{48}$/.test(token)) return json({ error: "Not found." }, 404);
  await ensureTables(env.DB);
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT key, replace, expires_at, used FROM connector_uploads WHERE token_hash = ?").bind(hash).first();
  if (!row || row.used || row.expires_at < Date.now() / 1000) return json({ error: "This upload address is used up or expired. Ask for a new one." }, 410);
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_PHOTO_BYTES) return json({ error: "The photo must be under 6 MB." }, 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) return json({ error: "The photo must be under 6 MB." }, 413);
  const type = sniffType(bytes);
  if (!type) return json({ error: "Use a PNG, WebP or JPEG photo." }, 400);
  if (!row.replace && (await env.PHOTOS.head(row.key))) return json({ error: "A photo was saved there in the meantime. Ask for a new upload address and say replace_existing." }, 409);
  await env.PHOTOS.put(row.key, bytes, { httpMetadata: { contentType: type }, customMetadata: { savedBy: "connector-upload", savedAt: new Date().toISOString() } });
  await env.DB.prepare("UPDATE connector_uploads SET used = 1 WHERE token_hash = ?").bind(hash).run();
  await logCall(env, { user: "upload-token", tool: "photo_upload (PUT)", asked: { key: row.key, bytes: bytes.length }, did: { saved: true, type }, ok: true });
  return json({ ok: true, saved_as: row.key, type, bytes: bytes.length });
}

export async function handleFile(request, env, url) {
  if (request.method !== "GET") return new Response("GET only", { status: 405 });
  const key = await verifyLink(env, url.pathname.slice(3), url.searchParams.get("exp"), url.searchParams.get("sig") || "");
  if (!key) return new Response("This link is invalid or has expired.", { status: 403 });
  const obj = await env.PHOTOS.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const html = key.endsWith(".html");
  return new Response(obj.body, { headers: {
    "Content-Type": html ? "text/html; charset=utf-8" : (obj.httpMetadata?.contentType || "image/png"),
    "Cache-Control": "private, max-age=3600",
    "X-Robots-Tag": "noindex",
    ...(html ? { "Content-Security-Policy": "sandbox; default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https:" } : {}),
  } });
}
