import { readFileSync } from "node:fs";
import { join } from "node:path";
import { json, Fault } from "./domain.js";
import { api } from "./api.js";
import { mcp } from "./mcp.js";

const PAGE = readFileSync(join(process.cwd(), "src", "index.html"), "utf8");
const html = () =>
  new Response(PAGE, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
    },
  });

export async function handleRequest(req, getDb) {
  const url = new URL(req.url);
  try {
    if (url.pathname === "/" && req.method === "GET") return html();
    if (url.pathname === "/favicon.ico")
      return new Response(null, { status: 204 });
    if (url.pathname === "/health") {
      const db = await getDb();
      await db.prepare("SELECT 1 AS ok").first();
      return json({
        status: "ok",
        app: "SOPFlow",
        database: db.mode,
        ai: "none",
      });
    }
    const conn = url.pathname.match(/^\/connect\/([a-f0-9]{48})\/mcp\/?$/);
    if (conn) return await mcp(req, await getDb(), conn[1]);
    if (url.pathname.startsWith("/api/"))
      return await api(req, await getDb(), url);
    return json({ error: "Not found" }, 404);
  } catch (err) {
    // Avoid logging database credentials or request capability tokens.
    if (err instanceof Fault) return json({ error: err.message }, err.status);
    if (
      err.name === "DatabaseConfigurationError" ||
      err.constructor?.name === "DatabaseConfigurationError"
    )
      return json({ error: err.message }, 503);
    console.error(
      "SOPFlow operation failed:",
      err?.code || err?.name || "unknown",
    );
    return json(
      { error: "Server operation failed. Check database configuration." },
      500,
    );
  }
}
