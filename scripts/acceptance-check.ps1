[CmdletBinding()]
param(
  [string]$BaseUrl = "http://127.0.0.1:3001",
  [ValidateSet("owner", "staff")]
  [string]$ExpectedRole = "owner"
)
$ErrorActionPreference = "Stop"
$BaseUrl = $BaseUrl.TrimEnd("/")
$Session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$Passed = 0; $Failed = 0
$Results = New-Object System.Collections.Generic.List[object]
function Add-Result([string]$Name, [bool]$Ok, [string]$Detail) {
  if ($Ok) { $script:Passed++ } else { $script:Failed++ }
  $script:Results.Add([pscustomobject]@{ Result = if ($Ok) { "PASS" } else { "FAIL" }; Check = $Name; Detail = $Detail })
}
Write-Host "`nWARKFIN BUSINESS OS — READ-ONLY ACCEPTANCE CHECK" -ForegroundColor Cyan
Write-Host "Target: $BaseUrl"
Write-Host "Expected account role: $ExpectedRole"
Write-Host "No business transactions are created. Login/logout audit entries are recorded.`n"
try {
  $health = Invoke-RestMethod -Uri "$BaseUrl/api/health" -Method Get -TimeoutSec 15
  $ok = ($health.ok -eq $true -and $health.app -eq "Warkfin Business OS" -and $health.version)
  Add-Result "Application health" $ok ("Version: " + $health.version)
} catch {
  Add-Result "Application health" $false $_.Exception.Message
  $Results | Format-Table -AutoSize
  throw "Application health endpoint is unreachable. Check server and URL."
}
$loginEmail = Read-Host "Account login email"
$securePassword = Read-Host "Account password" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
  $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  $body = @{ email = $loginEmail; password = $plainPassword } | ConvertTo-Json
  $login = $null
  try {
    $login = Invoke-RestMethod -Uri "$BaseUrl/api/auth/login" -Method Post -WebSession $Session -ContentType "application/json" -Body $body -TimeoutSec 20
    $roleOk = ($login.user.role -eq $ExpectedRole)
    Add-Result "Account sign-in" $roleOk ("Authenticated role: " + $login.user.role)
    if (!$roleOk) { throw "Expected role '$ExpectedRole' but received '$($login.user.role)'." }
  } catch {
    if (!$login) { Add-Result "Account sign-in" $false $_.Exception.Message }
    throw "Account sign-in failed or the account has the wrong role. Credentials are not saved by this script."
  }
} finally {
  $plainPassword = $null; $body = $null
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  $securePassword = $null
}
try {
  $me = Invoke-RestMethod -Uri "$BaseUrl/api/auth/me" -Method Get -WebSession $Session -TimeoutSec 15
  Add-Result "Authenticated session" ($me.user.role -eq $ExpectedRole) "Session cookie accepted."
  if ($ExpectedRole -eq "owner") {
    $endpoints = @(
      "/api/dashboard","/api/services","/api/customers","/api/jobs","/api/payments",
      "/api/shifts","/api/bank-accounts","/api/debts","/api/inventory","/api/suppliers",
      "/api/purchases","/api/refunds","/api/cashbook","/api/expenses","/api/staff",
      "/api/reports/daily","/api/accounting/summary","/api/accounting/opening-balances","/api/accounting/bank-reconciliations","/api/moniepoint/status"
    )
  } else {
    # Only endpoints currently authorised to staff accounts. Owner-only
    # accounting, staff administration, inventory and finance endpoints are
    # intentionally excluded from the staff acceptance run.
    $endpoints = @(
      "/api/dashboard","/api/services","/api/customers","/api/jobs",
      "/api/payments","/api/shifts","/api/bank-accounts"
    )
  }
  foreach ($endpoint in $endpoints) {
    try {
      $null = Invoke-RestMethod -Uri ($BaseUrl + $endpoint) -Method Get -WebSession $Session -TimeoutSec 20
      Add-Result ("GET " + $endpoint) $true "Authenticated read succeeded."
    } catch {
      $status = if ($_.Exception.Response) { $_.Exception.Response.StatusCode.value__ } else { "N/A" }
      Add-Result ("GET " + $endpoint) $false ("HTTP " + $status + ": " + $_.Exception.Message)
    }
  }
} finally {
  try {
    $null = Invoke-RestMethod -Uri "$BaseUrl/api/auth/logout" -Method Post -WebSession $Session -ContentType "application/json" -Body "{}" -TimeoutSec 15
    Add-Result "Logout" $true "Session ended successfully."
  } catch { Add-Result "Logout" $false $_.Exception.Message }
}
Write-Host "`n=== RESULTS ===" -ForegroundColor Cyan
$Results | Format-Table -AutoSize
Write-Host ("Passed: {0} | Failed: {1}" -f $Passed, $Failed)
if ($Failed -gt 0) { Write-Host "Acceptance check is NOT clean." -ForegroundColor Red; exit 1 }
Write-Host "All read-only $ExpectedRole account checks passed. Manual device and workflow checks remain separate." -ForegroundColor Green
exit 0
