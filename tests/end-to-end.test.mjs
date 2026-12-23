import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { newDb } from "pg-mem";
import { createApp } from "../app.js";
import { createSqliteAdapter, createPostgresAdapter } from "../src/db.js";
import { schema } from "../src/schema.js";

async function exercise(t, db) {
  const server = createApp(async () => db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  async function request(path, method = "GET", body, token, extraHeaders = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...extraHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /SOPFlow/);
  const health = (await request("/health")).body;
  assert.equal(health.status, "ok");
  assert.equal(health.ai, "none");
  assert.equal(health.database, db.mode);

  const w = (
    await request("/api/workspaces", "POST", {
      name: "Demo operations",
      sample: false,
    })
  ).body;
  const other = (
    await request("/api/workspaces", "POST", {
      name: "Other team",
      sample: false,
    })
  ).body;
  assert.match(w.token, /^[a-f0-9]{48}$/);
  assert.notEqual(w.token, other.token);
  const token = w.token,
    endpoint = "/connect/" + token + "/mcp";
  const rpc = async (method, params = {}, extraHeaders = {}) =>
    (
      await request(
        endpoint,
        "POST",
        {
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        },
        undefined,
        extraHeaders,
      )
    ).body;
  assert.equal(
    (await rpc("initialize", { protocolVersion: "2025-06-18" })).result
      .protocolVersion,
    "2025-06-18",
  );
  assert.equal((await rpc("tools/list")).result.tools.length, 6);
  assert.equal(
    (
      await request(endpoint, "POST", {
        jsonrpc: "2.0",
        method: "notifications/initialized",
      })
    ).status,
    202,
  );
  assert.equal((await request(endpoint)).status, 405);
  assert.equal(
    (
      await request(
        endpoint,
        "POST",
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        undefined,
        { Origin: "https://untrusted.example" },
      )
    ).status,
    403,
  );
  async function tool(name, args) {
    const r = await rpc("tools/call", { name, arguments: args });
    assert.equal(r.result.isError, false, JSON.stringify(r));
    return JSON.parse(r.result.content[0].text);
  }
  const sop = await tool("create_sop", {
    title: "Customer onboarding",
    department: "Customer Success",
    description: "Welcome a new customer",
    steps: ["Verify details", "Book kickoff", "Assign owner"],
  });
  assert.equal(sop.status, "draft");
  assert.equal(sop.source, "Claude / MCP");
  assert.equal((await tool("get_sop", { id: sop.id })).title, sop.title);
  assert.equal((await tool("list_sops", {})).length, 1);
  let dashboard = (await request("/api/dashboard", "GET", undefined, token))
    .body;
  assert.equal(dashboard.sops[0].id, sop.id);
  assert.equal(
    (
      await request(
        "/api/sops/" + sop.id,
        "PATCH",
        { title: "Other tenant" },
        other.token,
      )
    ).status,
    404,
  );
  assert.equal(
    (await request("/api/sops/" + sop.id, "PATCH", { steps: [] }, token))
      .status,
    400,
  );
  assert.equal(
    (
      await request(
        "/api/runs",
        "POST",
        { sop_id: sop.id, assignee: "A" },
        token,
      )
    ).status,
    400,
  );
  const edited = (
    await request(
      "/api/sops/" + sop.id,
      "PATCH",
      {
        title: "Onboarding revision",
        status: "published",
        steps: ["Confirm customer", "Schedule kickoff"],
      },
      token,
    )
  ).body;
  assert.equal(edited.status, "published");
  const run = (
    await request(
      "/api/runs",
      "POST",
      { sop_id: sop.id, assignee: "Test Employee", due_date: "2027-01-03" },
      token,
    )
  ).body;
  assert.equal(run.steps.length, 2);
  const toolRun = await tool("assign_sop", {
    sop_id: sop.id,
    assignee: "Another Employee",
  });
  assert.equal(toolRun.steps.length, 2);
  assert.equal((await tool("list_assignments", {})).length, 2);
  await tool("update_sop", { id: sop.id, steps: ["New version"] });
  assert.equal(
    (
      await request(
        "/api/runs/" + run.id,
        "PATCH",
        { index: 9, checked: true },
        token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        "/api/runs/" + run.id,
        "PATCH",
        { index: 0, checked: true },
        other.token,
      )
    ).status,
    404,
  );
  assert.deepEqual(
    (
      await request(
        "/api/runs/" + run.id,
        "PATCH",
        { index: 0, checked: true },
        token,
      )
    ).body.completed,
    [0],
  );
  assert.deepEqual(
    (
      await request(
        "/api/runs/" + run.id,
        "PATCH",
        { index: 1, checked: true },
        token,
      )
    ).body.completed,
    [0, 1],
  );
  dashboard = (await request("/api/dashboard", "GET", undefined, token)).body;
  const saved = dashboard.runs.find((r) => r.id === run.id);
  assert.equal(saved.steps.length, 2);
  assert.deepEqual(saved.completed, [0, 1]);
  assert.equal(
    (await request("/api/sops/" + sop.id, "DELETE", undefined, token)).status,
    200,
  );
  dashboard = (await request("/api/dashboard", "GET", undefined, token)).body;
  assert.equal(dashboard.sops.length, 0);
  assert.equal(dashboard.runs.length, 2);
  assert.equal((await request("/api/dashboard")).status, 401);
  assert.equal(
    (await request("/api/dashboard", "GET", undefined, other.token)).body.sops
      .length,
    0,
  );
  assert.equal(
    (await rpc("tools/call", { name: "not_a_tool", arguments: {} })).result
      .isError,
    true,
  );
  const manual = (
    await request(
      "/api/sops",
      "POST",
      { title: "Manual procedure", steps: ["Manual step"] },
      token,
    )
  ).body;
  assert.equal(manual.source, "Manual");
  return { token, manual, run };
}

test("SQLite: complete HTTP/MCP flow and on-disk persistence", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "sopflow-test-"));
  const filename = join(directory, "test.sqlite");
  const db = createSqliteAdapter(filename);
  const result = await exercise(t, db);
  const reopened = new DatabaseSync(filename);
  assert.equal(
    reopened.prepare("SELECT title FROM sops WHERE id=?").get(result.manual.id)
      .title,
    "Manual procedure",
  );
  assert.deepEqual(
    JSON.parse(
      reopened
        .prepare("SELECT completed FROM runs WHERE id=?")
        .get(result.run.id).completed,
    ),
    [0, 1],
  );
  reopened.close();
  t.after(() => {
    rmSync(directory, { recursive: true, force: true });
  });
});

test("PostgreSQL adapter: the same workflow using an in-memory PostgreSQL emulator", async (t) => {
  const mem = newDb();
  for (const statement of schema) mem.public.none(statement);
  const { Pool } = mem.adapters.createPg();
  await exercise(t, createPostgresAdapter(new Pool()));
});
