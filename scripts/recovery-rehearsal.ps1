[CmdletBinding()]
param(
  [string]$BackupPath = ""
)
$ErrorActionPreference = "Stop"
$Project = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
Set-Location $Project

if ([string]::IsNullOrWhiteSpace($BackupPath)) {
  $Candidate = Get-ChildItem -Path (Join-Path $Project "data/backups") -Filter "*.sqlite" -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (!$Candidate) { throw "No SQLite backup found in data/backups." }
  $BackupPath = $Candidate.FullName
}
$BackupPath = [IO.Path]::GetFullPath($BackupPath)
if (!(Test-Path $BackupPath -PathType Leaf)) { throw "Backup file not found: $BackupPath" }

$BackupHashBefore = (Get-FileHash $BackupPath -Algorithm SHA256).Hash
$TempRoot = Join-Path $env:TEMP ("Warkfin-Recovery-" + [guid]::NewGuid().ToString("N"))
$TempDb = Join-Path $TempRoot "rehearsal.sqlite"
$OldDatabaseFile = $env:DATABASE_FILE
$OldPort = $env:PORT

try {
  New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null
  $env:DATABASE_FILE = $TempDb
  $env:PORT = "0"

  $CreateSql = 'const DB=require("better-sqlite3"); const db=new DB(process.env.DATABASE_FILE); db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT); CREATE TABLE customers(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE jobs(id INTEGER PRIMARY KEY,description TEXT); CREATE TABLE payments(id INTEGER PRIMARY KEY,amount REAL);"); db.prepare("INSERT INTO users(email) VALUES(?)").run("placeholder@warkfin.local"); db.close();'
  node -e $CreateSql
  if ($LASTEXITCODE -ne 0) { throw "Could not create disposable recovery database." }

  Write-Host ""
  Write-Host "WARKFIN BUSINESS OS — ISOLATED BACKUP RECOVERY REHEARSAL" -ForegroundColor Cyan
  Write-Host "Backup: $BackupPath"
  Write-Host "Production server and live database will not be used."

  node (Join-Path $Project "scripts/restore.js") $BackupPath
  if ($LASTEXITCODE -ne 0) { throw "Restore rehearsal failed." }

  $VerifySql = 'const DB=require("better-sqlite3"); const db=new DB(process.env.DATABASE_FILE,{readonly:true,fileMustExist:true}); try { const integrity=db.pragma("integrity_check",{simple:true}); if(integrity!=="ok") throw new Error("Integrity check failed"); const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type=''table''").all().map(x=>x.name)); for(const n of ["users","customers","jobs","payments"]) if(!tables.has(n)) throw new Error("Missing table: "+n); console.log(JSON.stringify({integrity,requiredTables:true,userCount:db.prepare("SELECT COUNT(*) n FROM users").get().n,tableCount:tables.size})); } finally { db.close(); }'
  node -e $VerifySql
  if ($LASTEXITCODE -ne 0) { throw "Restored backup failed verification." }

  $Safety = Get-ChildItem -Path $TempRoot -Filter "*.before-restore-*.sqlite" -File
  if (!$Safety) { throw "Restore did not retain its pre-restore safety copy." }
  $BackupHashAfter = (Get-FileHash $BackupPath -Algorithm SHA256).Hash
  if ($BackupHashBefore -ne $BackupHashAfter) { throw "Source backup changed during the rehearsal." }

  Write-Host ""
  Write-Host "PASS: actual backup restored in a disposable database, integrity verified, safety copy retained, source backup unchanged." -ForegroundColor Green
  Write-Host "The live database, .env and running Warkfin server were not modified."
}
finally {
  if ($null -eq $OldDatabaseFile) { Remove-Item Env:DATABASE_FILE -ErrorAction SilentlyContinue } else { $env:DATABASE_FILE = $OldDatabaseFile }
  if ($null -eq $OldPort) { Remove-Item Env:PORT -ErrorAction SilentlyContinue } else { $env:PORT = $OldPort }
  if (Test-Path $TempRoot) { Remove-Item $TempRoot -Recurse -Force -ErrorAction SilentlyContinue }
}
