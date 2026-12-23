import {
  json,
  Fault,
  parse,
  key,
  hash,
  str,
  iso,
  createSop,
  workspace,
  listSops,
  listRuns,
  updateSop,
  getSop,
  assign,
  setCompleted,
} from "./domain.js";
const sample = {
  title: "New employee onboarding",
  department: "People operations",
  description: "A consistent first-day experience for every new team member.",
  steps: [
    "Confirm employee details and joining date",
    "Prepare laptop and account access",
    "Introduce the employee to their manager and team",
    "Review company policies and security guidelines",
    "Schedule the first-week check-in",
  ],
  status: "published",
};
async function api(req, db, url) {
  const path = url.pathname;
  const method = req.method;
  if (path === "/api/workspaces" && method === "POST") {
    const data = await parse(req);
    const token = key(),
      id = await hash(token),
      name = str(data.name || "My workspace", "Workspace name", 80);
    await db
      .prepare("INSERT INTO workspaces (id,name,created_at) VALUES (?,?,?)")
      .bind(id, name, iso())
      .run();
    if (data.sample !== false) await createSop(db, id, sample, "Sample");
    return json({ token, name }, 201);
  }
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  const w = await workspace(db, token);
  if (path === "/api/dashboard" && method === "GET")
    return json({
      name: w.name,
      sops: await listSops(db, w.id),
      runs: await listRuns(db, w.id),
    });
  if (path === "/api/sops" && method === "POST")
    return json(await createSop(db, w.id, await parse(req)), 201);
  if (path === "/api/runs" && method === "POST")
    return json(await assign(db, w.id, await parse(req)), 201);
  let match = path.match(/^\/api\/sops\/([^/]+)$/);
  if (match) {
    if (method === "PATCH")
      return json(await updateSop(db, w.id, match[1], await parse(req)));
    if (method === "DELETE") {
      await getSop(db, w.id, match[1]);
      await db
        .prepare("DELETE FROM sops WHERE id=? AND workspace_id=?")
        .bind(match[1], w.id)
        .run();
      return json({ ok: true });
    }
  }
  match = path.match(/^\/api\/runs\/([^/]+)$/);
  if (match && method === "PATCH") {
    const d = await parse(req);
    return json(await setCompleted(db, w.id, match[1], d.index, d.checked));
  }
  throw new Fault("Route not found", 404);
}

export { api };
