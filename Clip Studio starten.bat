@echo off
title Clip Studio
cd /d "%~dp0"
set "PATH=%PATH%;%ProgramFiles%\nodejs;%LOCALAPPDATA%\Microsoft\WinGet\Links;%LOCALAPPDATA%\Programs\Python\Launcher;%LOCALAPPDATA%\Programs\Ollama"

if not exist "package.json" goto wrongfolder

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js fehlt und wird installiert ...
  winget install -e --id OpenJS.NodeJS.LTS
)
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo ffmpeg fehlt und wird installiert ...
  winget install -e --id Gyan.FFmpeg
)
where ollama >nul 2>nul
if errorlevel 1 (
  echo Die kostenlose KI Ollama fehlt und wird installiert ...
  winget install -e --id Ollama.Ollama
)
if exist ".venv\Scripts\python.exe" goto setup
py -3.13 -c "" >nul 2>nul
if not errorlevel 1 goto setup
py -3.12 -c "" >nul 2>nul
if not errorlevel 1 goto setup
py -3.11 -c "" >nul 2>nul
if not errorlevel 1 goto setup
echo Python 3.12 fehlt und wird installiert ...
winget install -e --id Python.Python.3.12

:setup
where node >nul 2>nul
if errorlevel 1 goto restart
if exist ".venv\Scripts\python.exe" if exist "web\.next\BUILD_ID" goto run
echo.
echo Clip Studio wird einmalig eingerichtet. Das kann einige Minuten dauern.
echo.
call npm run setup
if errorlevel 1 goto failed

:run
echo.
echo Clip Studio startet. Lass dieses Fenster offen, solange du die App benutzt.
echo.
call npm start
if errorlevel 1 goto failed
goto end

:wrongfolder
echo Diese Datei muss im entpackten Clip-Studio-Ordner liegen, neben package.json.
echo Klicke die ZIP-Datei mit rechts an und waehle "Alle extrahieren".
goto end

:restart
echo Die Installation ist noch nicht aktiv. Schliesse dieses Fenster und starte die Datei noch einmal.
goto end

:failed
echo.
echo Etwas hat nicht geklappt. Mach einen Screenshot von diesem Fenster und schick ihn Claude.

:end
echo.
pause
