# AWS integration (optional)

KaneLoop runs fully local by default. Two optional AWS features exist. Both are off until you configure them, and neither can change a test verdict.

| Feature | What it does | Needs |
|---|---|---|
| **Evidence + history mirror** | After each Kane run, copies raw logs, the `.evidence` pack and screenshots to S3, and a slim history record to DynamoDB | `infra/` deployed, then `EVIDENCE_S3_BUCKET` and `HISTORY_TABLE` set |
| **Bedrock failure analysis** | Amazon Nova writes the root-cause text for a failed run | `ANALYSIS_PROVIDER=bedrock`, Bedrock model access |

## Design rules

- **SQLite stays the source of truth.** The ship gate, repair loop and dashboard read from SQLite. If S3 or DynamoDB is down, unreachable or denied, the execution gets `mirror.status = FAILED` and its verdict is untouched. This is tested (`mirror.test.ts`).
- **The mirror runs after the verdict is stored**, as a background step, so it never delays or alters a result.
- **Secrets are redacted** before anything is uploaded or written.
- **Verdicts for ERROR and NOT_RUN never go to a model.** Only real Kane `FAIL` results are sent to Bedrock. Model text containing commands, URLs or credentials is rejected and the heuristic analysis is used instead.

## Bedrock (verified)

Model: `us.amazon.nova-2-lite-v1:0` (the Nova 2 Lite inference profile in us-east-1; change with `BEDROCK_MODEL_ID`).

```bash
node scripts/check-bedrock.mjs <executionId>   # API must be running; creates no AWS resources
```

Verified on a real recorded failure (the demo's task-creation FAIL): Nova answered, category `DATA_PERSISTENCE`, confidence high. Nova restated Kane's evidence and did not find the missing `owner` field, so for this failure the built-in heuristic hint was as useful. Use Bedrock for wording and for failure types the heuristic patterns do not cover.

## Storage stack (`infra/`)

CDK (TypeScript). One stack: `kaneloop-demo-storage`.

| Resource | Details |
|---|---|
| S3 bucket `kaneloop-demo-evidence-<account>-<region>` | Block Public Access, SSE-S3, TLS-only policy, 90-day expiry, no versioning |
| DynamoDB `kaneloop-demo-history` | On-demand, PITR on. Key `projectId` (partition) + `recordKey` (sort). No GSI |
| Managed policy `kaneloop-demo-mirror-access` | Least privilege (PutObject/GetObject on `projects/*`, PutItem/Query on the table). **Attached to nothing.** |

History access pattern: "newest history for one project" is one `Query` on the partition key, newest first. `recordKey` is `<iso time>#EXEC#<id>` or `<iso time>#REPAIR#<id>`. Time comes first so executions and repairs interleave in true time order; putting the kind first would sort every repair after every execution (this was a real bug, found and fixed after the first deploy, with a regression test).

Tags on everything: `Project=kaneloop`, `Environment=demo`, `Owner=dines`, `ManagedBy=cdk`.

### Deploy

```powershell
cd infra
npm install
npx cdk synth --strict
npx cdk diff            # review: 7 new resources, nothing existing changed
npx cdk deploy          # asks for confirmation
```

On this Windows machine run long CDK commands in the background and log to a file, so a shell timeout cannot kill CDK mid-asset.

Then copy the stack outputs into `.env`:

```
EVIDENCE_S3_BUCKET=<EvidenceBucketName output>
HISTORY_TABLE=<HistoryTableName output>
AWS_REGION=us-east-1
```

Restart the API. Run `POST /api/mirror/backfill` (Settings page, "Backfill history") to copy existing runs.

### Credentials

The backend uses the AWS default credential chain (your CLI profile). The stack creates **no IAM users and no access keys**. To run the backend with narrower rights than an admin, attach `kaneloop-demo-mirror-access` to a role or user of your choice.

### Cost (us-east-1, on-demand)

Measured from 17 real runs: about 1.2 MB of evidence per execution (the pack plus about 18 screenshots).

| Item | Peak-sustained (worst case) | Expected (about 100 runs a month) |
|---|---|---|
| DynamoDB requests and storage (calculator: `infra/cost/cost_report.md`) | $0.43 | $0.01 |
| DynamoDB PITR (not in the calculator) | pennies at this size | pennies |
| S3 storage and PUTs (hand estimate from published S3 Standard rates, confirm before relying on it) | under $0.10 | under $0.05 |

Nothing here has an hourly charge: no NAT gateway, load balancer, OpenSearch or provisioned database. The 90-day expiry keeps S3 storage bounded.

### Tear down

```powershell
cd infra
npx cdk destroy
```

By default the bucket (with `autoDeleteObjects`) and table are removed with the stack. Deploy with `-c retain=true` to keep data after destroy; that also turns on table deletion protection.

## Amplify hosting for the dashboard (manual setup)

`amplify.yml` and `customHttp.yml` are in the repo root. The build was checked from a clean copy of the repo: `npm ci --workspace=frontend --include-workspace-root` then `npm run build --workspace=frontend`, both exit 0, output in `frontend/dist`.

In the Amplify console: Create new app, pick the repo and branch, tick **My app is a monorepo**, and enter `frontend` as the app root. Amplify then sets `AMPLIFY_MONOREPO_APP_ROOT=frontend`, which must match `appRoot` in `amplify.yml`. `customHttp.yml` adds security headers (HSTS, nosniff, frame deny).

**Important: Amplify hosts only the static dashboard.** The API, Kane CLI and Chrome cannot run there. The dashboard calls `/api/...` on its own origin, so a deployed dashboard shows errors until `/api` goes somewhere. Options:

1. **Local only (recommended).** Run the dashboard with `npm run dev`. Use Amplify only to show the UI shell.
2. **Rewrite `/api/<*>` to a running API.** In Amplify, Rewrites and redirects: source `/api/<*>`, target `https://<your-api-host>/api/<*>`, type `200 (Rewrite)`.

**Do not expose the API publicly as it is.** It has no authentication. Anyone who can reach it can start Kane runs (spending your TestMu credits), read raw logs and download evidence. If you need a public API, put authentication in front of it first (for example Cognito with an API Gateway authorizer) and restrict the origin.

Routing in the dashboard uses the URL hash (`#overview`), so no SPA fallback rule is needed.

## Not built

- Presigned download links for S3 evidence. Evidence is already served from the local copy.
