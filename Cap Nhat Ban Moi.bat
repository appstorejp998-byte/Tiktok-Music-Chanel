@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================================
echo   PHAT HANH BAN CAP NHAT NHANH TIKTOK MUSIC (~0.4 MB)
echo ========================================================
python publish_update.py
echo.
pause
