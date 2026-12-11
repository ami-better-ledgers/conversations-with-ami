// POST /api/studio/structure  { notes, number?, guest?, episodeUrl?, clipUrl? }
// Turns Ami's rough notes or a transcript excerpt into a structured Still Building issue,
// following the brand rules. Uses only what is in the notes: no invented facts or quotes.
// Needs ANTHROPIC_API_KEY (already used for episode summaries).
import { structureNotes } from "../../_lib/studio-structure.js";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequestPost(context) {
  let body;
  try { body = await context.request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const r = await structureNotes(context.env, body);
  return json(r.body, r.status);
}

export async function onRequest() {
  return json({ error: "Method not allowed." }, 405);
}
