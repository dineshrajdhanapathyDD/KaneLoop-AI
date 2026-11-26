# Demo script (about 6 minutes)

Prep: `npm run taskflow`, `npm run dev`, Kane signed in, Kiro with the `kaneloop` MCP server. Open http://localhost:5173.

1. **Overview.** "Build, test, fix, ship. PASS only appears when a real Kane run confirms it."
2. **Projects → One-click TaskFlow demo.** Creates the project and one mandatory flow.
3. **Run Kane Test.** Go to Executions. Steps stream in live from the real browser run. Result: PASS, with screenshots and the `.evidence` pack. Ship gate: READY TO SHIP.
4. **Projects → Inject demo bug.** The bug is only in `taskflow/public/app.js`. Gate still shows the old PASS, but the next run decides.
5. **Run Kane Test.** Result: FAIL, "task list stays empty". Gate: BLOCKED. An older PASS does not help.
6. **AI Analyzer.** Category, failed action, probable root cause, repair instruction. Original scenario preserved.
7. **Kiro.** Prompt: "Use kaneloop_repair_report for TaskFlow and fix the failure." Kiro reads the instruction, edits `createTask` (adds `owner: currentUser`), calls `kaneloop_report_repair_applied`.
8. **Repair History.** Loop shows FIX done, RETEST active. Gate: BLOCKED, "repaired after last run".
9. **Kiro calls `kaneloop_verify`** (or press Run Kane Test). Fresh Kane run: PASS. Repair becomes RETESTED_PASS. Gate: READY TO SHIP with evidence ids.
10. **Reset demo** (Projects) to repeat. This is not counted as a repair.

Say out loud: KaneLoop never edits code itself; a fix counts only when Kiro or the user reports it, and only a fresh Kane PASS closes the gate.
