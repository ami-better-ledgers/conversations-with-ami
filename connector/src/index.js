// Claude connector for the Studio pages (a remote MCP server).
//   /mcp        the MCP endpoint. Needs a Cloudflare Access sign-in as the one allowed email.
//   /upload/... one-time photo upload addresses handed out by a tool (the token in the address is the key)
//   /f/...      signed, expiring links to finished thumbnails and previews
// Cloudflare Access must let /upload/* and /f/* through without a login (see SETUP.md); they check their own tokens.
import { checkStudioAuth } from "../../functions/_lib/studio-auth.js";
import { handleMcp } from "./mcp.js";
import { handleUpload, handleFile } from "./files.js";
import { json } from "./util.js";

async function authenticate(request, env) {
  if (!env.ALLOWED_EMAIL) return { denied: json({ error: "The connector isn't set up yet (ALLOWED_EMAIL is missing)." }, 503) };
  // Same verified-Access-token check the Studio uses, with only this one email allowed.
  const context = { request, env: { ...env, STUDIO_ALLOWED_EMAILS: env.ALLOWED_EMAIL }, data: {} };
  const denied = await checkStudioAuth(context);
  return denied ? { denied } : { user: context.data.studioUser };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/upload/")) return handleUpload(request, env, url);
    if (url.pathname.startsWith("/f/")) return handleFile(request, env, url);
    if (url.pathname === "/mcp") {
      const a = await authenticate(request, env);
      if (a.denied) return a.denied;
      return handleMcp(request, env, { user: a.user, origin: env.PUBLIC_BASE || url.origin });
    }
    return new Response("Not found", { status: 404 });
  },
};
