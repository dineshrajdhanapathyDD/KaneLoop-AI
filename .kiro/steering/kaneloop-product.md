---
inclusion: always
---

# KaneLoop AI: product context

KaneLoop AI closes the loop between a coding agent and Kane CLI: build, test in a real browser, analyze failures, repair, retest, and gate shipping on fresh evidence.

## Layout
- `backend/` Express + TypeScript API. Kane integration is in `backend/src/services/kane/`. MCP server in `backend/src/mcp/server.ts`.
- `frontend/` React + Vite + Tailwind dashboard (port 5173).
- `taskflow/` sample app under test (port 4100). The controlled demo bug exists only here, between the `<create-task>` markers in `taskflow/public/app.js`.
- `scripts/verify-with-kane.mjs` hook entry point (cross-platform Node). `scripts/mcp-call.mjs` calls an MCP tool from a terminal.

## Hard rules
- Never introduce bugs into the KaneLoop dashboard or backend. Only `taskflow/` may carry the demo bug.
- Never fabricate, mock or hard-code a Kane result. PASS exists only when a real Kane run exits 0 with a `run_end` status `passed`.
- KaneLoop itself never edits source code. A repair counts only when the agent or the user actually changed files and reported it.
- Never print, log or commit credentials. Kane keeps its sign-in in its own profile.
- Do not change unrelated files while repairing.
