# Kiro integration

Mechanism chosen: **MCP server** (tools Kiro can call), plus a **hook** to trigger it and **steering** to constrain behaviour. MCP is the one path that returns structured data to the agent.

## 1. Register the MCP server

Add this to `.kiro/settings/mcp.json` (workspace) or `~/.kiro/settings/mcp.json`:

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

`kaneloop_verify` and `kaneloop_report_repair_applied` are left out of `autoApprove` on purpose: the first spends Kane credits, the second changes the gate.

## 2. Run the services

`npm run taskflow` and `npm run dev`.

## 3. The loop

1. Kiro edits TaskFlow. The `PostFileSave` hook in `.kiro/hooks/kaneloop-verification.json` runs `scripts/verify-with-kane.ps1`.
2. `kaneloop_verify` runs the mandatory flows through Kane in a real browser and returns status per flow.
3. On FAIL the result includes `repair.instruction` (scenario, failed step, category, root cause, rules).
4. Kiro fixes the source, calls `kaneloop_report_repair_applied`, then `kaneloop_verify` again.
5. Stop at the attempt limit. The steering file tells Kiro to report to the user.

Manual path: the dashboard Run Kane Test button, Analyzer page, and "I applied the fix myself" on Repair History.

## Tools

| Tool | Purpose |
|---|---|
| `kaneloop_status` | Kane readiness and project ids |
| `kaneloop_verify` | Real Kane run, analysis and repair instruction on failure |
| `kaneloop_repair_report` | Open repair instructions and gate status, no test run |
| `kaneloop_report_repair_applied` | Record that code was edited (does not mark anything verified) |
| `kaneloop_verification` | Ship gate |

## Without MCP

`node scripts/kaneloop-verify.mjs <projectId>` prints each result and repair instruction. Exit code 0 means READY TO SHIP, 1 means BLOCKED.

`node scripts/mcp-call.mjs <tool> key=value` calls any MCP tool from a terminal (used to test the server).

## Hooks (verified against the Kiro docs, hooks schema v1)

`.kiro/hooks/kaneloop-verification.json` uses `"version": "v1"` and PascalCase triggers.

| Hook | Trigger | Action |
|---|---|---|
| verify TaskFlow after file save | `PostFileSave`, matcher on `taskflow/public/*.js\|html\|css` | Command: `scripts/verify-with-kane.ps1` (timeout 900 s) |
| verify after spec task | `PostTaskExecution` | Agent prompt: call `kaneloop_verify` if `taskflow/` changed |

How results reach Kiro (per Kiro docs): exit 0 sends stdout to the agent as context; any other exit code sends stderr to the agent as a hook error. The script exits 0 for READY TO SHIP, 1 for a Kane FAIL (stderr holds the repair instruction), 2 for an environment problem.

Limits: a hook cannot resume the agent or authorize source edits. After a failure, Kiro reads the report, edits the code, calls `kaneloop_report_repair_applied`, and verification runs again (the next save triggers the hook, or call `kaneloop_verify`).

Each hook run executes every mandatory flow in a real browser and spends Kane credits (about 1 to 2 minutes per flow).

### Enable and test in the Kiro IDE
1. Start `npm run taskflow` and `npm run dev`; create the demo project on the Projects page.
2. Open Agent Hooks in the Kiro panel and confirm "KaneLoop: verify TaskFlow after file save" is listed and enabled.
3. Make the agent save a file under `taskflow/public/`. Check `.kaneloop/runs/` for a new `verification-*.json` and the dashboard for new executions with trigger `cli`.
4. To test the failure path, inject the demo bug from the Projects page; the hook output should carry the repair instruction.