---
inclusion: always
---

# KaneLoop testing and repair rules

Follow `AGENTS.md` (official Kane CLI agent instructions) for every Kane command. In this repo the commands run through the KaneLoop API, which adds `--agent`, `--headless`, `--timeout`, `--max-steps`, `--url` and the `KANE_CLI_USER_AGENT=kiro` tag.

## Verify after changes
After you change anything under `taskflow/`, call the MCP tool `kaneloop_verify` (find the project id with `kaneloop_status`). Or run `powershell -File scripts/verify-with-kane.ps1`.

## Reading results
| Status | Meaning | What you do |
|---|---|---|
| PASS | Kane exit 0 and `run_end` passed | Report it with the execution id |
| FAIL | Kane ran and the objective did not pass | Repair the code (below) |
| ERROR | Kane did not start, timed out or was cancelled | Fix the environment. Do not edit app code |
| NOT_RUN | Kane missing, not signed in, or the app is unreachable | Fix the environment |

## Repair loop
1. Read `repair.instruction` from the result (or call `kaneloop_repair_report`).
2. Make the smallest change in the application source that fixes the observed behavior.
3. Never edit the test objective, weaken an assertion, or hard-code values to get a pass.
4. Call `kaneloop_report_repair_applied` with the repair id and a note naming the file.
5. Call `kaneloop_verify` again. A fresh Kane run is mandatory after every repair.
6. Maximum 3 repair attempts per flow. After that, stop and report to the user. The gate shows BLOCKED.
7. Inconclusive means not verified. Never treat ERROR, NOT_RUN or a missing `run_end` as PASS.

## Important TaskFlow journeys (stored as flows in the KaneLoop project)
Application health, login, task creation, task completion, and a regression flow that ends with a page refresh and a persistence check.

## Hooks
`.kiro/hooks/kaneloop-verification.json` runs `scripts/verify-with-kane.ps1` after TaskFlow files are saved. A hook cannot resume the agent or authorize edits. Its stderr (the failure report) reaches you as a hook error: read it, repair, report, verify again.
