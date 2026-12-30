@echo off
setlocal
pushd "%~dp0"
chcp 65001 >nul
set /p "QQ_ORCA_INSTALL_DIR=" < "orca-dir.txt"
start "" /wait "runtime\electron.exe" "%~dp0qq"
popd
