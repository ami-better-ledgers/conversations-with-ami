// Newsletter tools. They reuse the Studio's own code (validation, storage, email design, test sending).
// There is deliberately NO tool here that sends to subscribers, deletes, or touches Resend's audience.
import { listIssues, getIssue, normalizeIssue, saveDraft } from "../../../functions/_lib/studio-issues.js";
import { renderEmail } from "../../../functions/_lib/newsletter-template.js";
import { structureNotes } from "../../../functions/_lib/studio-structure.js";
import { sendTest, POSTAL_ADDRESS, SITE, esc } from "../../../functions/_lib/studio-sender.js";
import { ToolError, reqInt, signedLink } from "../util.js";

const section = (links) => ({
  type: "object",
  description: links ? "The 'From the Conversation' section." : "A newsletter section.",
  properties: {
    headline: { type: "string", description: "Specific headline, sentence case." },
    paragraphs: { type: "array", description: "Paragraphs in order. Each is a plain string, or {\"quote\": \"...\"} for one highlighted pull-quote.", items: {} },
    takeaway: { type: "string", description: "One standalone line (under 30 words) ending the section." },
    ...(links ? {
      episodeUrl: { type: "string", description: "Link for the episode button (https)." }, episodeLabel: { type: "string", description: "Text on the episode button." },
      clipUrl: { type: "string", description: "Link for the short-clip button (https)." }, clipLabel: { type: "string", description: "Text on the clip button." },
    } : {}),
  },
});
const issueProps = {
  title: { type: "string", description: "Issue title in sentence case. It is also the email subject." },
  date: { type: "string", description: "Issue date as YYYY-MM-DD." },
  conversation: section(true),
  thinking: { ...section(false), description: "The 'What I'm Thinking' section." },
  build: { ...section(false), description: "The 'From the Build' section." },
};

const summarize = (i) => ({ number: i.number, title: i.title, date: i.date, status: i.status });
const MARK = "Made through the Claude connector. Not sent to anyone.";

async function loadDraft(env, number) {
  const saved = await getIssue(env.DB, number);
  if (!saved) throw new ToolError(`Issue ${number} doesn't exist.`);
  return saved;
}

export const newsletterTools = [
  {
    name: "list_issues",
    description: "Lists every newsletter issue (Still Building with Ami) with its number, title, date and status: 'draft' or 'sent'. Read-only. Does not return the issue text; use get_issue for that.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async handler(_a, { env }) { return { issues: (await listIssues(env.DB)).map(summarize) }; },
  },
  {
    name: "get_issue",
    description: "Returns one newsletter issue in full: title, date, status, the three sections (From the Conversation, What I'm Thinking, From the Build), the episode and clip button text and links, and whether it was made through the connector. Read-only.",
    inputSchema: { type: "object", properties: { number: { type: "integer", description: "The issue number." } }, required: ["number"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async handler(a, { env }) {
      const issue = await loadDraft(env, reqInt(a.number, "number", 1, 9999));
      return { issue };
    },
  },
  {
    name: "structure_notes",
    description: "Runs the Studio's 'Structure with Claude' step: turns rough notes (plus an optional guest name, episode link and short-clip link) into a draft issue with the three sections. It returns the result and a list of gaps the notes didn't cover. It does NOT save anything; to keep the result, pass it to create_issue_draft. It never invents facts beyond the notes. Uses Ami's Anthropic account for one model call.",
    inputSchema: { type: "object", properties: {
      notes: { type: "string", description: "Rough notes or a transcript excerpt. At least a few sentences." },
      guest: { type: "string" }, episodeUrl: { type: "string" }, clipUrl: { type: "string" },
      number: { type: "integer", description: "Issue number, if known." }, date: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
    }, required: ["notes"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
    async handler(a, { env }) {
      const r = await structureNotes(env, a);
      if (r.status !== 200) throw new ToolError(r.body.error || "Couldn't structure the notes.");
      return { ...r.body, saved: false, note: "Nothing was saved. Use create_issue_draft to keep it." };
    },
  },
  {
    name: "create_issue_draft",
    description: "Creates a NEW newsletter issue as a draft, marked as made through the connector. Fails if that issue number already exists (it never replaces an issue). Only number, title and date are required to save; incomplete sections are allowed while writing, and the result lists problems and warnings. It does not send anything to anyone and does not publish.",
    inputSchema: { type: "object", properties: { number: { type: "integer", description: "New issue number. Must not exist yet." }, ...issueProps }, required: ["number", "title", "date"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async handler(a, { env }) {
      const { issue, problems, warnings } = normalizeIssue({ ...a, source: "connector" });
      const blocking = problems.filter((p) => /number|Title|Date/.test(p));
      if (blocking.length) throw new ToolError(blocking.join(" "));
      if (await getIssue(env.DB, issue.number)) throw new ToolError(`Issue ${issue.number} already exists. This tool only creates new issues. To change a draft Ami names, use update_issue_draft.`);
      const r = await saveDraft(env.DB, issue);
      if (!r.ok) throw new ToolError(r.error);
      return { saved: true, status: "draft", marked: MARK, number: issue.number, problems, warnings };
    },
  },
  {
    name: "update_issue_draft",
    description: "Changes a DRAFT issue that Ami has named by number. Only the fields you pass change; sections are merged field by field (pass the full 'paragraphs' list to replace paragraphs). Refuses sent issues. You must set ami_named_this_issue to true, which means Ami herself told you this issue number in this conversation. Never use it on an issue Ami did not name. It does not send or publish anything.",
    inputSchema: { type: "object", properties: {
      number: { type: "integer" }, ami_named_this_issue: { type: "boolean", description: "Must be true: Ami named this exact issue number." }, ...issueProps,
    }, required: ["number", "ami_named_this_issue"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    async handler(a, { env }) {
      if (a.ami_named_this_issue !== true) throw new ToolError("Not changed. Ask Ami which issue to change, then set ami_named_this_issue to true.");
      const number = reqInt(a.number, "number", 1, 9999);
      const cur = await loadDraft(env, number);
      if (cur.status !== "draft") throw new ToolError("That issue was already sent and can't be changed.");
      const merged = { ...cur };
      for (const k of ["title", "date"]) if (a[k] !== undefined) merged[k] = a[k];
      for (const k of ["conversation", "thinking", "build"]) if (a[k] && typeof a[k] === "object") merged[k] = { ...(cur[k] || {}), ...a[k] };
      const { issue, problems, warnings } = normalizeIssue({ ...merged, number });
      const blocking = problems.filter((p) => /number|Title|Date/.test(p));
      if (blocking.length) throw new ToolError(blocking.join(" "));
      const r = await saveDraft(env.DB, issue);
      if (!r.ok) throw new ToolError(r.error);
      return { saved: true, number, status: "draft", problems, warnings };
    },
  },
  {
    name: "preview_issue",
    description: "Renders the saved draft exactly as the email would look (same design as the Studio preview) and returns a link to view it in a browser, valid 30 days. Set include_html to true to also get the email's HTML in the reply (long). Read-only for the issue; it stores only the preview file. Does not send anything.",
    inputSchema: { type: "object", properties: { number: { type: "integer" }, include_html: { type: "boolean", description: "Also return the HTML. Default false." } }, required: ["number"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async handler(a, { env, origin }) {
      const number = reqInt(a.number, "number", 1, 9999);
      const { issue, problems, warnings } = normalizeIssue(await loadDraft(env, number));
      let html = renderEmail({ ...issue, number }, { baseUrl: env.SITE || SITE });
      html = html.replace("{{postal_address}}", esc(POSTAL_ADDRESS)).replace("{{unsubscribe_url}}", "#unsubscribe-link-appears-here");
      const key = `previews/issue-${number}-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}.html`;
      await env.PHOTOS.put(key, html, { httpMetadata: { contentType: "text/html; charset=utf-8" } });
      return { number, preview_url: await signedLink(env, origin, key), problems, warnings, ...(a.include_html ? { html } : {}) };
    },
  },
  {
    name: "send_test_email",
    description: "Sends ONE test copy of a saved draft (subject starts with [TEST]) to Ami's own address, which is fixed on the server. This tool takes no address, so it cannot email anyone else. It cannot send to subscribers, and it does not change the issue. Refuses an issue that still has blocking problems or was already sent.",
    inputSchema: { type: "object", properties: { number: { type: "integer" } }, required: ["number"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    async handler(a, { env }) {
      const number = reqInt(a.number, "number", 1, 9999);
      const saved = await loadDraft(env, number);
      if (saved.status !== "draft") throw new ToolError("That issue was already sent.");
      const { issue, problems, warnings } = normalizeIssue(saved);
      if (problems.length) throw new ToolError("Fix these first: " + problems.join(" "));
      const to = String(env.TEST_EMAIL_TO || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new ToolError("The test address isn't set up (TEST_EMAIL_TO).");
      const r = await sendTest(env, issue, to);
      if (!r.ok) throw new ToolError(r.error);
      return { sent: true, to: to.replace(/^(.).*(@.*)$/, "$1•••$2"), subject: `[TEST] ${issue.title}`, warnings };
    },
  },
];
