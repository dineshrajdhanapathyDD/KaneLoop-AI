# Launch post drafts

Fill in `<VIDEO_URL>` and post at least two yourself. Claims below match what the repo does today. Do not add numbers you have not re-checked.

Repo: https://github.com/dineshrajdhanapathyDD/KaneLoop-AI

## Show HN

**Title:** Show HN: KaneLoop, a coding agent that has to pass a real browser test before it can say "done"

**Body:**
I built KaneLoop for the TestMu AI "build with any agent, verify with Kane" challenge. A coding agent (Kiro) changes a small task app. Kane CLI drives real Chrome against it. If the run fails, KaneLoop turns the failure into a repair instruction, the agent fixes the code, and Kane runs again. The ship gate only opens on a fresh Kane PASS, never on an older one.

What it does:
- An MCP server (`kaneloop_verify`, `kaneloop_repair_report`, ...) so the agent can call Kane itself.
- A Kiro hook that verifies after a TaskFlow file is saved.
- A dashboard with executions, analyzer output, repair history and the ship gate.
- A planted bug in the sample app, so you can watch FAIL, repair, PASS happen.

What it does not do: it never edits code itself and never fabricates a result. PASS exists only when a real Kane run exits 0.

Demo (4 min): <VIDEO_URL>

## X thread

1/ Agents say "done" and the app is broken. I built KaneLoop: Kiro writes code, Kane CLI tests it in real Chrome, failures become repair instructions, and shipping is gated on a fresh PASS. <VIDEO_URL>

2/ The loop: build, test, analyze, repair, retest, ship. A stale PASS never counts. Once code changes after a run, the gate says BLOCKED until Kane runs again.

3/ Kiro talks to it through an MCP server, so the agent itself calls `kaneloop_verify` and `kaneloop_repair_report`. A save hook also triggers verification.

4/ Honest bits: KaneLoop does not edit code or fake results. A repair counts only when the agent reports it, and only a new Kane PASS closes it.

5/ Open source (MIT): https://github.com/dineshrajdhanapathyDD/KaneLoop-AI. Built for the @TestMuAI challenge.

## LinkedIn

I built KaneLoop for the TestMu AI "Build with any agent, verify with Kane" challenge.

The problem: coding agents report success without proving the app works. KaneLoop closes that gap. Kiro changes the code, Kane CLI tests it in a real browser, a failed run becomes a repair instruction, Kiro fixes it, and Kane retests. The ship gate opens only on a fresh passing run.

It includes an MCP server for the agent, a Kiro save hook, a dashboard, and a sample app with a planted bug so the full FAIL, repair, PASS loop can be replayed.

Video (4 min): <VIDEO_URL>
Code (MIT): https://github.com/dineshrajdhanapathyDD/KaneLoop-AI

## Reddit (r/programming or r/webdev, check each sub's self-promotion rules first)

**Title:** I made a loop where a coding agent has to pass a real-browser Kane CLI test before it can ship

**Body:** Short version of the HN text, plus the repo and video links. Mention what is not done: mobile testing and a hosted live demo are not included.
