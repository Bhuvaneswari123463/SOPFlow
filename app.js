// Vercel auto-detects the exported Express app. Local start is separate.
import express from "express";
import { getDatabase } from "./src/db.js";
import { handleRequest } from "./src/service.js";

export function createApp(getDb = getDatabase) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.raw({ type: () => true, limit: "100kb" }));
  app.use(async (req, res) => {
    try {
      const proto = process.env.VERCEL === "1" ? "https" : req.protocol;
      const url = new URL(
        req.originalUrl || req.url,
        proto + "://" + req.get("host"),
      );
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(name, value);
        else if (Array.isArray(value)) headers.set(name, value.join(", "));
      }
      // Native Vercel invocation can pre-parse JSON; normalize both formats.
      let body;
      if (!["GET", "HEAD"].includes(req.method) && req.body !== undefined) {
        body = Buffer.isBuffer(req.body)
          ? req.body
          : typeof req.body === "string"
            ? req.body
            : JSON.stringify(req.body);
      }
      const request = new Request(url, {
        method: req.method,
        headers,
        ...(body !== undefined ? { body } : {}),
      });
      const response = await handleRequest(request, getDb);
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.status(response.status);
      if (response.body === null || req.method === "HEAD") return res.end();
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      console.error("HTTP adapter error:", err?.name || "unknown");
      return res.status(400).json({ error: "Invalid HTTP request" });
    }
  });
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    return res
      .status(err.status === 413 ? 413 : 400)
      .json({
        error: err.status === 413 ? "Request too large" : "Invalid request",
      });
  });
  return app;
}
export default createApp();
