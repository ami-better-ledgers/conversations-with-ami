// Every tool call is recorded: time, tool, what it was asked, what it did. Stored in D1 (table connector_log).
let ready = false;
export async function ensureTables(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS connector_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user TEXT, tool TEXT NOT NULL, asked TEXT, did TEXT, ok INTEGER NOT NULL, ms INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS connector_uploads (token_hash TEXT PRIMARY KEY, key TEXT NOT NULL, replace INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS connector_thumbnails (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, episode TEXT NOT NULL, format TEXT NOT NULL, short_number TEXT, hook TEXT, key TEXT NOT NULL)"),
  ]);
  ready = true;
}

// Keeps the log readable and free of photo data: long text is cut, photo/base64 fields are dropped.
export function sanitize(v, depth = 0) {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "string") return v.length > 400 ? `${v.slice(0, 400)}…[${v.length} characters]` : v;
  if (depth > 5) return "[deeper]";
  if (Array.isArray(v)) return v.slice(0, 40).map((x) => sanitize(x, depth + 1));
  if (typeof v === "object") {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = /base64|bytes|data_?url|secret|token/i.test(k) ? "[left out]" : sanitize(x, depth + 1);
    return out;
  }
  return String(v);
}

export async function logCall(env, { user, tool, asked, did, ok, ms }) {
  try {
    await ensureTables(env.DB);
    await env.DB.prepare("INSERT INTO connector_log (at, user, tool, asked, did, ok, ms) VALUES (?,?,?,?,?,?,?)")
      .bind(new Date().toISOString(), user || "", tool, JSON.stringify(sanitize(asked)), JSON.stringify(sanitize(did)), ok ? 1 : 0, ms ?? null).run();
  } catch { /* never let logging break a tool call */ }
}
