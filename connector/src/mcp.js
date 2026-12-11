// Minimal MCP server over "streamable HTTP": JSON-RPC in a POST, JSON back. No sessions, no streaming.
import { TOOLS } from "./tools/index.js";
import { logCall } from "./log.js";
import { ToolError, json } from "./util.js";

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function callTool(env, c, params) {
  const tool = TOOLS.find((t) => t.name === params?.name);
  if (!tool) return { error: rpcError(null, -32602, `Unknown tool: ${params?.name}`) };
  const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
  const t0 = Date.now();
  let out, ok = true;
  try {
    out = await tool.handler(args, { env, user: c.user, origin: c.origin });
  } catch (e) {
    ok = false;
    out = { error: e instanceof ToolError ? e.message : "Something went wrong running that tool." };
    if (!(e instanceof ToolError)) console.error(tool.name, e && e.stack || e);
  }
  await logCall(env, { user: c.user, tool: tool.name, asked: args, did: out, ok, ms: Date.now() - t0 });
  return { result: { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], isError: !ok } };
}

async function handleOne(env, c, msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg?.id, -32600, "Invalid request");
  const isNote = msg.id === undefined;
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return { jsonrpc: "2.0", id: msg.id, result: {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "conversations-with-ami-studio", version: "1.0.0" },
        instructions: "Tools for Ami's two Studio pages. Nothing here can send a newsletter to subscribers, delete anything, or publish to the website. Test emails go only to Ami.",
      } };
    }
    case "ping": return { jsonrpc: "2.0", id: msg.id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id: msg.id, result: { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) } };
    case "tools/call": {
      const r = await callTool(env, c, msg.params);
      return r.error ? { ...r.error, id: msg.id } : { jsonrpc: "2.0", id: msg.id, result: r.result };
    }
    default:
      return isNote ? null : rpcError(msg.id, -32601, "Method not found");
  }
}

export async function handleMcp(request, env, c) {
  if (request.method !== "POST") return new Response("POST only", { status: 405, headers: { Allow: "POST" } });
  let body;
  try { body = await request.json(); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleOne(env, c, m)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const out = await handleOne(env, c, body);
  return out ? json(out) : new Response(null, { status: 202 });
}
