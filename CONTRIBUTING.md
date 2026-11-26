# Contributing to KaneLoop AI

Thanks for helping. This project is small, so the process is light.

## Set up

```bash
git clone <your fork>
cd kaneloop-ai
npm install            # backend + frontend workspaces
npm run typecheck
npm test
```

You do **not** need Kane CLI, a TestMu account, Chrome or AWS to run the unit tests, type checks or the production build. Real browser runs do need them (see the README). Real runs spend Kane credits, so do not add tests that call Kane to the automated suite.

Requirements: Node.js 22.13 or newer.

## Layout

| Path | What it is |
|---|---|
| `backend/` | Express + TypeScript API, Kane integration (`services/kane/`), analyzer, ship gate, MCP server |
| `frontend/` | React + Vite + Tailwind dashboard. Pure logic is in `src/logic.ts` so it can be tested |
| `taskflow/` | Sample app under test. The controlled demo bug lives only here |
| `infra/` | CDK (TypeScript) stack for the optional S3 + DynamoDB mirror |
| `shared/` | Types used by backend and frontend |
| `scripts/` | Hook entry point and helpers |
| `.kiro/` | Kiro steering and hooks |

## Rules that protect the project's purpose

These are not style preferences. A change that breaks one will not be merged.

1. **Never fabricate or mock a Kane result in the product.** PASS exists only when a real Kane run exits 0 with a `run_end` status `passed`. Unit tests may use fixtures; the app may not.
2. **Never put the demo bug anywhere except `taskflow/`.** The dashboard and API must stay correct.
3. **AWS must not change a verdict.** SQLite is the source of truth; the S3/DynamoDB mirror is best effort.
4. **ERROR and NOT_RUN are not application bugs.** The analyzer must not send them to a model or tell anyone to change app code.
5. **No credentials in code, logs, fixtures, screenshots or commits.** Use environment variables or the Kane profile.
6. **No shell strings.** Run Kane with `spawn` and an argument array, never through a shell.
7. **Do not widen a repair.** The agent-facing repair report asks for the smallest fix and forbids editing the test.

## Making a change

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. Branch from `main`.
3. Keep the change focused. Do not mix refactors with fixes.
4. Add or update tests. Bug fixes need a test that fails without the fix.
5. Run before you push:

   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

6. If you changed `infra/`, also run `cd infra && npx cdk synth --strict` and `npx cdk diff`, and include the diff summary in the PR. Never deploy on someone else's behalf.
7. Update the docs when behavior changes (`README.md`, `docs/`).
8. Open a pull request and describe what changed, why, and how you checked it. Say plainly what you did **not** verify.

## Pull request checklist

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass
- [ ] New behavior has tests
- [ ] No secrets, account IDs, `.env` files, databases or evidence packs in the diff
- [ ] Docs updated
- [ ] The demo bug is still confined to `taskflow/`

## Style

TypeScript strict mode. Match the surrounding code. Plain, specific wording in docs and messages. When you claim something works, say how you checked it.

## Reporting bugs

Open an issue with the steps, what you expected, what happened, your Node version and OS. For anything security related, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
