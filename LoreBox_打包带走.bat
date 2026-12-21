@echo off
chcp 936 >nul
cd /d "%~dp0"

python tools\lorebox_export.py
if errorlevel 1 (
    echo.
    echo [错误] 打包过程中出现异常，请检查上方提示信息。
    pause
    exit /b 1
)

echo.
if exist "dist" explorer "dist"
pause
