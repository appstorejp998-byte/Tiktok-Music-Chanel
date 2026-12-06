@echo off
setlocal
title Tiktok Music
cd /d "%~dp0Tiktok Music App" || goto failed
call npm.cmd start
if errorlevel 1 goto failed
exit /b 0

:failed
echo Failed to start Tiktok Music.
pause
exit /b 1
