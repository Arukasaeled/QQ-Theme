@echo off
setlocal DisableDelayedExpansion
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_FORCE_IS_PACKAGED="
set "NODE_OPTIONS="
set "NODE_PATH="
set "ORCA_BACKGROUND_LAUNCH="
set "QQ_RUNTIME=%~dp0runtime\electron.exe"
set "QQ_APP=%~dp0runtime\resources\qq-portable"
if not exist "%QQ_RUNTIME%" goto incomplete
if not exist "%QQ_APP%\index.cjs" goto incomplete
if not exist "%QQ_APP%\qq-desktop.json" goto incomplete
pushd "%~dp0" || exit /b 1
start "" /wait "%QQ_RUNTIME%" "%QQ_APP%"
set "QQ_EXIT=%ERRORLEVEL%"
popd
exit /b %QQ_EXIT%

:incomplete
echo Extract the complete QQ Theme ZIP before launching. 1>&2
echo To use the original app, run Open Original Orca.cmd. 1>&2
pause
exit /b 1
