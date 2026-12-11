// The ONE-test-email sender, kept apart from the broadcast code on purpose: the connector imports
// this file and never studio-send.js, so it has no code path to the subscriber list.
import { renderEmail } from "./newsletter-template.js";

export const POSTAL_ADDRESS = "Conversations with Ami, c/o Better Ledgers Inc., 3611 14th Ave Suite 371, Brooklyn, NY 11218";
export const DEFAULT_FROM = "Still Building with Ami <newsletter@conversationswithami.com>";
export const DEFAULT_REPLY_TO = "ami@conversationswithami.com";
export const SITE = "https://www.conversationswithami.com";

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

// One copy to one address. Unsubscribe points at the newsletter page (tests aren't broadcasts).
export async function sendTest(env, issue, to) {
  if (!env.RESEND_API_KEY) return { ok: false, error: "Resend isn't configured." };
  let html = renderEmail(issue, { baseUrl: SITE });
  html = html.replace("{{postal_address}}", esc(POSTAL_ADDRESS)).replace("{{unsubscribe_url}}", `${SITE}/newsletter`);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.RESEND_FROM || DEFAULT_FROM, to: [to], reply_to: env.RESEND_REPLY_TO || DEFAULT_REPLY_TO,
      subject: `[TEST] ${issue.title}`, html,
    }),
  });
  const data = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, id: data.id } : { ok: false, error: "Resend couldn't send the test." };
}
