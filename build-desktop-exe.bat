@echo off
title Build Nonsense Chat Desktop v3.0
setlocal

if exist "D:\NodeJs\node.exe" (
    set "PATH=D:\NodeJs;%PATH%"
)
if exist "D:\Qt\Tools\mingw1310_64\bin\g++.exe" (
    set "PATH=D:\Qt\Tools\mingw1310_64\bin;%PATH%"
)

echo ========================================================
echo   Building Nonsense Chat Desktop v3.0 (Multi-Language)
echo ========================================================
echo.

where g++ >nul 2>&1
if not errorlevel 1 (
    echo 1. Compiling C++17 Win32 Native Helper...
    g++ -std=c++17 -O2 -s -static -static-libgcc -static-libstdc++ "%~dp0electron-desktop\native\win32_bridge.cpp" -o "%~dp0electron-desktop\native\nc_win32.exe" -ldwmapi -lshell32 -luser32 -lgdi32
    if errorlevel 1 (
        echo C++ helper compilation failed!
        exit /b 1
    )
)

echo 2. Building TypeScript + React UI bundle (desktop-react)...
cd /d "%~dp0desktop-react"
call npm run build
if errorlevel 1 (
    echo Vite/TypeScript build failed!
    exit /b 1
)

echo 3. Syncing icons and server...
copy /Y "%~dp0public\favicon.ico" "%~dp0electron-desktop\public\favicon.ico" >nul 2>&1
copy /Y "%~dp0public\icon.ico" "%~dp0electron-desktop\public\icon.ico" >nul 2>&1
copy /Y "%~dp0public\logo.png" "%~dp0electron-desktop\public\logo.png" >nul 2>&1
copy /Y "%~dp0server\local-backend.js" "%~dp0electron-desktop\server\local-backend.js" >nul 2>&1

echo 4. Packaging desktop client resources (app.asar + native + sidecar)...
cd /d "%~dp0electron-desktop"

if exist "dist\Nonsense Chat-win32-x64\resources" (
    if exist "staging" rmdir /s /q "staging"
    mkdir "staging"
    copy /Y "main.js" "staging\" >nul
    copy /Y "preload.js" "staging\" >nul
    copy /Y "toast-preload.js" "staging\" >nul
    copy /Y "updater.js" "staging\" >nul
    copy /Y "package.json" "staging\" >nul
    xcopy /E /I /Y "public" "staging\public" >nul
    xcopy /E /I /Y "server" "staging\server" >nul
    if exist "staging\public\*.apk" del /q "staging\public\*.apk" >nul 2>&1
    if exist "staging\public\*.zip" del /q "staging\public\*.zip" >nul 2>&1
    call node_modules\.bin\asar.cmd pack "staging" "dist\Nonsense Chat-win32-x64\resources\app.asar"
    rmdir /s /q "staging"
    xcopy /E /I /Y "native" "dist\Nonsense Chat-win32-x64\resources\native" >nul
    xcopy /E /I /Y "sidecar" "dist\Nonsense Chat-win32-x64\resources\sidecar" >nul
) else (
    call npm run pack
)

if errorlevel 1 (
    echo Packaging failed!
    exit /b 1
)

echo.
echo ========================================================
echo   SUCCESS! Desktop Executable ready at:
echo   electron-desktop\dist\Nonsense Chat-win32-x64\Nonsense Chat.exe
echo ========================================================
