<#
.SYNOPSIS
  Runs the KaneLoop verification (real Kane CLI browser runs) and reports the result to Kiro.

.DESCRIPTION
  Used by the Kiro hook .kiro/hooks/kaneloop-verification.json, or by hand.
  Exit codes (Kiro hook semantics: 0 = stdout goes to the agent, other = stderr goes to the agent as an error):
    0  READY TO SHIP: every mandatory flow passed in a fresh Kane run
    1  BLOCKED: a Kane flow FAILED. Stderr carries the failure report and repair instruction
    2  Not verified: environment problem (API, app, Kane CLI, sign-in), or Kane returned ERROR / NOT_RUN
  The raw API response is saved to .kaneloop/runs/ and .kaneloop/last-verification.json.
  This script never edits source code and never marks anything verified by itself.
#>
param(
  [string]$ProjectId = $env:KANELOOP_PROJECT_ID,
  [string]$ApiUrl = $(if ($env:KANELOOP_API) { $env:KANELOOP_API } else { 'http://localhost:4000' }),
  [string]$ProjectName = 'TaskFlow demo'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root '.kaneloop\runs'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function Fail-Env([string]$msg) {
  [Console]::Error.WriteLine("KANELOOP NOT VERIFIED (environment): $msg")
  exit 2
}

# 1. KaneLoop API
try { Invoke-RestMethod "$ApiUrl/api/health" -TimeoutSec 5 | Out-Null }
catch { Fail-Env "KaneLoop API is not reachable at $ApiUrl. Start it with: npm run dev" }

# 2. Kane CLI installed and signed in (no credentials are read or printed)
$kane = Invoke-RestMethod "$ApiUrl/api/kane/status" -TimeoutSec 30
if (-not $kane.installed) { Fail-Env $kane.message }
if (-not $kane.authenticated) { Fail-Env $kane.message }

# 3. Application under test
$tf = Invoke-RestMethod "$ApiUrl/api/taskflow" -TimeoutSec 10
if (-not $tf.running) {
  Invoke-RestMethod -Method Post "$ApiUrl/api/taskflow/start" -TimeoutSec 15 | Out-Null
  $tf = Invoke-RestMethod "$ApiUrl/api/taskflow" -TimeoutSec 10
  if (-not $tf.running) { Fail-Env "TaskFlow is not running at $($tf.url). Start it with: npm run taskflow" }
}

# 4. Project
if (-not $ProjectId) {
  $p = Invoke-RestMethod "$ApiUrl/api/projects" | Where-Object { $_.name -eq $ProjectName } | Select-Object -First 1
  if (-not $p) { Fail-Env "No project named '$ProjectName'. Create it on the Projects page (One-click TaskFlow demo)." }
  $ProjectId = $p.id
}

# 5. Real Kane execution (blocks until every mandatory flow finished)
$body = @{ trigger = 'cli' } | ConvertTo-Json
try {
  $res = Invoke-RestMethod -Method Post "$ApiUrl/api/projects/$ProjectId/verify" -ContentType 'application/json' -Body $body -TimeoutSec 3000
} catch {
  Fail-Env "Verification request failed: $($_.Exception.Message)"
}

# 6. Save raw output
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$raw = $res | ConvertTo-Json -Depth 12
$raw | Set-Content (Join-Path $outDir "verification-$stamp.json") -Encoding utf8
$raw | Set-Content (Join-Path $root '.kaneloop\last-verification.json') -Encoding utf8

# 7. Report
$lines = @()
foreach ($r in $res.results) { $lines += ('{0,-8} {1} ({2}){3}' -f $r.status, $r.flowName, $r.executionId, $(if ($r.failureReason) { ' - ' + $r.failureReason } else { '' })) }
$lines += "Gate: $($res.verification.status)"
$envProblem = @($res.results | Where-Object { $_.status -eq 'ERROR' -or $_.status -eq 'NOT_RUN' })
$failed = @($res.results | Where-Object { $_.status -eq 'FAIL' })

if ($res.verification.status -eq 'READY_TO_SHIP') {
  Write-Output ($lines -join "`n")
  Write-Output "Raw output: .kaneloop/last-verification.json"
  exit 0
}
$err = @('KANELOOP BLOCKED', ($lines -join "`n"))
foreach ($f in $failed) {
  if ($f.repair) { $err += "`n$($f.repair.instruction)" }
  elseif ($f.note) { $err += "`n$($f.note)" }
}
$err += "`nNext: $($res.next)"
$err += "Raw output: .kaneloop/last-verification.json"
[Console]::Error.WriteLine(($err -join "`n"))
if ($failed.Count -gt 0) { exit 1 }
if ($envProblem.Count -gt 0) { exit 2 }
exit 1
