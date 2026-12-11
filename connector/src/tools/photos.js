// Photo hand-over. Two ways in, both saved with the episode (or with one short):
//   - add_photo_from_url: the server downloads a public https image
//   - get_photo_upload_url: returns a one-time address a file can be sent to with PUT
// Neither replaces an existing photo unless replace_existing is true. There is no delete.
import { sniffType } from "../../../functions/api/studio/episode-photos.js";
import { ensureTables } from "../log.js";
import { ToolError, MAX_PHOTO_BYTES, reqInt, reqWho, photoKey, randomToken, sha256Hex, optStr } from "../util.js";

const place = {
  episode: { type: "integer", description: "Episode number, e.g. 21." },
  who: { type: "string", enum: ["guest", "ami"], description: "Whose photo: the guest's or Ami's (taken at this episode)." },
  short_number: { type: "string", description: "Optional. Only for a photo that belongs to ONE short of that episode (e.g. \"1\"); leave out to save it with the episode." },
  replace_existing: { type: "boolean", description: "Default false. If a photo is already saved there, nothing is changed unless this is true AND Ami asked to replace it." },
};

function where(a) {
  const episode = reqInt(a.episode, "episode", 1, 9999);
  const who = reqWho(a.who);
  const sn = optStr(a.short_number, 3);
  if (sn && !/^[0-9a-z]{1,3}$/i.test(sn)) throw new ToolError("short_number must be 1 to 3 letters or digits.");
  return { episode, who, short: sn, key: photoKey(episode, who, sn) };
}
async function guardExisting(env, w, replace) {
  if (!replace && (await env.PHOTOS.head(w.key))) throw new ToolError(`There is already a ${w.who} photo saved for ${w.short ? `Episode ${w.episode}, short ${w.short}` : `Episode ${w.episode}`}. Nothing was changed. If Ami wants it replaced, call again with replace_existing: true.`);
}

// Only public https addresses. Redirects are followed but the final address must also be https.
function checkUrl(u) {
  let url; try { url = new URL(u); } catch { throw new ToolError("That isn't a valid web address."); }
  const h = url.hostname.toLowerCase();
  if (url.protocol !== "https:") throw new ToolError("The address must start with https://");
  if (url.username || url.password) throw new ToolError("The address can't contain a username or password.");
  if (!h.includes(".") || /^[0-9.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|local|internal|lan)$/.test(h)) throw new ToolError("That address isn't a public website.");
  return url;
}

export const photoTools = [
  {
    name: "add_photo_from_url",
    description: "Saves a photo with an episode (or one short) by downloading it from a public https web address. Accepts PNG, WebP or JPEG up to 6 MB (best: a transparent PNG, head and shoulders). Will not overwrite a saved photo unless replace_existing is true. It does not make thumbnails, and it cannot read private or password-protected addresses. If the address can't be reached from here, use get_photo_upload_url instead.",
    inputSchema: { type: "object", properties: { ...place, url: { type: "string", description: "Public https address of the image file." } }, required: ["episode", "who", "url"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async handler(a, { env }) {
      const w = where(a);
      const url = checkUrl(String(a.url || ""));
      await guardExisting(env, w, a.replace_existing === true);
      let res;
      try { res = await fetch(url.toString(), { headers: { "User-Agent": "ConversationsWithAmi-Connector/1.0", Accept: "image/*" }, redirect: "follow" }); }
      catch { throw new ToolError("Couldn't reach that address."); }
      if (!res.ok) throw new ToolError(`That address answered ${res.status}.`);
      if (res.url) checkUrl(res.url);
      const declared = Number(res.headers.get("Content-Length") || 0);
      if (declared > MAX_PHOTO_BYTES) throw new ToolError("The photo must be under 6 MB.");
      const chunks = []; let total = 0; const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_PHOTO_BYTES) { await reader.cancel(); throw new ToolError("The photo must be under 6 MB."); }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total); let off = 0; for (const c of chunks) { bytes.set(c, off); off += c.length; }
      const type = sniffType(bytes);
      if (!type) throw new ToolError("That file isn't a PNG, WebP or JPEG image.");
      await env.PHOTOS.put(w.key, bytes, { httpMetadata: { contentType: type }, customMetadata: { savedBy: "connector-url", savedAt: new Date().toISOString() } });
      return { saved: true, episode: w.episode, who: w.who, short_number: w.short || null, type, bytes: total };
    },
  },
  {
    name: "get_photo_upload_url",
    description: "Reserves a place for one photo (the guest's or Ami's, for an episode or one short) and returns a one-time upload address valid 30 minutes. Send the image file to it with an HTTP PUT whose body is the raw file (PNG, WebP or JPEG, up to 6 MB). The address works once and only for that place. Will not reserve a place that already has a photo unless replace_existing is true. This tool itself uploads nothing.",
    inputSchema: { type: "object", properties: place, required: ["episode", "who"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async handler(a, { env, origin }) {
      const w = where(a);
      const replace = a.replace_existing === true;
      await guardExisting(env, w, replace);
      await ensureTables(env.DB);
      const token = randomToken();
      await env.DB.prepare("INSERT INTO connector_uploads (token_hash, key, replace, expires_at, used) VALUES (?,?,?,?,0)")
        .bind(await sha256Hex(token), w.key, replace ? 1 : 0, Math.floor(Date.now() / 1000) + 1800).run();
      return {
        upload_url: `${origin}/upload/${token}`, method: "PUT", body: "the raw image file", accepted: ["image/png", "image/webp", "image/jpeg"],
        max_bytes: MAX_PHOTO_BYTES, expires_in_minutes: 30, single_use: true,
        for: { episode: w.episode, who: w.who, short_number: w.short || null },
        example: `curl -X PUT --data-binary @photo.png ${origin}/upload/<token>`,
      };
    },
  },
];
