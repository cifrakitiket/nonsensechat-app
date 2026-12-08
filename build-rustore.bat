@echo off
setlocal enabledelayedexpansion
title NonsenseChat - Build RuStore Release APK + AAB

echo =====================================================================
echo   NonsenseChat: Build RuStore Release APK + AAB (arm64-v8a)
echo =====================================================================
echo.

set "ROOT_DIR=%~dp0"
set "ROOT_DIR=%ROOT_DIR:~0,-1%"

set "JAVA_HOME=D:\jdk17"
set "ANDROID_HOME=D:\androidsdk"
set "PATH=D:\NodeJs;%JAVA_HOME%\bin;%PATH%"

if not exist "%JAVA_HOME%\bin\javac.exe" (
    echo [ERROR] JDK 17 not found at %JAVA_HOME%
    exit /b 1
)
if not exist "%ANDROID_HOME%" (
    echo [ERROR] Android SDK not found at %ANDROID_HOME%
    exit /b 1
)

if not "%~1"=="" (
    echo [1/6] Synchronizing version %~1...
    node "%ROOT_DIR%\server\sync-version.js" %~1
    if errorlevel 1 exit /b 1
)

echo [2/6] Preparing RuStore assets and running Python pre-build optimizer...
"D:\python\python.exe" "%ROOT_DIR%\tools\optimize_mobile_build.py" --pre
if errorlevel 1 exit /b 1
"D:\python\python.exe" "%ROOT_DIR%\tools\prepare_rustore_assets.py" --prepare
if errorlevel 1 exit /b 1

echo [3/6] Building RuStore Release APK and AAB (-PrustoreBuild=true)...
pushd "%ROOT_DIR%\react-native-android\android"
call gradlew.bat assembleRelease bundleRelease -PrustoreBuild=true
set "GRADLE_STATUS=%ERRORLEVEL%"
popd
if not "%GRADLE_STATUS%"=="0" (
    echo [ERROR] Gradle RuStore build failed with code %GRADLE_STATUS%
    exit /b %GRADLE_STATUS%
)

echo [4/6] Copying RuStore artifacts to dist-rustore\...
if not exist "%ROOT_DIR%\dist-rustore" mkdir "%ROOT_DIR%\dist-rustore"
set "RS_APK=%ROOT_DIR%\react-native-android\android\app\build\outputs\apk\release\app-release.apk"
set "RS_AAB=%ROOT_DIR%\react-native-android\android\app\build\outputs\bundle\release\app-release.aab"

copy /Y "%RS_APK%" "%ROOT_DIR%\dist-rustore\NonsenseChat-rustore.apk" >nul
copy /Y "%RS_AAB%" "%ROOT_DIR%\dist-rustore\NonsenseChat-rustore.aab" >nul
copy /Y "%ROOT_DIR%\rustore\icon-512x512.png" "%ROOT_DIR%\dist-rustore\icon-512x512.png" >nul
copy /Y "%ROOT_DIR%\rustore\rustore-upload-cert.pem" "%ROOT_DIR%\dist-rustore\rustore-upload-cert.pem" >nul

echo [5/6] Auditing RuStore APK + AAB...
"D:\python\python.exe" "%ROOT_DIR%\tools\optimize_mobile_build.py" --post "%ROOT_DIR%\dist-rustore\NonsenseChat-rustore.apk"
if errorlevel 1 exit /b 1
"D:\python\python.exe" "%ROOT_DIR%\tools\prepare_rustore_assets.py" --verify "%ROOT_DIR%\dist-rustore\NonsenseChat-rustore.apk" "%ROOT_DIR%\dist-rustore\NonsenseChat-rustore.aab"
if errorlevel 1 exit /b 1

echo.
echo =====================================================================
echo   RUSTORE BUILD READY in %ROOT_DIR%\dist-rustore\
echo   - NonsenseChat-rustore.apk
echo   - NonsenseChat-rustore.aab
echo   - icon-512x512.png
echo   - rustore-upload-cert.pem
echo =====================================================================
