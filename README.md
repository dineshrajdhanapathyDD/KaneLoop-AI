# KaneLoop AI

**Your AI coding agent builds the app. Kane CLI tests it in a real browser. The AI reads the failure, fixes the code, and Kane tests again. Nothing is marked verified without real test evidence.**

KaneLoop is a dashboard, an API and a Kiro integration (MCP server, hook, steering) around [Kane CLI](https://www.testmuai.com/docs/kane-cli-introduction).

![Overview: real execution history, guided demo and ship gate](docs/screenshots/overview.png)

<details>
<summary>Repair History: initial failure vs fresh retest</summary>

![Repair History](docs/screenshots/repair-history.png)

</details>

*Screenshots are from real runs on the built-in TaskFlow app, not mock data.*

## What is verified in this repo

Real runs on the built-in TaskFlow app (ids are in the local execution history):

1. Five user journeys (health, login, task creation, task completion, regression with refresh persistence): all real Kane PASS.
2. Controlled bug injected into TaskFlow task creation. Kane **FAIL**: the task never appears.
3. Analyzer produced a structured repair instruction.
4. The coding agent fixed `taskflow/public/app.js` and reported it through the MCP tool `kaneloop_report_repair_applied`.
5. Fresh Kane runs after the fix returned **PASS** (one started through the MCP tool, five by the Kiro `PostFileSave` hook). The gate moved to READY TO SHIP only after every mandatory flow had a fresh PASS.

## Project structure

```
backend/     Express + TypeScript API, Kane integration, analyzer, ship gate, MCP server, tests
frontend/    React + Vite + Tailwind dashboard, tests
taskflow/    Sample app under test. The controlled demo bug lives only here
shared/      Types shared by backend and frontend
infra/       CDK stack for the optional AWS mirror (S3 + DynamoDB)
scripts/     Hook entry point and helpers
.kiro/       Kiro hooks and steering
docs/        Architecture (with draw.io diagram), AWS, Kiro integration, demo script
```

The full annotated tree and the architecture diagram are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Open [docs/architecture.drawio](docs/architecture.drawio) in [draw.io](https://app.diagrams.net) to edit it.

![System architecture](docs/architecture-system.png)
## Requirements

- Node.js 22.13 or newer (uses the built-in `node:sqlite`)
- Google Chrome (Kane launches it)
- A TestMu AI account ([credentials](https://accounts.lambdatest.com/security/username-accesskey))

## Install

```bash
npm install
npm install -g @testmuai/kane-cli
kane-cli login --oauth            # or: kane-cli login --username <user> --access-key <key>
cp .env.example .env              # optional, every value has a default
```

Never put your access key in chat, commits or screenshots. The CLI stores it in its own profile.

## Run

```bash
npm run dev    # API :4000, dashboard :5173, and the TaskFlow sample app :4100 (started and seeded by the API)
```

Open http://localhost:5173. The "TaskFlow demo" project and its 5 flows already exist. Press **Run Kane Test**.
Set `AUTOSTART_TASKFLOW=false` or `SEED_DEMO=false` to opt out.

## Judge quick start

```bash
npm install && npm install -g @testmuai/kane-cli
kane-cli login --oauth     # needs Chrome and a TestMu AI account
npm run dev                # leave running
npm run setup:kiro         # writes .kiro/settings/mcp.json for this machine; then reconnect MCP servers in Kiro
npm run verify             # real Kane run of the 5 TaskFlow flows, no Kiro needed (exit 0 ready, 1 blocked, 2 environment)
```

Kane also tests KaneLoop's own dashboard: `curl -X POST localhost:4000/api/dogfood/project`, then `npm run verify -- --project <id>` (flows in `dogfood/flows.json`).

Replay the planted-bug loop with [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md). Reset between takes with `npm run demo:reset`.

## Kiro closed loop

Kiro reaches Kane through the `kaneloop` MCP server (`backend/src/mcp/server.ts`). Setup is in [docs/KIRO_INTEGRATION.md](docs/KIRO_INTEGRATION.md). Summary:

| Piece | File | Role |
|---|---|---|
| MCP server | `backend/src/mcp/server.ts` | `kaneloop_verify`, `kaneloop_repair_report`, `kaneloop_report_repair_applied`, `kaneloop_verification`, `kaneloop_status` |
| Hook | `.kiro/hooks/kaneloop-verification.json` | `PostFileSave` runs `scripts/verify-with-kane.mjs`; `PostTaskExecution` asks the agent to verify |
| Steering | `.kiro/steering/kaneloop-product.md`, `kaneloop-testing.md` | Product rules and the repair protocol (no "verified" without a fresh PASS, 3-attempt limit) |
| Agent instructions | `AGENTS.md` | Official Kane CLI instructions for coding agents |
| Script | `scripts/verify-with-kane.mjs` | Checks API, Kane, app; runs real Kane; saves raw output; exit 0 ready, 1 blocked (report on stderr), 2 environment |

The repair attempt limit is `MAX_REPAIR_ATTEMPTS` (default 3, per flow).

### Connect Kiro to the MCP server

Add this to `.kiro/settings/mcp.json` (workspace) or `~/.kiro/settings/mcp.json`, with the API running (`npm run dev`):

```json
{
  "mcpServers": {
    "kaneloop": {
      "command": "npx",
      "args": ["tsx", "backend/src/mcp/server.ts"],
      "env": { "KANELOOP_API": "http://localhost:4000" },
      "autoApprove": ["kaneloop_status", "kaneloop_repair_report", "kaneloop_verification"]
    }
  }
}
```

`kaneloop_verify` and `kaneloop_report_repair_applied` are deliberately not auto-approved: the first spends Kane credits, the second changes the ship gate.

**Heads up:** the `PostFileSave` hook in `.kiro/hooks/kaneloop-verification.json` runs every mandatory flow in a real browser each time a file under `taskflow/public/` is saved. That is about 1 to 2 minutes per flow and spends credits. Set `"enabled": false` on that hook if you only want manual runs.

## Honesty rules built into the code

- PASS needs exit code 0 **and** a Kane `run_end` event with status `passed`. Anything else is FAIL, ERROR or NOT_RUN.
- A newer FAIL, ERROR or NOT_RUN overrides an older PASS at the ship gate.
- After a repair is reported, the gate stays BLOCKED until a fresh Kane run passes.
- KaneLoop never edits your code. A repair becomes APPLIED only when Kiro (MCP) or you say so.

## Safety

- Kane is started with `spawn` and `shell: false`; the objective is one argv element. The frontend can never send a command.
- Test URLs must be http(s) on `localhost`, `127.0.0.1`, `::1` or `ALLOWED_TEST_HOSTS`. Project directories must sit under approved roots.
- One run per project at a time (409 otherwise). Hard timeout above Kane's own `--timeout`.
- Credentials are read from env or the Kane profile and scrubbed from stored logs and commands.

## API

`GET /api/health`, `GET /api/kane/status`, `POST|GET /api/projects`, `GET /api/projects/:id`, `POST /api/projects/:id/flows`, `POST /api/projects/:id/execute`, `GET /api/executions`, `GET /api/executions/:id`, `POST /api/executions/:id/analyze`, `POST /api/executions/:id/repair-instructions`, `GET /api/projects/:id/verification`. Extras: `POST /api/projects/:id/verify`, `GET /api/repairs`, `POST /api/repairs/:id/applied`, `GET /api/overview`, `GET /api/audit`, `/api/taskflow/*`.

## Tests

```bash
npm test            # backend (41) + frontend (10): parser, PASS/FAIL classification, input guards, ship gate, repair cap, AWS mirror, dashboard state logic
npm run typecheck
npm run build
cd infra && npm install && npx vitest run   # CDK stack assertions (6)
```

Unit tests need no Kane, Chrome or AWS. Real browser runs do, and they spend Kane credits.

## Docker

`docker compose up --build` runs the dashboard (:5173), API (:4000) and TaskFlow (:4100). Without Kane in the image, runs are reported `NOT_RUN` with the reason. `WITH_KANE=true docker compose up --build` adds Chrome and Kane CLI; pass `LT_USERNAME` / `LT_ACCESS_KEY` at run time. Only the base image has been verified.

## AWS (optional)

Off by default. Details, deploy steps, cost and teardown are in [docs/AWS.md](docs/AWS.md).

- **Bedrock analysis** (Amazon Nova 2 Lite): verified on a real recorded failure.
- **S3 evidence + DynamoDB history mirror**: **deployed** (stack `kaneloop-demo-storage`, us-east-1) and verified end to end, including an automatic mirror after a fresh Kane run.
- SQLite stays the source of truth. AWS can never change a verdict.

## Known deviations and gaps

- TaskFlow is dependency-free HTML/JS (no React/Vite/Tailwind build). That keeps the sample app isolated and instantly editable by the agent.
- Docker: the base image (dashboard, API, TaskFlow) was built and run. The `WITH_KANE=true` image that adds Chrome and Kane CLI was **not built** (large download; this machine has little free RAM).
- The analyzer matches wording in Kane's text and can return `UNKNOWN`. Bedrock helps on wording, but it restated Kane's evidence in the one failure tested.
- Amplify: `amplify.yml` and `customHttp.yml` are ready and the build was verified from a clean copy. You create the Amplify app manually; the API is not hosted there (see docs/AWS.md).
- There is no authentication on the API. Run it locally only (see [SECURITY.md](SECURITY.md)).
- There is no CI workflow yet; run `npm run typecheck`, `npm test` and `npm run build` before pushing.

## Docs

[Architecture + folder structure](docs/ARCHITECTURE.md) · [Diagram source for draw.io](docs/architecture.drawio) · [AWS](docs/AWS.md) · [Kiro integration](docs/KIRO_INTEGRATION.md) · [Demo script](docs/DEMO_SCRIPT.md)

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. The short version: keep Kane results real, keep the demo bug inside `taskflow/`, never commit credentials, and run `npm run typecheck && npm test && npm run build` before opening a pull request.

## Security

The API has no authentication and is meant to run on your machine. Do not expose it. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) (c) 2026 Dineshraj Dhanapathy.

## Third-party notices

- **Kane CLI** is a product of TestMu AI (formerly LambdaTest). KaneLoop runs it as an external tool and does not bundle it. This project is not affiliated with or endorsed by TestMu AI.
- **`AGENTS.md`** is TestMu AI's published instruction file for coding agents, kept here unmodified from https://www.testmuai.com/kane-cli-agent/AGENTS.md so agents in this repo follow the official Kane CLI rules. It remains TestMu AI's content, not covered by this project's MIT license. Check TestMu AI's terms if you redistribute it.
- **Kiro** (AWS) and **Amazon Bedrock / Nova** are AWS products used through their public interfaces.
- npm dependencies keep their own licenses (React, Express and the MCP SDK are MIT; AWS CDK is Apache-2.0).