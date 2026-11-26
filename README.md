# KaneLoop AI

**Your AI coding agent builds the app. Kane CLI tests it in a real browser. The AI reads the failure, fixes the code, and Kane tests again. Nothing is marked verified without real test evidence.**

KaneLoop is a dashboard, an API and a Kiro integration (MCP server, hook, steering) around [Kane CLI](https://www.testmuai.com/docs/kane-cli-introduction). It runs **locally on your machine**. There is no public hosted version, because every run needs your own Chrome and your own signed-in Kane CLI.

![Overview: real execution history, guided demo and ship gate](docs/screenshots/overview.png)

<details>
<summary>Repair History: initial failure vs fresh retest</summary>

![Repair History](docs/screenshots/repair-history.png)

</details>

*Screenshots are from real runs on the built-in TaskFlow app, not mock data.*

## Contents

[How the loop works](#how-the-loop-works) · [Requirements](#requirements) · [Quick start](#quick-start) · [Run the demo loop](#run-the-demo-loop) · [Connect Kiro](#connect-kiro) · [Commands](#commands) · [Configuration](#configuration) · [Troubleshooting](#troubleshooting) · [Tests](#tests) · [Project structure](#project-structure) · [Optional extras](#optional-extras) · [Docs](#docs)

## How the loop works

```
Kiro changes code  ->  Kane CLI tests in real Chrome  ->  analyzer reads the result
       ^                                                          |
       |                                                          v
   Kiro fixes code  <-  repair instruction (via MCP)  <-  FAIL: what broke and why
       |
       v
 fresh Kane run  ->  PASS  ->  ship gate READY TO SHIP
```

The same loop as a sequence of real components:

```mermaid
sequenceDiagram
    participant K as Kiro
    participant M as MCP server
    participant A as KaneLoop API
    participant C as Kane CLI + Chrome
    participant N as Analyzer
    K->>M: kaneloop_verify
    M->>A: POST /api/projects/:id/verify
    A->>C: kane-cli run (real browser)
    C-->>A: run_end + steps + .evidence pack
    A->>N: classify result
    A-->>K: PASS, or FAIL with a repair instruction
    K->>K: edit the code
    K->>M: kaneloop_report_repair_applied
    K->>M: kaneloop_verify (fresh run)
    A-->>K: PASS, ship gate READY TO SHIP
```

Honesty rules built into the code:

- PASS needs exit code 0 **and** a Kane `run_end` event with status `passed`. Anything else is FAIL, ERROR or NOT_RUN.
- A newer FAIL, ERROR or NOT_RUN overrides an older PASS at the ship gate.
- After a repair is reported, the gate stays BLOCKED until a fresh Kane run passes.
- KaneLoop never edits your code. A repair becomes APPLIED only when Kiro (through MCP) or you say so.

## Requirements

| Need | Notes |
|---|---|
| Node.js 22.13 or newer | Uses the built-in `node:sqlite`. Check with `node -v`. |
| Google Chrome | Kane launches it for every run. |
| A TestMu AI account | Kane runs spend your KaneAI credits. Find your credentials at https://accounts.lambdatest.com/security/username-accesskey |
| Kiro (optional) | Needed only for the agent part (MCP tools and the save hook). The dashboard and `npm run verify` work without it. |

Works on Windows, macOS and Linux.

## Quick start

```bash
# 1. Get the code and install
git clone https://github.com/dineshrajdhanapathyDD/KaneLoop-AI.git
cd KaneLoop-AI
npm install

# 2. Install Kane CLI and sign in (opens your browser)
npm install -g @testmuai/kane-cli
kane-cli login --oauth
#   no browser available?  kane-cli login --username <user> --access-key <key>
kane-cli whoami             # should show your account

# 3. Start everything
npm run dev
```

`npm run dev` starts three things:

| Service | URL |
|---|---|
| Dashboard | http://localhost:5173 |
| API | http://localhost:4000 |
| TaskFlow sample app (the app under test) | http://localhost:4100 |

Open http://localhost:5173. The "TaskFlow demo" project and its 5 flows already exist. Leave `npm run dev` running in this terminal and use a second terminal for the commands below.

Never put your access key in chat, commits or screenshots. Kane keeps its sign-in in its own profile.

## Run the demo loop

Do this once to see everything work. Each Kane run takes about 1 to 2 minutes and spends credits.

**A. In the dashboard (http://localhost:5173)**

1. **Projects**, choose "TaskFlow demo", press **Run mandatory flows**. Open **Executions** to watch steps stream in from the real Chrome run. Result: PASS. The Overview ship gate shows READY TO SHIP.
2. **Projects**, press **Inject demo bug**. The bug exists only in `taskflow/public/app.js`. The gate still shows the old PASS until a new run decides.
3. Run the "3. Task creation" flow again. Result: FAIL (the task list stays empty). The gate shows BLOCKED.
4. **AI Analyzer**, pick the failed run, press **Analyse failure**, then **Generate instruction**. You get a category, the failed action, a probable cause and a repair instruction. The original test scenario is never rewritten.
5. Fix the bug. In `taskflow/public/app.js`, inside the `// <create-task>` markers, `createTask` must save `owner: currentUser`. Kiro does this for you if connected (see below). Then open **Repair History** and press **I applied the fix myself** (Kiro does this through MCP).
6. Press **Retest with Kane**. A fresh run passes, the repair becomes RETESTED_PASS, and the gate shows READY TO SHIP.
7. To repeat the demo: `npm run demo:reset`. It restores the known-good code and does not count as a repair.

**B. From the terminal, no dashboard needed**

```bash
npm run verify
```

This runs the mandatory TaskFlow flows with real Kane. Exit code 0 means READY TO SHIP, 1 means BLOCKED (the failure report is printed), 2 means the environment is not ready (API down, Kane not signed in). Raw output is saved to `.kaneloop/last-verification.json`.

For the timed, scripted version of the whole demo (prompts and what to say) see [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## Connect Kiro

With `npm run dev` running, in a second terminal:

```bash
npm run setup:kiro
```

This writes `.kiro/settings/mcp.json` for this machine (absolute paths, so it is git-ignored). Then open Kiro on this folder and reconnect MCP servers (MCP Server panel) or restart Kiro. You should see these tools from the `kaneloop` server:

`kaneloop_status`, `kaneloop_verify`, `kaneloop_repair_report`, `kaneloop_report_repair_applied`, `kaneloop_verification`

Try these prompts in the Kiro chat:

1. `Call kaneloop_status, then kaneloop_verify for the TaskFlow project.`
2. Inject the bug in the dashboard, then: `Run kaneloop_verify again.` (FAIL)
3. `Use kaneloop_repair_report and fix the failure in TaskFlow.` Kiro edits `taskflow/public/app.js` and calls `kaneloop_report_repair_applied`.
4. `Verify again.` (PASS, gate READY TO SHIP)

`kaneloop_verify` and `kaneloop_report_repair_applied` are deliberately not auto-approved: the first spends credits, the second changes the ship gate.

| Piece | File | Role |
|---|---|---|
| MCP server | `backend/src/mcp/server.ts` | The five tools above |
| Hook | `.kiro/hooks/kaneloop-verification.json` | `PostFileSave` runs `node scripts/verify-with-kane.mjs`; `PostTaskExecution` asks the agent to verify |
| Steering | `.kiro/steering/kaneloop-product.md`, `kaneloop-testing.md` | Product rules and the repair protocol (no "verified" without a fresh PASS, 3-attempt limit) |
| Agent instructions | `AGENTS.md` | Official Kane CLI instructions for coding agents |

**Credits warning:** the `PostFileSave` hook runs the mandatory flows in a real browser every time you save a file under `taskflow/public/`. That is about 1 to 2 minutes per flow. Set `"enabled": false` on that hook if you only want manual runs.

More detail: [docs/KIRO_INTEGRATION.md](docs/KIRO_INTEGRATION.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API (:4000), dashboard (:5173) and TaskFlow (:4100), with the demo project seeded |
| `npm run verify` | Real Kane run of the mandatory flows. Add `-- --project <id>` or `-- --flow "3."` to narrow it |
| `npm run setup:kiro` | Writes the Kiro MCP config for this machine |
| `npm run demo:reset` | Restores TaskFlow to known-good code between demo takes |
| `npm run taskflow` | Starts only the TaskFlow sample app |
| `npm run typecheck` | Type-checks backend and frontend |
| `npm test` | Unit tests (no Kane, Chrome or AWS needed) |
| `npm run build` | Builds the dashboard |

Kane also tests KaneLoop's own dashboard: `curl -X POST localhost:4000/api/dogfood/project`, then `npm run verify -- --project <id>` (flows in `dogfood/flows.json`).

## Configuration

Everything has a default. To change something, copy `.env.example` to `.env` (git-ignored).

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 4000 | API port |
| `TASKFLOW_PORT` | 4100 | TaskFlow port |
| `AUTOSTART_TASKFLOW` | on | Set `false` to stop the API starting TaskFlow |
| `SEED_DEMO` | on | Set `false` to skip creating the demo project |
| `MAX_REPAIR_ATTEMPTS` | 3 | Repair attempts per flow before the gate stays blocked |
| `CORS_ORIGINS` | http://localhost:5173 | Allowed dashboard origins, comma-separated |
| `ALLOWED_TEST_HOSTS` | none | Extra hosts Kane may test besides localhost |
| `LT_USERNAME`, `LT_ACCESS_KEY` | none | Kane credentials, only if you do not use `kane-cli login` |

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm run verify` exits 2: "API is not reachable" | Start `npm run dev` first. |
| Runs show `NOT_RUN`, "not signed in" | Run `kane-cli login --oauth`, then `kane-cli whoami`. |
| Run fails with no steps, start URL did not load | TaskFlow is not running. Press Start on the Projects page or run `npm run taskflow`. A failed start URL still spends credits. |
| "Out of credits" | Check `kane-cli balance`. Credits come from your TestMu AI plan. |
| Port already in use | Stop the other process, or set `PORT` / `TASKFLOW_PORT` in `.env`. |
| `node:sqlite` error on start | Node is older than 22.13. Upgrade Node. |
| `kaneloop_*` tools missing in Kiro | Run `npm run setup:kiro`, make sure `npm run dev` is running, reconnect MCP servers. |
| Gate stays BLOCKED after a fix | Report the fix (MCP or the dashboard button), then run Kane again. Only a fresh PASS closes it. |
| Need a clean demo | `npm run demo:reset`. |

## How the dashboard talks to the API

The dashboard calls relative `/api` paths. `npm run dev` proxies them to the API on :4000, so locally it just works. If you ever host the dashboard separately (for example on static hosting), it needs a rewrite of `/api/*` to a running API, and that API has no authentication. This project is not set up or supported that way.

## Tests

```bash
npm test            # backend (42) + frontend (10): parser, PASS/FAIL classification, input guards, ship gate, repair cap, AWS mirror, dashboard logic
npm run typecheck
npm run build
```

Unit tests need no Kane, Chrome or AWS. Real browser runs do, and they spend Kane credits. The workflows in `.github/workflows/` (`ci.yml`: typecheck, tests, build) are linted but their GitHub run status has not been checked yet.

## Project structure

```
backend/     Express + TypeScript API, Kane integration, analyzer, ship gate, MCP server, tests
frontend/    React + Vite + Tailwind dashboard, tests
taskflow/    Sample app under test. The controlled demo bug lives only here
dogfood/     Flows that let Kane test the KaneLoop dashboard itself
shared/      Types shared by backend and frontend
infra/       CDK stack for the optional AWS mirror (S3 + DynamoDB)
scripts/     Verify script, Kiro setup, demo reset, demo recorder
.kiro/       Kiro hooks and steering
docs/        Architecture (with draw.io diagram), AWS, Kiro integration, demo script
```

The annotated tree and diagram are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Open [docs/architecture.drawio](docs/architecture.drawio) in [draw.io](https://app.diagrams.net) to edit it.

![System architecture](docs/architecture-system.png)

## Evidence

All screenshots are from real Kane runs on the built-in TaskFlow app.

**1. Kane catches the planted bug.** The create-task flow FAILs because the task never appears in the list.

![Failed Kane run](docs/screenshots/failed-run.png)

**2. The analyzer turns it into a repair instruction.** The original scenario is preserved and never rewritten.

![Analyzer](docs/screenshots/analyzer.png)

**3. The code change.** The bug is in `createTask` (`taskflow/public/app.js`): the task was saved without its owner, so the owner-filtered list hid it. The fix:

```diff
-  const task = { id: ..., title, description, completed: false };
+  const task = { id: ..., title, description, completed: false, owner: currentUser };
```

**4. Fresh Kane PASS after the fix, and the ship gate.** Repair History shows the failed run and the retest side by side.

![Repair History](docs/screenshots/repair-history.png)

![Overview with ship gate](docs/screenshots/overview.png)

## What is verified in this repo

Real runs on the built-in TaskFlow app (ids are in your local execution history after you run the demo):

1. Five user journeys (health, login, task creation, task completion, regression with refresh persistence): real Kane PASS.
2. Controlled bug injected into task creation: Kane **FAIL**, the task never appears.
3. The analyzer produced a structured repair instruction.
4. The coding agent fixed `taskflow/public/app.js` and reported it through `kaneloop_report_repair_applied`.
5. A fresh Kane run after the fix returned **PASS**, and the gate moved to READY TO SHIP only after every mandatory flow had a fresh PASS.

## Safety

- Kane is started with `spawn` and `shell: false`; the objective is one argv element. The frontend can never send a command.
- Test URLs must be http(s) on `localhost`, `127.0.0.1`, `::1` or `ALLOWED_TEST_HOSTS`. Project directories must sit under approved roots.
- One run per project at a time (409 otherwise). Hard timeout above Kane's own `--timeout`.
- Credentials are read from env or the Kane profile and scrubbed from stored logs and commands.
- The API has no authentication and is meant for your own machine. Do not expose it to a network. See [SECURITY.md](SECURITY.md).

## Optional extras

None of these are needed to run the project.

- **AWS mirror and Bedrock analysis.** Off by default. Copies evidence to S3 and history to DynamoDB, and can use Amazon Nova 2 Lite to word analyses. SQLite stays the source of truth and AWS can never change a verdict. Deploy steps, cost and teardown: [docs/AWS.md](docs/AWS.md).
- **Docker.** `docker compose up --build` runs the dashboard, API and TaskFlow. Without Kane in the image, runs report `NOT_RUN`. `WITH_KANE=true docker compose up --build` adds Chrome and Kane CLI; pass `LT_USERNAME` / `LT_ACCESS_KEY` at run time. The image runs the compiled backend (`start:prod`, not tsx). The base image was built and its API started; the `WITH_KANE=true` image was built once and ran one real Kane run, but the container worker is not production-tested. The local way above is the supported path. SQLite lives in `/data`, so mount a volume there if you want history to survive a container restart.
- **GitHub Actions.** `kane.yml` runs real Kane on pushes that touch `taskflow/`. It is skipped unless you add the repository secrets `LT_USERNAME` and `LT_ACCESS_KEY`.
- **Demo video recorder.** `node scripts/record-demo.mjs` records the real FAIL, repair, PASS loop with Playwright and Amazon Polly narration. See the header of that script for its extra installs.

## Known limits

- Local use only. There is no hosted demo.
- TaskFlow is dependency-free HTML/JS, so the sample app stays isolated and easy for an agent to edit.
- The analyzer matches wording in Kane's text and can return `UNKNOWN`. Bedrock helps on wording but mostly restates Kane's evidence.
- Native mobile testing is not included.

## Docs

[Architecture + folder structure](docs/ARCHITECTURE.md) · [Diagram source for draw.io](docs/architecture.drawio) · [AWS](docs/AWS.md) · [Kiro integration](docs/KIRO_INTEGRATION.md) · [Demo script](docs/DEMO_SCRIPT.md)

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. The short version: keep Kane results real, keep the demo bug inside `taskflow/`, never commit credentials, and run `npm run typecheck && npm test && npm run build` before opening a pull request.

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) (c) 2026 Dineshraj Dhanapathy.

## Third-party notices

- **Kane CLI** is a product of TestMu AI (formerly LambdaTest). KaneLoop runs it as an external tool and does not bundle it. This project is not affiliated with or endorsed by TestMu AI.
- **`AGENTS.md`** is TestMu AI's published instruction file for coding agents, kept here unmodified from https://www.testmuai.com/kane-cli-agent/AGENTS.md so agents in this repo follow the official Kane CLI rules. It remains TestMu AI's content, not covered by this project's MIT license. Check TestMu AI's terms if you redistribute it.
- **Kiro** (AWS) and **Amazon Bedrock / Nova** are AWS products used through their public interfaces.
- npm dependencies keep their own licenses (React, Express and the MCP SDK are MIT; AWS CDK is Apache-2.0).
