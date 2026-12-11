// Sending helpers for the newsletter studio (Resend).
import { renderEmail } from "./newsletter-template.js";

import { POSTAL_ADDRESS, DEFAULT_FROM, DEFAULT_REPLY_TO, SITE, esc, sendTest } from "./studio-sender.js";
export { POSTAL_ADDRESS, sendTest };

async function resend(env, path, body) {
  const res = await fetch(`https://api.resend.com${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// A Broadcast to the whole segment. Resend fills {{{RESEND_UNSUBSCRIBE_URL}}} per recipient.
export async function sendBroadcast(env, issue) {
  if (!env.RESEND_API_KEY || !env.RESEND_SEGMENT_ID) return { ok: false, error: "Resend isn't configured." };
  let html = renderEmail(issue, { baseUrl: SITE });
  html = html.replace("{{postal_address}}", esc(POSTAL_ADDRESS)).replace("{{unsubscribe_url}}", "{{{RESEND_UNSUBSCRIBE_URL}}}");
  const created = await resend(env, "/broadcasts", {
    segment_id: env.RESEND_SEGMENT_ID, from: env.RESEND_FROM || DEFAULT_FROM, reply_to: env.RESEND_REPLY_TO || DEFAULT_REPLY_TO,
    subject: issue.title, name: `Still Building Issue ${String(issue.number).padStart(2, "0")}`, html,
  });
  if (!created.ok || !created.data.id) return { ok: false, error: "Resend couldn't create the broadcast." };
  const sent = await resend(env, `/broadcasts/${created.data.id}/send`, {});
  if (!sent.ok) return { ok: false, error: "The broadcast was created in Resend but didn't send. Check Resend before retrying.", broadcastId: created.data.id };
  return { ok: true, broadcastId: created.data.id };
}
