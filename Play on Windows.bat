@echo off
title Hollow Havana
cd /d "%~dp0"
set PORT=8642
echo.
echo   HOLLOW HAVANA - starting a local game server on http://localhost:%PORT%
echo   Keep this window open while you play. Close it to stop the game.
echo.
where python >nul 2>nul
if %errorlevel%==0 (
  start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%/"
  python -m http.server %PORT%
  goto :eof
)
where py >nul 2>nul
if %errorlevel%==0 (
  start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%/"
  py -m http.server %PORT%
  goto :eof
)
where npx >nul 2>nul
if %errorlevel%==0 (
  start "" /min cmd /c "timeout /t 4 >nul & start http://localhost:%PORT%/"
  npx --yes http-server -p %PORT% -c-1
  goto :eof
)
echo   Python or Node.js is needed to run the game locally.
echo   Install Python from https://www.python.org/downloads/ (tick "Add to PATH"), then run this again.
pause
