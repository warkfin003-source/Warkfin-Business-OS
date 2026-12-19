[CmdletBinding()]
param(
  [string]$HostAddress = "100.111.160.110",
  [int]$Port = 3001,
  [string]$ExpectedVersion = "0.9.0"
)
$ErrorActionPreference = "Continue"
$Results = New-Object System.Collections.Generic.List[object]
function Add-Check([string]$Name, [bool]$Ok, [string]$Detail) {
  $Results.Add([pscustomobject]@{ Result = if ($Ok) { "PASS" } else { "FAIL" }; Check = $Name; Detail = $Detail })
}
try {
  $zone = [TimeZoneInfo]::FindSystemTimeZoneById("W. Central Africa Standard Time")
  $wat = [TimeZoneInfo]::ConvertTime((Get-Date), $zone).ToString("yyyy-MM-dd HH:mm:ss")
} catch { $wat = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss") + " (local time; WAT conversion unavailable)" }
Write-Host ""
Write-Host "WARKFIN BUSINESS OS — STAFF DEVICE NETWORK CHECK" -ForegroundColor Cyan
Write-Host "Device: $env:COMPUTERNAME"
Write-Host "WAT time: $wat"
Write-Host ("Target: http://" + $HostAddress + ":" + $Port)
$netbird = Get-Command netbird -ErrorAction SilentlyContinue
if (!$netbird) {
  Add-Check "NetBird CLI available" $false "Install and connect the authorised NetBird client."
} else {
  $status = (& netbird status 2>&1 | Out-String)
  $connected = $status -match "Management:\s*Connected"
  Add-Check "NetBird management" $connected (($status -split "\r?\n" | Where-Object { $_ -match "Management:|Signal:|Relays:|Peers count:" }) -join "; ")
}
$tcp = Test-NetConnection -ComputerName $HostAddress -Port $Port -WarningAction SilentlyContinue
Add-Check ("TCP " + $Port + " reachability") ([bool]$tcp.TcpTestSucceeded) ("Remote address: " + $HostAddress)
try {
  $health = Invoke-RestMethod -Uri ("http://" + $HostAddress + ":" + $Port + "/api/health") -TimeoutSec 15
  $ok = ($health.ok -eq $true -and $health.version -eq $ExpectedVersion)
  Add-Check "Warkfin health/version" $ok ("Version: " + $health.version)
} catch {
  Add-Check "Warkfin health/version" $false $_.Exception.Message
}
Write-Host ""
Write-Host "=== RESULTS ===" -ForegroundColor Cyan
$Results | Format-Table -AutoSize
$failed = @($Results | Where-Object Result -eq "FAIL").Count
Write-Host ("Passed: {0} | Failed: {1}" -f ($Results.Count - $failed), $failed)
if ($failed -gt 0) { exit 1 }
Write-Host "Network check passed. Run the role-specific acceptance check next." -ForegroundColor Green
exit 0
