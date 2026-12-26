@echo off
setlocal
pushd "%~dp0"
start "" /wait "runtime\electron.exe" "%~dp0qq"
popd
