@echo off
chcp 65001 >nul
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp01-环境体检与初始化.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
if not defined OPS_NONINTERACTIVE (
    echo.
    pause
)
exit /b %EXIT_CODE%
