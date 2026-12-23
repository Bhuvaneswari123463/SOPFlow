import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createSqliteAdapter } from "../src/db.js";
import { createApp } from "../app.js";

test("Official MCP TypeScript SDK connects, discovers tools and creates a stored SOP", async () => {
  const db = createSqliteAdapter(":memory:");
  const server = createApp(async () => db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const w = await fetch(base + "/api/workspaces", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "SDK verification", sample: false }),
  }).then((r) => r.json());
  const client = new Client({ name: "SOPFlow SDK test", version: "1.0.0" });
  try {
    const transport = new StreamableHTTPClientTransport(
      new URL(base + "/connect/" + w.token + "/mcp"),
    );
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 6);
    const result = await client.callTool({
      name: "create_sop",
      arguments: {
        title: "Official SDK smoke test",
        steps: ["Confirm real record"],
      },
    });
    assert.equal(result.isError, false);
    const data = JSON.parse(result.content[0].text);
    const dash = await fetch(base + "/api/dashboard", {
      headers: { Authorization: "Bearer " + w.token },
    }).then((r) => r.json());
    assert.equal(dash.sops[0].id, data.id);
  } finally {
    await client.close().catch(() => {});
    await new Promise((r) => server.close(r));
    await db.close();
  }
});
