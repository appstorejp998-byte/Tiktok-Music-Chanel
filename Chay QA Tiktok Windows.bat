@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0QA-Windows.ps1" -InstallDependencies -RunRendererBuild -OpenApp
pause
