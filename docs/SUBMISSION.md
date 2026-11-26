# Submission notes

Fill in and paste into the submission form. Deadline 2026-11-26 23:59 IST.

## Links
- Repository (public, MIT): https://github.com/dineshrajdhanapathyDD/KaneLoop-AI
- Demo video (YouTube, 3 to 5 min): <VIDEO_URL>
- Public posts (at least 2): <POST_URL_1>, <POST_URL_2>
- Live URL: none. The loop needs a local Chrome and a signed-in Kane CLI, so judges run it locally. Leave the field blank.

## Short description
KaneLoop AI closes the loop between a coding agent and Kane CLI. Kiro changes the code, Kane tests it in real Chrome, a failure becomes a repair instruction, Kiro fixes it, Kane retests, and the ship gate opens only on a fresh PASS.

## How it meets the three bars
1. Works end to end: `npm run dev` starts API, dashboard and TaskFlow. `npm run verify` runs the 5 TaskFlow flows with real Kane runs.
2. Kane caught and proved something: the planted bug makes the create-task flow FAIL (task list stays empty). After the fix, a new Kane run PASSes. Execution ids are in the dashboard.
3. Agent and Kane talked: Kiro calls `kaneloop_verify`, `kaneloop_repair_report` and `kaneloop_report_repair_applied` through the MCP server. A `PostFileSave` hook also runs verification.

## How judges run it
See "Judge quick start" in README.md. Fallback if Kane credits or Chrome are unavailable: the recorded run in the video.

## Not included
Native mobile testing, a hosted live demo.
