@echo off
chcp 65001 >nul
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp03-AI全量自动化自检.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
if not defined OPS_NONINTERACTIVE (
    echo.
    pause
)
exit /b %EXIT_CODE%
