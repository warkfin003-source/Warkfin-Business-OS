$ErrorActionPreference = "Stop"
$Project = Split-Path -Parent $PSScriptRoot
$TaskName = "Warkfin Business OS Server"
$RuleName = "Warkfin Business OS LAN 3001"

$Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$PrincipalCheck = New-Object Security.Principal.WindowsPrincipal($Identity)
if (!$PrincipalCheck.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run PowerShell as Administrator to configure the Private-network firewall rule."
}

$Launcher = Join-Path $Project "scripts\start-server.cmd"
if (!(Test-Path $Launcher)) { throw "Production server launcher not found: $Launcher" }
if (!(Test-Path (Join-Path $Project "server\index.js"))) { throw "Server file is missing." }
if (!(Test-Path (Join-Path $Project ".env"))) { throw "Private .env file is missing." }
if (!(Get-Command node.exe -ErrorAction SilentlyContinue)) { throw "Node.js is not installed or not on PATH." }

$Existing = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
if ($Existing) { $Existing | Remove-NetFirewallRule }
New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3001 -Profile Private -RemoteAddress LocalSubnet | Out-Null

# The launcher sets NODE_ENV=production so Express serves the built React application, not API-only responses.
$Arguments = '/c ""' + $Launcher + '""'
$Action = New-ScheduledTaskAction -Execute $env:ComSpec -Argument $Arguments -WorkingDirectory $Project
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
$TaskPrincipal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $TaskPrincipal -Description "Starts Warkfin Business OS in production mode after owner sign-in." -Force | Out-Null

Write-Host "Private LAN firewall rule and production-mode logon startup task configured." -ForegroundColor Green
Write-Host "The launcher writes output to logs\server.log and logs\server-error.log."
Write-Host "Port 3001 is allowed only from the local subnet on Private network profiles."
Write-Host "For NetBird remote devices, keep the separate exact-IP NetBird firewall rule."
Write-Host "Do not enable router port forwarding or change the rule to Public."
Write-Host ("Host URL: http://localhost:3001")
Write-Host "Start the task now with: Start-ScheduledTask -TaskName '$TaskName'"
