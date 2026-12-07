@echo off
chcp 65001 >nul
echo ========================================================
echo   Сборка Release APK для Беспонтового Чата (arm64-v8a)
echo ========================================================
echo.

set "JAVA_HOME=D:\jdk17"
set "ANDROID_HOME=D:\androidsdk"
set "PATH=D:\NodeJs;%JAVA_HOME%\bin;%PATH%"

if exist "D:\python\python.exe" (
    "D:\python\python.exe" "%~dp0..\tools\optimize_mobile_build.py" --pre
) else (
    python "%~dp0..\tools\optimize_mobile_build.py" --pre
)
if %ERRORLEVEL% NEQ 0 goto :build_error

cd /d "%~dp0android"

echo [1/2] Запуск Release-сборки через Gradle (R8 + C++17 NDK)...
call gradlew.bat assembleRelease

if %ERRORLEVEL% NEQ 0 goto :build_error

echo.
echo ========================================================
echo   СБОРКА УСПЕШНО ЗАВЕРШЕНА!
echo   Копирование APK и аудит...
echo ========================================================

if exist "%~dp0android\app\build\outputs\apk\release\app-release.apk" (
    copy /Y "%~dp0android\app\build\outputs\apk\release\app-release.apk" "%~dp0nonsense-chat.apk" >nul
    copy /Y "%~dp0android\app\build\outputs\apk\release\app-release.apk" "%~dp0..\NonsenseChat.apk" >nul
    if exist "D:\python\python.exe" (
        "D:\python\python.exe" "%~dp0..\tools\optimize_mobile_build.py" --post "%~dp0..\NonsenseChat.apk"
    ) else (
        python "%~dp0..\tools\optimize_mobile_build.py" --post "%~dp0..\NonsenseChat.apk"
    )
    echo.
    echo   Готово! APK сохранен:
    echo   - %~dp0nonsense-chat.apk
    echo   - %~dp0..\NonsenseChat.apk
    echo.
    echo [2/2] Загрузка APK в VK Cloud Object Storage...
    node "%~dp0..\server\upload-apk-to-storage.js"
) else (
    echo [ВНИМАНИЕ] Файл app-release.apk не найден в папке сборки.
)

goto :end

:build_error
echo.
echo ========================================================
echo   [ОШИБКА] Сборка APK завершилась с ошибкой!
echo ========================================================
echo.

:end
pause
