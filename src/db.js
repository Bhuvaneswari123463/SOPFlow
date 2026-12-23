import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import pg from "pg";
import { schema } from "./schema.js";

const { Pool } = pg;
let databasePromise;
export class DatabaseConfigurationError extends Error {}

export function createSqliteAdapter(filename) {
  if (filename !== ":memory:")
    mkdirSync(dirname(resolve(filename)), { recursive: true });
  const sqlite = new DatabaseSync(filename);
  sqlite.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  if (filename !== ":memory:") sqlite.exec("PRAGMA journal_mode = WAL;");
  for (const sql of schema) sqlite.exec(sql);
  return {
    mode: "sqlite",
    prepare(sql) {
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async first() {
          return sqlite.prepare(sql).get(...values) || null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...values) };
        },
        async run() {
          return {
            meta: {
              changes: Number(sqlite.prepare(sql).run(...values).changes),
            },
          };
        },
      };
    },
    async close() {
      sqlite.close();
    },
  };
}

// Domain queries use ? placeholders (SQLite). Convert these parameter
// placeholders to PostgreSQL $1, $2, ... without interpolating user values.
// Every query in src/domain.js / src/api.js is static SQL with no literal '?'.
export function toPostgres(sql) {
  let position = 0;
  return sql.replace(/\?/g, () => "$" + ++position);
}

export function createPostgresAdapter(pool) {
  return {
    mode: "postgres",
    prepare(sql) {
      let values = [];
      const statement = toPostgres(sql);
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async first() {
          return (await pool.query(statement, values)).rows[0] || null;
        },
        async all() {
          return { results: (await pool.query(statement, values)).rows };
        },
        async run() {
          return {
            meta: { changes: (await pool.query(statement, values)).rowCount },
          };
        },
      };
    },
    async close() {
      await pool.end();
    },
  };
}

async function initPostgres(url) {
  // SSL settings are preserved from the hosted provider connection string.
  const pool = new Pool({
    connectionString: url,
    max: 4,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("A PostgreSQL idle connection failed."));
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    // Serializes schema setup during concurrent serverless cold starts.
    await client.query("SELECT pg_advisory_xact_lock(644202601)");
    for (const sql of schema) await client.query(sql);
    await client.query("COMMIT");
    return createPostgresAdapter(pool);
  } catch (err) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (client) {
      client.release();
      client = undefined;
    }
    await pool.end().catch(() => {});
    throw err;
  } finally {
    if (client) client.release();
  }
}

export async function getDatabase() {
  if (!databasePromise) {
    databasePromise = (async () => {
      if (process.env.DATABASE_URL?.trim())
        return initPostgres(process.env.DATABASE_URL.trim());
      // Vercel filesystem is ephemeral. Never silently fall back to SQLite.
      if (process.env.VERCEL === "1" || process.env.VERCEL_ENV) {
        throw new DatabaseConfigurationError(
          "Set DATABASE_URL in Vercel Environment Variables and redeploy.",
        );
      }
      return createSqliteAdapter(
        process.env.SQLITE_PATH || "data/sopflow.sqlite",
      );
    })();
  }
  try {
    return await databasePromise;
  } catch (err) {
    databasePromise = undefined;
    throw err;
  }
}
