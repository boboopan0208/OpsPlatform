@echo off
chcp 65001 >nul
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp02-一键启动平台.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
if not defined OPS_NONINTERACTIVE (
    if not "%EXIT_CODE%"=="0" (
        echo.
        pause
    )
)
exit /b %EXIT_CODE%
