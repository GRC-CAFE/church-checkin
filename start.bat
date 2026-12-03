@echo off
setlocal
cd /d "%~dp0"

if not exist logs mkdir logs
if "%NODE_ENV%"=="" set NODE_ENV=production
if "%PORT%"=="" set PORT=3000
if "%PUBLIC_PORT%"=="" set PUBLIC_PORT=3001

echo [%date% %time%] starting church-checkin >> logs\server.log
node server.js >> logs\server.log 2>&1
echo [%date% %time%] exited with code %ERRORLEVEL% >> logs\server.log
