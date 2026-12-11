import { checkStudioAuth } from "../functions/_lib/studio-auth.js";
const mk = (host, headers = {}, env = {}) => checkStudioAuth({ request: new Request(`https://${host}/mcp`, { headers }), env: { ACCESS_TEAM_DOMAIN: "t.cloudflareaccess.com", ACCESS_AUD: "aud", STUDIO_ALLOWED_EMAILS: "me@x.com", ...env }, data: {} });
const show = async (label, p) => { const r = await p; console.log(label.padEnd(46), r ? r.status : "ALLOWED"); };
await show("no token", mk("mcp.conversationswithami.com"));
await show("garbage token", mk("mcp.conversationswithami.com", { "Cf-Access-Jwt-Assertion": "a.b.c" }));
await show("dev bypass flag on a real host", mk("mcp.conversationswithami.com", {}, { STUDIO_DEV_BYPASS: "1" }));
await show("Access settings missing", mk("mcp.conversationswithami.com", {}, { ACCESS_AUD: "" }));
