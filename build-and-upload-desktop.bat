@echo off
setlocal enabledelayedexpansion
title NonsenseChat - Build Desktop and Upload to VK Cloud S3

echo =====================================================================
echo   NonsenseChat Desktop: Build Release and Upload to VK Cloud S3
echo =====================================================================
echo.

set "ROOT_DIR=%~dp0"
set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "PATH=D:\NodeJs;%PATH%"
set "CSC_IDENTITY_AUTO_DISCOVERY=false"

if not "%~1"=="" (
    echo [1/4] Synchronizing Desktop version to %~1...
    node "%ROOT_DIR%\server\sync-desktop-version.js" "%~1"
    if errorlevel 1 exit /b 1
) else (
    echo [1/4] Using version from electron-desktop\package.json...
    node "%ROOT_DIR%\server\sync-desktop-version.js"
    if errorlevel 1 exit /b 1
)
echo.

echo [2/4] Building React UI (tsc + vite build)...
pushd "%ROOT_DIR%\desktop-react"
call npm run build
set "REACT_STATUS=%ERRORLEVEL%"
popd
if not "%REACT_STATUS%"=="0" (
    echo [ERROR] Desktop React build failed with code %REACT_STATUS%.
    exit /b %REACT_STATUS%
)
echo.

echo [3/4] Packaging NSIS Setup & app.asar via electron-builder...
pushd "%ROOT_DIR%\electron-desktop"
call npm run dist
set "ED_STATUS=%ERRORLEVEL%"
popd
if not "%ED_STATUS%"=="0" (
    echo [ERROR] electron-builder NSIS build failed with code %ED_STATUS%.
    exit /b %ED_STATUS%
)
echo.

echo [4/4] Uploading app.asar, Setup.exe and desktop-version.json to VK Cloud S3...
node "%ROOT_DIR%\server\upload-desktop-to-storage.js" %*
set "UP_STATUS=%ERRORLEVEL%"
if not "%UP_STATUS%"=="0" (
    echo [ERROR] VK Cloud upload failed with code %UP_STATUS%.
    exit /b %UP_STATUS%
)

echo.
echo =====================================================================
echo   SUCCESS: Desktop release built and uploaded to VK Cloud S3!
echo   Manifest JSON: https://hb.vkcs.cloud/noname/desktop-version.json
echo   Delta ASAR:    https://hb.vkcs.cloud/noname/nonsensechat-desktop.asar
echo   NSIS Setup:    https://hb.vkcs.cloud/noname/NonsenseChat-Setup.exe
echo =====================================================================
echo.
