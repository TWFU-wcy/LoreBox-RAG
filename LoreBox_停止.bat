@echo off
chcp 936 >nul
setlocal enabledelayedexpansion

set "PID_FILE=%TEMP%\lorebox_server.pid"

if exist "%PID_FILE%" (
    set "SRV_PID="
    set /p SRV_PID=<"%PID_FILE%"
    if defined SRV_PID (
        taskkill /F /PID !SRV_PID! >nul 2>nul
        if !errorlevel!==0 (
            del "%PID_FILE%" >nul 2>nul
            echo [已停止] 知匣 LoreBox 本地模型服务 [PID: !SRV_PID!] 已安全关闭。
            timeout /t 2 >nul
            exit /b 0
        )
    )
    del "%PID_FILE%" >nul 2>nul
)

taskkill /F /IM llama-server.exe >nul 2>nul
if %errorlevel%==0 (
    echo [已停止] 本地模型服务已关闭。
) else (
    echo [提示] 当前没有运行中的 LoreBox 服务进程。
)
timeout /t 2 >nul
