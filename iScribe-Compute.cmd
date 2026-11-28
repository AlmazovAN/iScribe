@echo off
setlocal
cd /d "%~dp0"
call npm.cmd ci
if errorlevel 1 goto failed
call npm.cmd run build:web
if errorlevel 1 goto failed
call npm.cmd run release:check:web
if errorlevel 1 goto failed
echo Open http://127.0.0.1:4175/ in Chrome or Edge after the server starts.
echo Keep this window open while using iScribe. Ctrl+C stops the local server.
call npm.cmd run serve:isolated
exit /b %errorlevel%
:failed
echo Build or validation failed. Local server was not started.
pause
exit /b 1
