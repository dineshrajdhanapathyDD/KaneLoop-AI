# DynamoDB Cost Report

> **Disclaimer:** This estimate covers **read/write request costs** and **storage costs** only, at DynamoDB Standard table class on-demand **full public rates** (the 25 GB storage free tier is NOT applied — it is account-wide and often already used). **Rates vary by region** — confirm the figure against the AWS DynamoDB pricing page (or `aws pricing get-products --service-code AmazonDynamoDB`) for the region you will deploy in before quoting it. The headline figure is **peak-sustained** — it assumes every pattern runs at its declared `peak_rps` continuously, 24/7 for a month (the worst case). Real on-demand spend tracks actual request volume; set `avg_rps` on patterns to also get an expected average-volume figure. For up-to-date pricing, refer to the [Amazon DynamoDB Pricing](https://aws.amazon.com/dynamodb/pricing/) page.

**Peak-Sustained Monthly Cost: $0.43**  *(every pattern at its declared `peak_rps`, sustained 24/7 — the worst case)*

**Expected Monthly Cost (your stated average volume): $0.01**  *(patterns driven at `avg_rps`; on-demand bills per request, so this is the realistic figure)*

| Source                  | Peak-Sustained | Expected |
| ----------------------- | -------------- | -------- |
| Storage                 | $0.30          | $0.01    |
| Read and write requests | $0.13          | $0.01    |

> **Cost concentration — item-size sensitivity.** One or more patterns drive a disproportionate share of the estimate. The calculator formulas are empirically verified; the remaining risk is in the inputs — particularly `estimated_item_size_bytes`. If any of these patterns' item sizes were guessed without an attribute walkthrough, the headline number could be off by tens of percent.

- `W1` contributes 50% of read/write cost. A 50% error in `estimated_item_size_bytes` on this pattern would move the headline number by ~25%. Revisit its attribute walkthrough if you haven't already, or rely on live validation to confirm the number.
- `R1` contributes 38% of read/write cost. A 50% error in `estimated_item_size_bytes` on this pattern would move the headline number by ~19%. Revisit its attribute walkthrough if you haven't already, or rely on live validation to confirm the number.

## Storage Costs

**Monthly Cost:** $0.30

*Priced at the full public Standard rate ($0.25/GB-month). The 25 GB free tier is not applied — it is account-wide and often already consumed by other tables.*

| Resource              | Type  | Storage (GB) | Monthly Cost |
| --------------------- | ----- | ------------ | ------------ |
| kaneloop-demo-history | Table | 1.20         | $0.30        |

## Access Pattern Costs

**Monthly Cost:** $0.13

| Pattern | Operation | Table/Index           | Peak RPS | RRU/WRU | Monthly Cost |
| ------- | --------- | --------------------- | -------- | ------- | ------------ |
| W1      | PutItem   | kaneloop-demo-history | 0.0      | 2.00    | $0.06        |
| R1      | Query     | kaneloop-demo-history | 0.1      | 1.50    | $0.05        |
| W2      | PutItem   | kaneloop-demo-history | 0.0      | 1.00    | $0.02        |