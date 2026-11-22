@echo off
rem Student launcher for Windows (double-click or run from cmd.exe): runs scripts\start_lab.ps1.
rem Options are passed through, e.g.  start_lab.cmd --backend http://192.168.1.20:3001
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_lab.ps1" %*
set "RC=%ERRORLEVEL%"
endlocal & exit /b %RC%
