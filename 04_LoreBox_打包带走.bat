@echo off
chcp 936 >nul
cd /d "%~dp0"
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "HELPER=%ROOT%\tools\lorebox_helper.ps1"

python --version >nul 2>nul
if errorlevel 1 (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" banner -Title "知匣 LoreBox RAG  离线便携包打包工具" 2>nul
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind err -Text "未检测到可用的 Python 3 环境。"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "说明：打包工具仅使用 Python 标准库，不需要额外 pip 安装包。"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "1. 打开 https://www.python.org/downloads/ 下载安装 Python 3"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "2. 安装时务必勾选 Add python.exe to PATH，完成后重新双击本脚本"
    ) else (
        echo [错误] 未检测到可用的 Python 3 环境。请安装 Python 3 并勾选 Add python.exe to PATH。
    )
    echo.
    pause
    exit /b 1
)

python tools\lorebox_export.py
if errorlevel 2 (
    echo.
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "已取消打包，未生成新文件。"
    ) else (
        echo [提示] 已取消打包，未生成新文件。
    )
    timeout /t 2 >nul
    exit /b 0
)
if errorlevel 1 (
    echo.
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind err -Text "打包过程中出现异常，请检查上方提示信息。"
    ) else (
        echo [错误] 打包过程中出现异常，请检查上方提示信息。
    )
    pause
    exit /b 1
)

echo.
if exist "dist" explorer "dist"
pause
