# SOPFlow — Product Management Assignment 

A lightweight business operations workspace for writing, editing, publishing, assigning, and tracking standard operating procedures (SOPs). Claude drafts the content using its own model and calls SOPFlow through the Model Context Protocol (MCP). SOPFlow contains **no AI API key and no AI inference calls**.

This is the portable Node.js/Express version of the original SOPFlow web app. It has the same dashboard, procedure editor, assignments, and MCP tools. It is a separate deployment and database; the original live site's data is not copied.

## 1. Run on Windows / localhost

### Requirements

- Node.js **24.x**: https://nodejs.org/
- Visual Studio Code (optional)
- Internet access for the first npm dependency installation

No database install, MongoDB account, or AI API key is needed to run locally.

1. Extract the ZIP.
2. Open the extracted `sopflow` folder in VS Code (the folder with package.json).
3. Open Terminal → New Terminal and run:

       node -v
       npm install
       npm run dev

   Check that node -v starts with v24. Use `npm.cmd` instead of `npm` if PowerShell blocks npm.ps1.

4. Open http://localhost:3000/
5. Enter a workspace name and click **Create workspace**.
6. Try creating, editing, publishing, and assigning a procedure. Tick checklist steps.

The local server initializes `data/sopflow.sqlite` automatically. Records persist across restarts in this file. Do not delete the data folder if you want to preserve your local workspace.

Stop the server with Ctrl+C. To start without watch mode use `npm start`.

### Optional: environment file

For a different local port, copy `.env.example` to `.env` and change PORT. DATABASE_URL is optional locally; if provided, SOPFlow uses that PostgreSQL database instead of SQLite. Never commit your .env file.

## 2. Test MCP locally (no Claude account needed)

Keep the server running in one terminal. Open another terminal in the same folder:

    npm run test:mcp

Expected output:

    Database: sqlite
    MCP initialized: SOPFlow
    MCP tools: create_sop, list_sops, get_sop, update_sop, assign_sop, list_assignments
    PASS: MCP created a real database record visible through the dashboard API.

The script creates a separate fictional test workspace and prints its URL. Open that URL to see the MCP-created record. This checks the real local HTTP endpoint; it is not a live Claude conversation.

To run automated tests:

    npm test
    npm run build

The tests cover actual HTTP requests, both SQL adapters, on-disk persistence, authorization, invalid input, procedure editing, assignments, and the official MCP TypeScript SDK's Streamable HTTP client. The PostgreSQL adapter test uses a PostgreSQL emulator, not a live hosted Neon database.

## 3. Deploy to Vercel

Vercel's serverless filesystem cannot persist a local SQLite database. For public deployment, use a hosted PostgreSQL database such as Neon.

### A. Create a PostgreSQL database

1. Sign in at https://neon.com/ and create a project/database (check current plan limits).
2. Open its Connect dialog.
3. Copy the **pooled PostgreSQL connection string** including SSL configuration. It resembles:

       postgresql://USERNAME:PASSWORD@HOST/DATABASE?sslmode=require

4. Keep the connection string private. You will set it as DATABASE_URL on Vercel.

You can also use Neon through Vercel's Marketplace integration; this normally sets DATABASE_URL automatically. Confirm the environment variable before deploying.

### B. Upload to GitHub

1. Create a new repository, for example `sopflow`.
2. Open the project folder in VS Code.
3. If using Git from the terminal, run:

       git init
       git add .
       git commit -m "Initial SOPFlow project"
       git branch -M main
       git remote add origin https://github.com/YOUR_USERNAME/sopflow.git
       git push -u origin main

   Alternatively, create the GitHub repository and upload the source files. Do not upload .env, node_modules, data/, or database connection credentials.

### C. Import and deploy

1. Sign in at https://vercel.com/.
2. Select **Add New → Project** and import the GitHub repository.
3. Project root must be the directory containing `package.json` and `app.js`.
4. Choose the **Express** framework preset if Vercel does not auto-detect it. The default exported Express app and `vercel.json` are included.
5. Select the Node.js 24.x runtime (package.json also declares this).
6. Keep the normal install/build defaults. If an explicit build command is requested, use `npm run build`.
7. Add the production environment variable:

       Name: DATABASE_URL
       Value: [your real Neon or hosted PostgreSQL connection string]

8. Deploy. Tables are created automatically on the first database request.
9. Open your deployment URL. Visit its `/health` endpoint first. It should report:

       {"status":"ok","app":"SOPFlow","database":"postgres","ai":"none"}

10. Create a new evaluation workspace on the Vercel URL. This deployment starts with a fresh hosted database; local SQLite records are not automatically migrated.
11. Verify the publicly deployed MCP endpoint using your terminal:

       npm run test:mcp -- https://YOUR-PROJECT.vercel.app

12. If deployment protection requires login, configure the **production** deployment to be accessible to reviewers and Claude. Use only fictional demo data. Do not expose real private data.

The Vercel CLI is optional. Git deployment is recommended for a first-time user.

Official docs:
- Express on Vercel: https://vercel.com/docs/frameworks/backend/express
- Node runtime versions: https://vercel.com/docs/functions/runtimes/node-js/node-js-versions
- Neon integration: https://neon.com/docs/guides/neon-managed-vercel-integration

## 4. Connect the real Claude account

**Why not localhost?** Claude's remote connector requests come from Anthropic's cloud infrastructure. A public HTTPS endpoint is required. Your local URL cannot be reached from Claude Web. Use the local test above before deploying and the live URL after deploying.

1. Open the Vercel app and create a workspace.
2. Select **Connect Claude**. Copy the exact Remote MCP connector URL. It looks like:

       https://YOUR-PROJECT.vercel.app/connect/WORKSPACE_ACCESS_TOKEN/mcp

3. Open https://claude.ai/ and navigate to Settings → Connectors.
4. Select Add → Custom → Web (labels vary depending on plan/client).
5. Name it SOPFlow. Paste the exact URL copied from the app. Select No sign-in if asked: the long random URL itself provides workspace-scoped access.
6. Enable the connector in a new Claude conversation.
7. Ask Claude:

   > Create a draft SOP titled "Customer onboarding" in the Customer Success department. Include a brief description and six actionable steps for onboarding a new B2B customer. Use SOPFlow's create_sop tool to save it.

8. Approve the tool call if prompted. Refresh SOPFlow.
9. The new procedure appears as a Draft with source Claude / MCP.
10. Edit a step, publish the SOP, assign it to a fictional employee and tick a checklist step.

The workspace share link is also available in the **Connect Claude** dialog. Submit that link, the actual MCP connector URL, simple connection steps, and your recorded founder-pitch video (maximum five minutes).

Claude's official connector instructions: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp

## 5. What is MCP doing in the code?

    Customer types a prompt
              |
              v
    Claude (external AI, owns the reasoning)
              |
       HTTPS JSON-RPC MCP
              |
              v
    /connect/WORKSPACE_ACCESS_TOKEN/mcp
              |
              v
    src/mcp.js -> src/domain.js -> shared database
                                      ^
                                      |
                             src/api.js (REST)
                                      ^
                                      |
                          browser dashboard

The frontend does NOT send prompts to Claude. Instead, you add the HTTP endpoint as a custom connector in Claude. Claude initializes the connection, discovers tools and calls one of them with structured arguments. The Express server checks the workspace access token and saves the data using the same domain functions as the dashboard. This is why a record created through Claude immediately becomes editable inside SOPFlow.

### MCP tools defined in src/mcp.js

| Tool | Description |
| ---- | ----------- |
| create_sop | Create a real editable SOP draft |
| list_sops | Read all SOPs in the workspace |
| get_sop | Get one SOP by ID |
| update_sop | Edit a procedure or publish it |
| assign_sop | Assign a published SOP to an employee |
| list_assignments | Retrieve employee checklist progress |

The server supports initialize, tools/list, tools/call, ping, and initialized notifications via stateless Streamable HTTP JSON-RPC. An actual `tools/call` request has the following shape:

    {
      "jsonrpc": "2.0",
      "id": 1,
      "method": "tools/call",
      "params": {
        "name": "create_sop",
        "arguments": {
          "title": "Employee onboarding",
          "department": "HR",
          "description": "Checklist for a new employee",
          "steps": ["Prepare laptop", "Create access", "Schedule introduction"]
        }
      }
    }

## 6. Project structure

    sopflow/
      app.js                Express entry point (local and Vercel)
      package.json          Dependencies and commands
      package-lock.json     Reproducible dependencies
      vercel.json           Express deployment configuration
      .env.example          Optional environment variable template
      .gitignore
      src/
        index.html          Dashboard HTML, CSS and browser JavaScript
        service.js          HTTP route dispatch
        mcp.js              MCP protocol and tool definitions
        api.js              REST APIs for the dashboard
        domain.js           Shared SOP/assignment logic and validation
        db.js               SQLite and PostgreSQL database adapters
        schema.js           Automatic database schema
      scripts/
        start.mjs           Start localhost server
        check.mjs           Build validation
        test-mcp.mjs        Live HTTP MCP smoke test
      tests/
        end-to-end.test.mjs Real HTTP and database tests
        mcp-sdk.test.mjs    Official MCP SDK client compatibility test

## 7. Troubleshooting

| Problem | Fix |
| --- | --- |
| Port 3000 already in use | Set PORT=3001 in .env, restart, then use http://localhost:3001. Run test:mcp with the new URL. |
| node:sqlite not found | Install Node.js 24.x, close/reopen terminal, check node -v. |
| npm.ps1 script execution error | Run npm.cmd install and npm.cmd run dev in Windows PowerShell. |
| Vercel /health fails | Check DATABASE_URL exists in the production environment, database URL is valid, then redeploy and check logs. |
| Claude cannot connect | Use the public HTTPS MCP URL (not localhost), confirm the production deployment is reachable without login, choose no sign-in, then run test:mcp against the public base URL. |
| Claude-created SOP is not visible | Confirm Claude used create_sop, refresh the same workspace, and verify both URL tokens refer to the same workspace. |
| Existing local records missing after deploy | Local SQLite and production PostgreSQL are separate databases; create a new hosted demo workspace. |

## 8. Prototype security and verification

Workspace tokens are randomly generated using 192 bits of entropy, and their hashes are stored in the database. The token authorizes that workspace only, and the MCP endpoint shares this capability. Never post access links publicly except a fictional evaluation workspace intentionally shared with reviewers. No real employee names, confidential procedures or customer information should be used in the demo.

This MVP uses shared workspace permissions, not separate manager and employee roles. Billing, full production identity, rate limiting, link rotation and audit logs are future work.

Verified: local HTTP server, on-disk SQLite persistence, simulated PostgreSQL queries, direct MCP RPC, official MCP SDK compatibility, UI build syntax and API workflows. This archive has not been deployed into your Vercel account and actual Claude-account connection has not been tested there. Complete those after creating your database and Vercel project.
