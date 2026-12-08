@echo off
setlocal
set "ROOT_DIR=%~dp0"
set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "PATH=D:\NodeJs;%PATH%"

call "%ROOT_DIR%\build-rustore.bat" %*
if errorlevel 1 exit /b 1

echo.
echo [6/6] Uploading build to RuStore Public API...
node "%ROOT_DIR%\server\publish-to-rustore.js" --commit
if errorlevel 1 exit /b 1
