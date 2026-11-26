# Architecture

Open [`architecture.drawio`](architecture.drawio) in [draw.io](https://app.diagrams.net) (File, Open from device) or the VS Code draw.io extension. It has two pages: the system architecture and the closed loop.

![System architecture](architecture-system.png)

![Closed loop](architecture-loop.png)

## Folder structure

```
kaneloop-ai/
├── README.md  LICENSE  CONTRIBUTING.md  SECURITY.md
├── AGENTS.md                     Official Kane CLI instructions for coding agents (TestMu AI's file, unmodified)
├── package.json                  npm workspaces: backend, frontend (infra is separate)
├── .env.example                  Every setting, all optional. Copy to .env (git-ignored)
├── Dockerfile  docker-compose.yml  .dockerignore
├── amplify.yml  customHttp.yml   Optional static hosting of the dashboard
│
├── backend/                      Express + TypeScript API (:4000)
│   └── src/
│       ├── index.ts  app.ts      Server start, REST routes
│       ├── config.ts  http.ts    Environment settings, HttpError
│       ├── db/store.ts           DocStore interface + SQLite implementation, audit log
│       ├── services/
│       │   ├── kane/             Kane integration
│       │   │   ├── kane.service.ts    status, preflight, run orchestration, evidence extraction
│       │   │   ├── kane.executor.ts   safe spawn (shell:false), timeout, output capture
│       │   │   ├── kane.parser.ts     NDJSON parsing + PASS/FAIL/ERROR classification
│       │   │   ├── kane.config.ts     URL and directory guards, secret redaction
│       │   │   └── kane.types.ts
│       │   ├── analysis/         provider.ts (interface), heuristic.ts (default), bedrock.ts (optional)
│       │   ├── repair.ts         Repair instruction builder, attempt cap, retest linking
│       │   ├── loop.ts           One closed-loop pass (run flows, analyze, create instructions)
│       │   ├── verification.ts   Ship gate
│       │   ├── projects.ts       Projects, flows, executions
│       │   ├── taskflow.ts       Start / inject bug / reset for the sample app
│       │   └── aws/mirror.ts     Optional S3 + DynamoDB mirror (best effort)
│       ├── mcp/server.ts         MCP server (stdio) for Kiro
│       └── tests/                41 tests: parser, gate, analyzer, mirror, API errors and CORS
│
├── frontend/                     React + Vite + Tailwind dashboard (:5173)
│   └── src/
│       ├── App.tsx  main.tsx     Shell, navigation, project selection
│       ├── pages/                Overview, Projects, Flows, Executions, Analyzer, Repairs, Settings
│       ├── components.tsx  ui.tsx  Loop visualization, ship gate, shared UI
│       ├── logic.ts              Pure state logic (loop stages, overall state, guided demo)
│       ├── api.ts  context.tsx  samples.ts
│       └── tests/logic.test.ts   10 tests
│
├── taskflow/                     Sample app under test (:4100). The demo bug lives ONLY here
│   ├── server.mjs                Static server
│   ├── public/                   index.html, app.js (create-task markers), style.css
│   ├── demo/bug.mjs              inject / reset the controlled bug
│   └── flows.json                The 5 user-journey test objectives
│
├── shared/types.ts               Types shared by backend and frontend
│
├── infra/                        CDK (TypeScript) for the optional AWS mirror
│   ├── bin/  lib/                Stack: S3 evidence bucket, DynamoDB history table, access policy
│   ├── test/stack.test.ts        6 assertions
│   └── cost/                     Cost model + report from the DynamoDB calculator
│
├── scripts/
│   ├── verify-with-kane.ps1      Hook entry point (exit 0 ready, 1 blocked, 2 environment)
│   ├── kaneloop-verify.mjs       Same loop without PowerShell
│   ├── mcp-call.mjs              Call any MCP tool from a terminal
│   └── check-bedrock.mjs         Run the Bedrock analyzer on a recorded failure
│
├── .kiro/
│   ├── hooks/kaneloop-verification.json   PostFileSave + PostTaskExecution hooks
│   └── steering/                          Product rules and the repair protocol
│
└── docs/                         ARCHITECTURE (this file), AWS, KIRO_INTEGRATION, DEMO_SCRIPT, architecture.drawio, screenshots/
```

Generated at run time and git-ignored: `node_modules/`, `dist/`, `cdk.out/`, `.env`, `backend/data/` (SQLite and evidence), `.kaneloop/` (hook run output), `.testmuai/` (Kane's workspace).

## Backend

| Area | Files | Notes |
|---|---|---|
| Kane integration | `services/kane/*` | Status, safe spawn, NDJSON parsing, classification, URL and directory guards, evidence extraction |
| Analysis | `services/analysis/*` | Provider interface. Categories: UI_INTERACTION, FORM_VALIDATION, NAVIGATION, DATA_PERSISTENCE, APPLICATION_ERROR, TEST_ENVIRONMENT, AUTH_SETUP, UNKNOWN. ERROR and NOT_RUN are never classed as application bugs. `ANALYSIS_PROVIDER=bedrock` uses the Converse API and falls back to heuristic |
| Repair loop | `services/repair.ts`, `services/loop.ts` | Instruction builder, attempt cap, retest linking |
| Ship gate | `services/verification.ts` | Latest-run rule, stale-after-repair rule |
| Persistence | `db/store.ts` | `DocStore` interface; `SqliteStore` is the source of truth |
| AWS mirror | `services/aws/mirror.ts` | Best-effort copy to S3 and DynamoDB after the verdict is stored. Failure is recorded and never changes a verdict |
| MCP | `mcp/server.ts` | Thin HTTP client of the API so the dashboard and Kiro share one run lock and one history |

## What Kane CLI gives us (verified against v0.10.9 docs and `--help`)

- Run: `kane-cli run "<objective>" --url <url> --agent --headless --timeout <s> --max-steps <n> --name <slug>`. Every command is tagged `KANE_CLI_USER_AGENT=kiro`.
- `--agent` writes NDJSON to stdout. Step lines have no `type` (`step`, `status`, `remark`). Typed events include `stream_start`, `warning`, `error` and the last line `run_end` (`status`, `summary`, `reason`, `duration`, `session_dir`, `test_url`).
- Exit codes: 0 passed, 1 ran but did not pass, 2 did not start, 3 timeout or cancelled.
- Evidence: one sealed `.evidence` zip per run (per-step screenshots, console and network logs, failure record). It contains no video.
- On Windows the `kane-cli.cmd` shim is bypassed: we spawn `node <global>/@testmuai/kane-cli/bin/kane-cli.cjs` with `shell:false`.

## PASS / FAIL mapping

| Condition | Status |
|---|---|
| exit 0 and `run_end.status == "passed"` | PASS |
| exit 1, or `run_end.status == "failed"` | FAIL |
| exit 2 or 3, timeout, spawn error, exit 0 without a passed `run_end` | ERROR |
| Kane missing, not signed in, app unreachable (checked before spawning) | NOT_RUN |

## Repair lifecycle

`PENDING` (instruction created) → `APPLIED` (Kiro or user reports an edit) → `RETESTED_PASS` / `RETESTED_FAIL` (next fresh PASS or FAIL of that flow). `ABANDONED` is manual. ERROR and NOT_RUN never count as a retest verdict.

## Ship gate

READY TO SHIP only if every mandatory flow's latest execution is PASS and no repair was applied after it. Abandoned repairs count toward the cap.

## Kiro integration

An MCP server (tools), a hook (trigger) and steering files (rules). See [KIRO_INTEGRATION.md](KIRO_INTEGRATION.md). A hook cannot resume the agent or authorize edits; after a failure Kiro reads the report, edits the code, reports it, and verifies again.

## AWS (optional)

Bedrock analysis, an S3 evidence bucket and a DynamoDB history table, deployed with CDK. SQLite stays the source of truth, so AWS can never change a verdict. See [AWS.md](AWS.md).

## Known limits

- Evidence packs hold screenshots and logs, not video (Kane documents this).
- Kane runs cost credits and take 1 to 3 minutes each.
- The API has no authentication and must stay local.
- The heuristic analyzer matches wording in Kane's text and can return UNKNOWN. Bedrock helps with wording but restated Kane's evidence in the one failure tested.
