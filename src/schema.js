// Both databases use this portable schema. TEXT stores JSON arrays for simple,
// consistent serialization. Migrations are idempotent for this MVP.
export const schema = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sops (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    title TEXT NOT NULL, department TEXT NOT NULL, description TEXT NOT NULL,
    steps TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS sops_workspace ON sops(workspace_id, updated_at)",
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    sop_id TEXT NOT NULL, title TEXT NOT NULL, assignee TEXT NOT NULL,
    due_date TEXT NOT NULL, steps TEXT NOT NULL, completed TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS runs_workspace ON runs(workspace_id, created_at)",
];
