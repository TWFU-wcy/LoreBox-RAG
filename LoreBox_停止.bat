@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "HELPER=%ROOT%\tools\lorebox_helper.ps1"
set "PID_FILE=%TEMP%\lorebox_server.pid"

if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" banner -Title "知匣 LoreBox RAG  安全停止服务" 2>nul
)

if exist "%PID_FILE%" (
    set "SRV_PID="
    set /p SRV_PID=<"%PID_FILE%"
    if defined SRV_PID (
        taskkill /F /PID !SRV_PID! >nul 2>nul
        if !errorlevel!==0 (
            del "%PID_FILE%" >nul 2>nul
            if exist "%HELPER%" (
                powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind ok -Text "本地模型服务已安全关闭 [PID: !SRV_PID!]，显存与内存已释放。"
            ) else (
                echo [完成] 本地模型服务已安全关闭 [PID: !SRV_PID!]，显存与内存已释放。
            )
            timeout /t 2 >nul
            exit /b 0
        )
    )
    del "%PID_FILE%" >nul 2>nul
)

taskkill /F /IM llama-server.exe >nul 2>nul
if %errorlevel%==0 (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind ok -Text "本地模型服务已关闭。"
    ) else (
        echo [完成] 本地模型服务已关闭。
    )
) else (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "当前没有运行中的 LoreBox 服务进程。"
    ) else (
        echo [提示] 当前没有运行中的 LoreBox 服务进程。
    )
)
timeout /t 2 >nul
