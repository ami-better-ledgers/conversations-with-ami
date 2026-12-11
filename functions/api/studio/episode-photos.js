// /api/studio/episode-photos (behind Cloudflare Access, see _middleware.js)
//   GET ?episode=21                       -> { guest: "data:..." | null, ami: "data:..." | null }
//   PUT ?episode=21&who=guest|ami  body = the image file (png, webp or jpeg, up to 6 MB)
// Each episode keeps its own pair of photos in the R2 bucket bound as "PHOTOS" (key: episodes/<n>/<who>).
// There is deliberately no DELETE here.
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const MAX_BYTES = 6 * 1024 * 1024;

export function sniffType(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return "";
}
const toB64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

export async function onRequest(context) {
  const bucket = context.env.PHOTOS;
  if (!bucket) return json({ error: "Photo storage isn't connected yet." }, 503);
  const url = new URL(context.request.url);
  const ep = url.searchParams.get("episode") || "";
  if (!/^[0-9]{1,4}$/.test(ep)) return json({ error: "Episode number required." }, 400);
  const key = (who) => `episodes/${Number(ep)}/${who}`;

  try {
    if (context.request.method === "GET") {
      const out = {};
      for (const who of ["guest", "ami"]) {
        const o = await bucket.get(key(who));
        out[who] = o ? `data:${o.httpMetadata?.contentType || "image/png"};base64,${toB64(new Uint8Array(await o.arrayBuffer()))}` : null;
      }
      return json(out);
    }
    if (context.request.method === "PUT") {
      const who = url.searchParams.get("who");
      if (who !== "guest" && who !== "ami") return json({ error: "who must be guest or ami." }, 400);
      const bytes = new Uint8Array(await context.request.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_BYTES) return json({ error: "The photo must be under 6 MB." }, 400);
      const type = sniffType(bytes);
      if (!type) return json({ error: "Use a PNG, WebP or JPEG photo." }, 400);
      await bucket.put(key(who), bytes, { httpMetadata: { contentType: type }, customMetadata: { savedBy: String(context.data.studioUser || ""), savedAt: new Date().toISOString() } });
      return json({ ok: true });
    }
  } catch {
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
  return json({ error: "Method not allowed." }, 405);
}
