// Episode list and thumbnail tools. Drawing is done by renderMany() with the Studio's own drawing file.
import "../../../js/thumbnail-draw.js"; // sets globalThis.CWAThumb (themes and labels only; drawing happens in the browser)
import { renderMany } from "../render.js";
import { ensureTables } from "../log.js";
import { ToolError, reqInt, reqStr, optStr, photoKey, signedLink } from "../util.js";

const { THEMES, PILLAR_KEY } = globalThis.CWAThumb;
const KINDS = Object.keys(THEMES);
const SIZES = { wide: [1280, 720], square: [1080, 1080], short: [1080, 1920] };

const personPos = { type: "object", description: "Move/resize one person. dx and dy in pixels (-500 to 500; positive = right/down), s = size multiplier (0.4 to 2, 1 = normal).", properties: { dx: { type: "number" }, dy: { type: "number" }, s: { type: "number" } } };
const formatPos = { type: "object", properties: { guest: personPos, ami: personPos } };
const positionsSchema = { type: "object", description: "Optional. Per-thumbnail position and size of each person, like the Studio's 'Fit the photos' sliders. Anything left out stays at the default (0, 0, 1).", properties: { wide: formatPos, square: formatPos, short: formatPos } };

function cleanAdj(p) {
  const adj = {};
  for (const f of Object.keys(SIZES)) {
    adj[f] = {};
    for (const who of ["guest", "ami"]) {
      const v = (p && p[f] && p[f][who]) || {};
      const num = (x, lo, hi, d, name) => { if (x === undefined) return d; if (typeof x !== "number" || x < lo || x > hi) throw new ToolError(`positions.${f}.${who}.${name} must be a number from ${lo} to ${hi}.`); return x; };
      adj[f][who] = { dx: num(v.dx, -500, 500, 0, "dx"), dy: num(v.dy, -500, 500, 0, "dy"), s: num(v.s, 0.4, 2, 1, "s") };
    }
  }
  return adj;
}

async function photoDataUrl(env, key) {
  const o = await env.PHOTOS.get(key);
  if (!o) return null;
  const bytes = new Uint8Array(await o.arrayBuffer());
  let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:${o.httpMetadata?.contentType || "image/png"};base64,${btoa(s)}`;
}

const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

// Draws the requested formats for one episode (or one short) and saves them. Never overwrites: every run gets new file names.
async function makeSet(env, origin, o) {
  const T = THEMES[o.kind]; if (!T) throw new ToolError(`kind must be one of: ${KINDS.join(", ")}.`);
  const adj = cleanAdj(o.positions);
  const epKey = (who) => photoKey(o.episode, who);
  const get = async (who) => {
    const own = o.shortNumber && o.photoSource !== "episode" ? await photoDataUrl(env, photoKey(o.episode, who, o.shortNumber)) : null;
    if (own) return { url: own, from: "short" };
    if (o.photoSource === "short") return { url: null, from: "none" };
    const ep = await photoDataUrl(env, epKey(who));
    return { url: ep, from: ep ? "episode" : "none" };
  };
  const [g, a] = await Promise.all([get("guest"), get("ami")]);
  const d = { ep: String(o.episode), kind: o.kind, kindLabel: T.label, hook: o.hook, guest: o.guest, company: o.company, shortHook: o.shortHook || "" };
  const jobs = o.formats.map((fmt) => ({ fmt, d, guest: g.url, ami: a.url, adj }));
  const images = await renderMany(env, jobs);
  await ensureTables(env.DB);
  const t = stamp();
  const out = [];
  for (let i = 0; i < o.formats.length; i++) {
    const fmt = o.formats[i];
    const name = `ep-${o.episode}-${fmt}${fmt === "short" && o.shortNumber ? `-${o.shortNumber}` : ""}.png`;
    const key = `thumbnails/ep-${o.episode}/${t}-${name}`;
    await env.PHOTOS.put(key, images[i], { httpMetadata: { contentType: "image/png" }, customMetadata: { episode: String(o.episode), format: fmt } });
    await env.DB.prepare("INSERT INTO connector_thumbnails (created_at, episode, format, short_number, hook, key) VALUES (?,?,?,?,?,?)")
      .bind(new Date().toISOString(), String(o.episode), fmt, o.shortNumber || null, o.shortHook || o.hook, key).run();
    out.push({ format: fmt, file_name: name, width: SIZES[fmt][0], height: SIZES[fmt][1], url: await signedLink(env, origin, key), link_valid_days: 30 });
  }
  const missing = [];
  if (g.from === "none") missing.push("guest photo (a silhouette is shown)");
  if (a.from === "none") missing.push("Ami's photo (a silhouette is shown)");
  return { thumbnails: out, photos_used: { guest: g.from, ami: a.from }, ...(missing.length ? { missing_photos: missing } : {}) };
}

export const thumbnailTools = [
  {
    name: "list_episodes",
    description: "Lists the published episodes with what the Thumbnail Studio fills in from them: episode number, full title, hook (the title before the '|'), guest name, guest's company, kind of episode (which sets the thumbnail colour), publish date, link, and whether the guest photo and Ami's photo are already saved for that episode. Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
    async handler(_a, { env }) {
      const res = await fetch(`${env.SITE || "https://www.conversationswithami.com"}/api/episodes`, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new ToolError("Couldn't read the episode list from the website.");
      const list = ((await res.json()).episodes) || [];
      const eps = [];
      for (const e of list) {
        const parts = String(e.title || "").split("|"), who = parts.slice(1).join("|").trim(), comma = who.indexOf(",");
        const kind = PILLAR_KEY[String((e.pillars || [])[0] || "").toLowerCase()] || null;
        const n = Number.parseInt(e.episode, 10);
        eps.push({
          episode: n || e.episode, title: e.title, hook: (parts[0] || "").trim(),
          guest: comma >= 0 ? who.slice(0, comma).trim() : who, company: comma >= 0 ? who.slice(comma + 1).trim() : "",
          kind, kind_label: kind ? THEMES[kind].label : null, published: e.pubDate || null, link: e.link || null,
          has_guest_photo: n ? !!(await env.PHOTOS.head(photoKey(n, "guest"))) : false,
          has_ami_photo: n ? !!(await env.PHOTOS.head(photoKey(n, "ami"))) : false,
        });
      }
      return { episodes: eps, kinds: KINDS.map((k) => ({ kind: k, label: THEMES[k].label })) };
    },
  },
  {
    name: "make_episode_thumbnails",
    description: "Draws the three thumbnails for an episode with the same drawing code as the Thumbnail Studio page: Wide 1280x720, Square 1080x1080 and Short 1080x1920 (the Short uses the episode hook). Uses the guest photo and Ami's photo saved for that episode (a silhouette is drawn if one is missing, and the reply says so). Returns a link to each finished full-size PNG, valid 30 days. Always saves new files; it never replaces earlier ones. Does not publish anything.",
    inputSchema: { type: "object", properties: {
      episode: { type: "integer", description: "Episode number." },
      kind: { type: "string", enum: KINDS, description: "Kind of episode; sets the colour. peer=Peer story, literacy=Nuanced literacy, planning=Future planning, nottodo=What not to do, skills=Core skills." },
      hook: { type: "string", description: "The hook: the part of the episode title before the '|'. Up to 120 characters." },
      guest_name: { type: "string" }, company: { type: "string", description: "The guest's company." },
      positions: positionsSchema,
    }, required: ["episode", "kind", "hook"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async handler(a, { env, origin }) {
      return makeSet(env, origin, {
        episode: reqInt(a.episode, "episode", 1, 9999), kind: String(a.kind), hook: reqStr(a.hook, "hook", 120),
        guest: optStr(a.guest_name, 60), company: optStr(a.company, 60), positions: a.positions, formats: ["wide", "square", "short"],
      });
    },
  },
  {
    name: "make_short_thumbnail",
    description: "Draws ONE vertical Short thumbnail (1080x1920) from the Short template, with the short's own headline, named like ep-21-short-1.png. Photos: by default the short's own photos if saved (see get_photo_upload_url with short_number), otherwise the episode's pair; photo_source can force one. Returns a link to the finished PNG, valid 30 days. Always saves a new file. Does not publish anything.",
    inputSchema: { type: "object", properties: {
      episode: { type: "integer" }, short_number: { type: "string", description: "The short's number, 1 to 3 letters or digits; used in the file name." },
      headline: { type: "string", description: "This short's own headline, up to 120 characters." },
      kind: { type: "string", enum: KINDS, description: "Kind of episode; sets the colour." },
      guest_name: { type: "string" }, company: { type: "string" },
      photo_source: { type: "string", enum: ["auto", "short", "episode"], description: "auto (default): the short's own photos, else the episode's. short: only the short's own. episode: only the episode's." },
      positions: positionsSchema,
    }, required: ["episode", "short_number", "headline", "kind"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async handler(a, { env, origin }) {
      const sn = reqStr(a.short_number, "short_number", 3);
      if (!/^[0-9a-z]{1,3}$/i.test(sn)) throw new ToolError("short_number must be 1 to 3 letters or digits.");
      const headline = reqStr(a.headline, "headline", 120);
      return makeSet(env, origin, {
        episode: reqInt(a.episode, "episode", 1, 9999), kind: String(a.kind), hook: headline, shortHook: headline, shortNumber: sn,
        guest: optStr(a.guest_name, 60), company: optStr(a.company, 60), positions: a.positions, formats: ["short"],
        photoSource: ["short", "episode"].includes(a.photo_source) ? a.photo_source : "auto",
      });
    },
  },
  {
    name: "list_thumbnails",
    description: "Lists thumbnails already made through the connector, newest first (up to 60), each with a fresh 30-day link. Optionally only one episode. Read-only. Thumbnails downloaded from the Studio page by hand are not stored anywhere and don't appear here.",
    inputSchema: { type: "object", properties: { episode: { type: "integer", description: "Only this episode." } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async handler(a, { env, origin }) {
      await ensureTables(env.DB);
      const q = a.episode !== undefined
        ? env.DB.prepare("SELECT * FROM connector_thumbnails WHERE episode = ? ORDER BY id DESC LIMIT 60").bind(String(reqInt(a.episode, "episode", 1, 9999)))
        : env.DB.prepare("SELECT * FROM connector_thumbnails ORDER BY id DESC LIMIT 60");
      const { results } = await q.all();
      const items = [];
      for (const r of results || []) items.push({ made: r.created_at, episode: r.episode, format: r.format, short_number: r.short_number, hook: r.hook, url: await signedLink(env, origin, r.key) });
      return { thumbnails: items };
    },
  },
];
