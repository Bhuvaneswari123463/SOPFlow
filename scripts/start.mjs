import app from "../app.js";
import { getDatabase } from "../src/db.js";
const port = Number(process.env.PORT || 3000);
// Fail early if configured database cannot be reached.
try {
  const db = await getDatabase();
  app.listen(port, "127.0.0.1", () => {
    console.log("SOPFlow: http://localhost:" + port);
    console.log("Database: " + db.mode);
    console.log("Press Ctrl+C to stop.");
  });
} catch (err) {
  console.error(
    "Could not open database. Check DATABASE_URL or local data permissions.",
  );
  process.exitCode = 1;
}
