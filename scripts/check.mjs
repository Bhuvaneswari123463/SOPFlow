import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import app from "../app.js";
const page = readFileSync(
  new URL("../src/index.html", import.meta.url),
  "utf8",
);
const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error("Frontend script missing");
new Script(script);
if (typeof app !== "function") throw new Error("Express app is not exported");
console.log("Build validation passed.");
