// Run with the local app already running: npm run test:mcp
// For Vercel: npm run test:mcp -- https://YOUR-PROJECT.vercel.app
// This creates a NEW fictional isolated workspace, not the user's real data.
import assert from "node:assert/strict";
const base = (process.argv[2] || "http://127.0.0.1:3000").replace(/\/$/, "");
async function call(path, body, token) {
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(r.status + " " + text);
  return text ? JSON.parse(text) : null;
}
try {
  const health = await call("/health");
  console.log("Database:", health.database);
  const workspace = await call("/api/workspaces", {
    name: "MCP Test Workspace",
    sample: false,
  });
  const token = workspace.token,
    endpoint = "/connect/" + token + "/mcp";
  const rpc = async (method, params = {}) =>
    (await call(endpoint, { jsonrpc: "2.0", id: 1, method, params })).result;
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "SOPFlow test client", version: "1.0.0" },
  });
  console.log("MCP initialized:", init.serverInfo.name);
  await call(endpoint, { jsonrpc: "2.0", method: "notifications/initialized" });
  const list = await rpc("tools/list");
  console.log("MCP tools:", list.tools.map((t) => t.name).join(", "));
  const response = await rpc("tools/call", {
    name: "create_sop",
    arguments: {
      title: "MCP test procedure",
      department: "Operations",
      description: "Synthetic record from a test client, not Claude",
      steps: [
        "Check the request",
        "Save the procedure",
        "Verify the dashboard",
      ],
    },
  });
  assert.equal(response.isError, false, JSON.stringify(response));
  const saved = JSON.parse(response.content[0].text);
  const dashboard = await call("/api/dashboard", undefined, token);
  assert.ok(dashboard.sops.some((s) => s.id === saved.id));
  console.log(
    "PASS: MCP created a real database record visible through the dashboard API.",
  );
  console.log("View test workspace:", base + "/#workspace=" + token);
  console.log("This is a protocol smoke test, not a real Claude conversation.");
} catch (error) {
  console.error("MCP test failed:", error.message);
  console.error(
    "Start the app first with npm run dev, or pass your public deployment URL.",
  );
  process.exitCode = 1;
}
