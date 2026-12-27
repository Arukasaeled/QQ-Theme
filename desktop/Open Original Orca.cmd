@echo off
setlocal DisableDelayedExpansion
if not defined LOCALAPPDATA goto missing
set "ORIGINAL_ORCA=%LOCALAPPDATA%\Programs\orca\Orca.exe"
if not exist "%ORIGINAL_ORCA%" goto missing
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_RENDERER_URL="
set "ORCA_BACKGROUND_LAUNCH="
set "ORCA_DEV_USER_DATA_PATH="
set "ORCA_E2E_USER_DATA_DIR="
set "ORCA_USER_DATA_PATH="
start "" "%ORIGINAL_ORCA%"
exit /b %ERRORLEVEL%

:missing
echo Original Orca was not found. Open it from the Windows Start menu or install it first. 1>&2
pause
exit /b 1
