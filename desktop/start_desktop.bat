@echo off
chcp 65001 >nul
title BetterDynFirework Studio Desktop (source mode)
cd /d "%~dp0"
python desktop_app.py
if errorlevel 1 pause
