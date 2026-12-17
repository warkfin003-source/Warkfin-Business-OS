$ErrorActionPreference = "Stop"
$Project = Split-Path -Parent $PSScriptRoot
$TaskName = "Warkfin Business OS Server"
$RuleName = "Warkfin Business OS LAN 3001"

$Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$PrincipalCheck = New-Object Security.Principal.WindowsPrincipal($Identity)
if (!$PrincipalCheck.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run PowerShell as Administrator to configure the Private-network firewall rule."
}

$Node = (Get-Command node.exe).Source
$ServerFile = Join-Path $Project "server\index.js"
if (!(Test-Path $ServerFile)) { throw "Server file not found: $ServerFile" }
if (!(Test-Path (Join-Path $Project ".env"))) { throw "Private .env file is missing." }

$Existing = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
if ($Existing) { $Existing | Remove-NetFirewallRule }
New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3001 -Profile Private -RemoteAddress LocalSubnet | Out-Null

$Action = New-ScheduledTaskAction -Execute $Node -Argument "server/index.js" -WorkingDirectory $Project
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
$TaskPrincipal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $TaskPrincipal -Description "Starts Warkfin Business OS on the trusted local network." -Force | Out-Null

Write-Host "Private LAN firewall rule and user-logon startup task configured." -ForegroundColor Green
Write-Host "Port 3001 is allowed only from the local subnet on Private network profiles."
Write-Host "Do not enable router port forwarding or change the rule to Public."
Write-Host ("Host URL: http://" + $env:COMPUTERNAME + ":3001")
Write-Host "Restart Windows or start the task from Task Scheduler."
