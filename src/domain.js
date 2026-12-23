const iso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      ...headers,
    },
  });
class Fault extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function str(v, label, max = 100, optional = false) {
  if (
    typeof v !== "string" ||
    v.trim().length > max ||
    (!optional && !v.trim())
  )
    throw new Fault(
      label +
        " must be " +
        (optional ? "at most " : "between 1 and ") +
        max +
        " characters",
    );
  return v.trim();
}
function stepList(v) {
  if (!Array.isArray(v) || !v.length || v.length > 30)
    throw new Fault("Provide 1 to 30 steps");
  return v.map((s, i) => str(s, "Step " + (i + 1), 500));
}
function statusValue(v) {
  if (!["draft", "published"].includes(v))
    throw new Fault("Status must be draft or published");
  return v;
}
function object(v) {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Fault("Expected an object");
  return v;
}
async function parse(req) {
  const body = await req.text();
  if (body.length > 100000) throw new Fault("Request too large", 413);
  try {
    return object(JSON.parse(body));
  } catch (e) {
    throw new Fault("Invalid JSON");
  }
}
function key() {
  return [...crypto.getRandomValues(new Uint8Array(24))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
async function hash(v) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
async function workspace(db, token) {
  if (!/^[a-f0-9]{48}$/.test(token || ""))
    throw new Fault("Workspace access link is invalid", 401);
  const id = await hash(token),
    w = await db
      .prepare("SELECT id,name,created_at FROM workspaces WHERE id=?")
      .bind(id)
      .first();
  if (!w) throw new Fault("Workspace not found", 404);
  return w;
}
function sopRow(r) {
  return { ...r, steps: JSON.parse(r.steps) };
}
function runRow(r) {
  return {
    ...r,
    steps: JSON.parse(r.steps),
    completed: JSON.parse(r.completed),
  };
}
async function listSops(db, w) {
  return (
    await db
      .prepare(
        "SELECT id,title,department,description,steps,status,source,created_at,updated_at FROM sops WHERE workspace_id=? ORDER BY updated_at DESC",
      )
      .bind(w)
      .all()
  ).results.map(sopRow);
}
async function getSop(db, w, id) {
  const r = await db
    .prepare(
      "SELECT id,title,department,description,steps,status,source,created_at,updated_at FROM sops WHERE id=? AND workspace_id=?",
    )
    .bind(id, w)
    .first();
  if (!r) throw new Fault("Procedure not found", 404);
  return sopRow(r);
}
async function listRuns(db, w) {
  return (
    await db
      .prepare(
        "SELECT id,sop_id,title,assignee,due_date,steps,completed,created_at FROM runs WHERE workspace_id=? ORDER BY created_at DESC",
      )
      .bind(w)
      .all()
  ).results.map(runRow);
}
async function createSop(db, w, data, source = "Manual") {
  object(data);
  const id = uid(),
    t = iso();
  const title = str(data.title, "Title", 120),
    department = str(data.department || "General", "Department", 80),
    description = str(data.description || "", "Description", 1000, true),
    steps = stepList(data.steps),
    status = statusValue(data.status || "draft");
  await db
    .prepare(
      "INSERT INTO sops (id,workspace_id,title,department,description,steps,status,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      id,
      w,
      title,
      department,
      description,
      JSON.stringify(steps),
      status,
      source,
      t,
      t,
    )
    .run();
  return getSop(db, w, id);
}
async function updateSop(db, w, id, data) {
  object(data);
  const old = await getSop(db, w, id),
    title = str(data.title ?? old.title, "Title", 120),
    department = str(data.department ?? old.department, "Department", 80),
    description = str(
      data.description ?? old.description,
      "Description",
      1000,
      true,
    ),
    steps = stepList(data.steps ?? old.steps),
    status = statusValue(data.status ?? old.status);
  await db
    .prepare(
      "UPDATE sops SET title=?,department=?,description=?,steps=?,status=?,updated_at=? WHERE id=? AND workspace_id=?",
    )
    .bind(
      title,
      department,
      description,
      JSON.stringify(steps),
      status,
      iso(),
      id,
      w,
    )
    .run();
  return getSop(db, w, id);
}
async function assign(db, w, data) {
  object(data);
  const s = await getSop(db, w, str(data.sop_id, "Procedure id", 80));
  if (s.status !== "published")
    throw new Fault("Publish the procedure before assigning it");
  const assignee = str(data.assignee, "Assignee", 100),
    due = str(data.due_date || "", "Due date", 10, true);
  if (
    due &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(due) ||
      Number.isNaN(Date.parse(due)) ||
      new Date(due).toISOString().slice(0, 10) !== due)
  )
    throw new Fault("Due date must be YYYY-MM-DD");
  const r = {
    id: uid(),
    sop_id: s.id,
    title: s.title,
    assignee,
    due_date: due,
    steps: s.steps,
    completed: [],
    created_at: iso(),
  };
  await db
    .prepare(
      "INSERT INTO runs (id,workspace_id,sop_id,title,assignee,due_date,steps,completed,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      r.id,
      w,
      r.sop_id,
      r.title,
      r.assignee,
      r.due_date,
      JSON.stringify(r.steps),
      "[]",
      r.created_at,
    )
    .run();
  return r;
}
async function setCompleted(db, w, id, index, checked) {
  const r = await db
    .prepare(
      "SELECT id,sop_id,title,assignee,due_date,steps,completed,created_at FROM runs WHERE id=? AND workspace_id=?",
    )
    .bind(id, w)
    .first();
  if (!r) throw new Fault("Checklist not found", 404);
  const run = runRow(r);
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= run.steps.length ||
    typeof checked !== "boolean"
  )
    throw new Fault("Invalid checklist step");
  const set = new Set(run.completed);
  checked ? set.add(index) : set.delete(index);
  run.completed = [...set].sort((a, b) => a - b);
  const result = await db
    .prepare(
      "UPDATE runs SET completed=? WHERE id=? AND workspace_id=? AND completed=?",
    )
    .bind(JSON.stringify(run.completed), id, w, r.completed)
    .run();
  if (result.meta?.changes === 0)
    throw new Fault("Checklist changed. Refresh and try again.", 409);
  return run;
}

export {
  iso,
  uid,
  json,
  Fault,
  str,
  stepList,
  statusValue,
  object,
  parse,
  key,
  hash,
  workspace,
  listSops,
  getSop,
  listRuns,
  createSop,
  updateSop,
  assign,
  setCompleted,
};
