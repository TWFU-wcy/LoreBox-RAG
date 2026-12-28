@echo off
chcp 936 >nul
cd /d "%~dp0"

rem 环境自检：打包脚本仅依赖 Python 3 标准库，无需 pip 安装额外包
python --version >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到可用的 Python 3 环境。
    echo.
    echo 说明：打包带走工具需要 Python 3（仅用标准库，无需安装额外依赖包）。
    echo 解决方法：
    echo   1. 下载并安装 Python 3：https://www.python.org/downloads/
    echo   2. 安装界面务必勾选 "Add python.exe to PATH"
    echo   3. 安装完成后重新双击本脚本即可。
    echo.
    pause
    exit /b 1
)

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
