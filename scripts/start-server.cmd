@echo off
setlocal
cd /d "%~dp0.."
set "NODE_ENV=production"
if not exist logs mkdir logs
node server\index.js >> logs\server.log 2>> logs\server-error.log
exit /b %ERRORLEVEL%
