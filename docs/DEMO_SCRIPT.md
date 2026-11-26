# Demo script (about 4:30)

Prep, before recording:

1. `kane-cli login --oauth`, Chrome installed.
2. `npm run dev` (API, dashboard and TaskFlow all start).
3. `npm run setup:kiro`, then reconnect MCP servers in Kiro. Check that the `kaneloop_*` tools are listed.
4. `npm run demo:reset` so TaskFlow has no bug. Open http://localhost:5173 next to the Kiro chat.

Kane runs take 30 to 90 seconds each. Talk through the wait, or cut it in the edit and say so.

| Time | Screen | Say / do |
|---|---|---|
| 0:00 | Overview | "Coding agents say it works. KaneLoop makes them prove it. Build, test in a real browser with Kane CLI, repair, retest, and only then ship." |
| 0:25 | Projects, "TaskFlow demo" | "A sample task app with 5 journeys: health, login, create task, complete task, and a refresh-persistence regression." |
| 0:40 | Kiro chat | Prompt: `Call kaneloop_status, then kaneloop_verify for the TaskFlow project.` Kiro calls the MCP tools. |
| 1:00 | Executions | Steps stream in from the real Chrome run. Result PASS. Ship gate: READY TO SHIP, with execution ids. |
| 1:30 | Projects | Press **Inject demo bug**. "The bug is only in `taskflow/public/app.js`. The gate still shows the old PASS. An old PASS proves nothing." |
| 1:50 | Kiro chat | Prompt: `Run kaneloop_verify again.` Result FAIL: the task list stays empty after Create. Gate: BLOCKED. |
| 2:30 | AI Analyzer | Category, failed action, probable cause, repair instruction. "The original scenario is preserved. The analyzer never rewrites the test." |
| 2:50 | Kiro chat | Prompt: `Use kaneloop_repair_report and fix the failure in TaskFlow.` Kiro edits `createTask` in `taskflow/public/app.js`, then calls `kaneloop_report_repair_applied`. |
| 3:25 | Repair History | Loop shows FIX done, RETEST active. Gate stays BLOCKED: "repaired after last run". |
| 3:40 | Kiro chat | Prompt: `Verify again.` Fresh Kane run: PASS. Repair becomes RETESTED_PASS. Gate: READY TO SHIP. |
| 4:15 | Executions | "Every PASS here is a real Kane exit 0 with a `run_end` of passed. KaneLoop never edits code and never fabricates a result." |
| 4:30 | End | Repo URL. |

Optional extra (not in the 4:30 cut): the `PostFileSave` hook. Save `taskflow/public/app.js` and the hook runs `node scripts/verify-with-kane.mjs`. It spends Kane credits on each save, so leave it off while recording unless you want it.

Reset between takes: `npm run demo:reset`. It restores known-good code and is not counted as a repair.
