import {
  json,
  Fault,
  object,
  parse,
  workspace,
  str,
  createSop,
  listSops,
  getSop,
  updateSop,
  assign,
  listRuns,
} from "./domain.js";
const fields = {
  title: {
    type: "string",
    description: "Clear procedure title",
    maxLength: 120,
  },
  department: { type: "string", maxLength: 80 },
  description: { type: "string", maxLength: 1000 },
  steps: {
    type: "array",
    items: { type: "string", maxLength: 500 },
    minItems: 1,
    maxItems: 30,
  },
  status: { type: "string", enum: ["draft", "published"] },
};
const schema = (properties, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const TOOLS = [
  {
    name: "create_sop",
    description:
      "Save a standard operating procedure as a real editable draft in SOPFlow. Include concrete, actionable employee checklist steps. Defaults to draft for manager review.",
    inputSchema: schema(fields, ["title", "steps"]),
  },
  {
    name: "list_sops",
    description:
      "List saved procedures with IDs, status and steps in this workspace.",
    inputSchema: schema({}),
  },
  {
    name: "get_sop",
    description: "Read one procedure by its ID.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]),
  },
  {
    name: "update_sop",
    description:
      "Edit an existing procedure. Supply its ID and only the fields you want to change. Use published status to publish it.",
    inputSchema: schema({ id: { type: "string" }, ...fields }, ["id"]),
  },
  {
    name: "assign_sop",
    description:
      "Create a checklist assignment for an employee from a published procedure, taking a snapshot of its steps.",
    inputSchema: schema(
      {
        sop_id: { type: "string" },
        assignee: { type: "string" },
        due_date: {
          type: "string",
          description: "Optional YYYY-MM-DD deadline",
        },
      },
      ["sop_id", "assignee"],
    ),
  },
  {
    name: "list_assignments",
    description: "List employee checklists and their completion progress.",
    inputSchema: schema({}),
  },
];
async function callTool(db, w, name, args) {
  object(args);
  switch (name) {
    case "create_sop":
      return createSop(db, w, args, "Claude / MCP");
    case "list_sops":
      return listSops(db, w);
    case "get_sop":
      return getSop(db, w, str(args.id, "ID", 80));
    case "update_sop":
      return updateSop(db, w, str(args.id, "ID", 80), args);
    case "assign_sop":
      return assign(db, w, args);
    case "list_assignments":
      return listRuns(db, w);
    default:
      throw new Fault("Unknown tool");
  }
}
const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2026-07-28"];
async function mcp(req, db, token) {
  if (req.method === "GET" || req.method === "DELETE")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const origin = req.headers.get("origin");
  if (
    origin &&
    origin !== new URL(req.url).origin &&
    origin !== "https://claude.ai" &&
    origin !== "https://claude.com"
  )
    return json({ error: "Origin not allowed" }, 403);
  let w;
  try {
    w = await workspace(db, token);
  } catch (e) {
    return json({ error: e.message }, e.status || 400);
  }
  const protocol = req.headers.get("mcp-protocol-version");
  if (protocol && !versions.includes(protocol))
    return json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Unsupported MCP protocol version" },
      },
      400,
    );
  let msg;
  try {
    msg = await parse(req);
  } catch (e) {
    return json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: e.message } },
      400,
    );
  }
  const id = msg.id ?? null;
  const reply = (result) => json({ jsonrpc: "2.0", id, result });
  const error = (code, message) =>
    json({ jsonrpc: "2.0", id, error: { code, message } });
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return error(-32600, "Invalid Request");
  if (msg.method.startsWith("notifications/") || msg.id === undefined)
    return new Response(null, { status: 202 });
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion: versions.includes(msg.params?.protocolVersion)
          ? msg.params.protocolVersion
          : "2025-11-25",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "SOPFlow", version: "1.0.0" },
        instructions:
          "Create drafts; let the manager review and publish. All records are persisted in SOPFlow.",
      });
    case "server/discover":
      return reply({
        supportedVersions: ["2026-07-28"],
        capabilities: { tools: {} },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "resources/list":
      return reply({ resources: [] });
    case "prompts/list":
      return reply({ prompts: [] });
    case "tools/call":
      try {
        const data = await callTool(
          db,
          w.id,
          msg.params?.name,
          msg.params?.arguments || {},
        );
        return reply({
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          isError: false,
        });
      } catch (e) {
        return reply({
          content: [
            {
              type: "text",
              text: e instanceof Fault ? e.message : "Operation failed",
            },
          ],
          isError: true,
        });
      }
    default:
      return error(-32601, "Method not found");
  }
}

export { mcp, TOOLS };
