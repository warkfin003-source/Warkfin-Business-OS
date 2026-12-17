$ErrorActionPreference = "Stop"
$Project = Split-Path -Parent $PSScriptRoot
$Node = (Get-Command node.exe).Source
$Script = Join-Path $PSScriptRoot "scheduled-backup.js"
$Arguments = '"' + $Script + '"'
$Action = New-ScheduledTaskAction -Execute $Node -Argument $Arguments -WorkingDirectory $Project
$Trigger = New-ScheduledTaskTrigger -Daily -At 10:00PM
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "Warkfin Business OS Daily Backup" -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Description "Creates and verifies a daily Warkfin ICT Center SQLite backup." -Force | Out-Null
Write-Host "Daily backup scheduled for 10:00 PM while this Windows account is signed in." -ForegroundColor Green
Write-Host "Backups: $Project\data\backups"