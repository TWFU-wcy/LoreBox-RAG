@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem 0. 自动扫描根目录 knowledges\ 并毫秒级同步到 web\knowledges (兼容 llama-server 静态托管安全策略)
if not exist "knowledges" mkdir "knowledges" >nul 2>nul
python tools\lorebox_pack.py --sync-only >nul 2>nul
robocopy "knowledges" "web\knowledges" /MIR /NFL /NDL /NJH /NJS /NP >nul 2>nul

set "BIN=bin\llama-server.exe"
set "WEB=web"
set "CTX=8192"
set "PID_FILE=%TEMP%\lorebox_server.pid"

if not exist "%BIN%" (
    echo [错误] 未找到推理引擎 %~dp0%BIN%
    pause
    exit /b 1
)

rem 1. 自动发现 models\*.gguf（分卷模型仅纳入 00001 首卷，跳过 00002+ 分卷）
set "MODEL_COUNT=0"
for %%F in (models\*.gguf) do (
    set "SKIP_SHARD=0"
    echo(%%~nxF| findstr /R /I "\-[0-9][0-9][0-9][0-9][0-9]\-of\-[0-9][0-9][0-9][0-9][0-9]\.gguf$" >nul 2>nul
    if not errorlevel 1 (
        echo(%%~nxF| findstr /R /I "\-00001\-of\-[0-9][0-9][0-9][0-9][0-9]\.gguf$" >nul 2>nul
        if errorlevel 1 set "SKIP_SHARD=1"
    )
    if "!SKIP_SHARD!"=="0" (
        set /a MODEL_COUNT+=1
        set "MODEL_!MODEL_COUNT!=%%F"
    )
)
if %MODEL_COUNT%==0 (
    echo [错误] models\ 目录下未找到任何 .gguf 模型文件！
    pause
    exit /b 1
)
if %MODEL_COUNT%==1 (
    set "MODEL=!MODEL_1!"
    goto :model_ready
)

echo 检测到多个本地模型，请选择要启动的底座模型：
for /l %%i in (1,1,%MODEL_COUNT%) do (
    echo   [%%i] !MODEL_%%i!
)
set "PICK="
set /p "PICK=请输入序号 [默认 1]: "
if not defined PICK set "PICK=1"
call set "MODEL=%%MODEL_%PICK%%%"
if not defined MODEL set "MODEL=!MODEL_1!"

:model_ready
rem 2. 清理上一次 LoreBox 启动的进程
echo [1/3] 正在检查旧实例与可用端口...
if exist "%PID_FILE%" (
    set "OLD_PID="
    set /p OLD_PID=<"%PID_FILE%"
    if defined OLD_PID taskkill /F /PID !OLD_PID! >nul 2>nul
    del "%PID_FILE%" >nul 2>nul
)

rem 自动探测空闲端口 [8787~8795]
set "PORT="
for /l %%p in (8787,1,8795) do (
    netstat -ano | findstr /R /C:":%%p .*LISTENING" >nul 2>nul
    if errorlevel 1 (
        if not defined PORT set "PORT=%%p"
    )
)
if not defined PORT set "PORT=8787"
set "URL=http://127.0.0.1:%PORT%"

rem 3. 全品牌 Vulkan GPU 检测
set "NGL=0"
set "DEV_NAME="
set "DEV_ARG="
set "VRAM="
set "VK_VRAM="
set "GPU_DESC=纯 CPU 兜底模式"

"%BIN%" --list-devices > "%TEMP%\lorebox_devs.txt" 2>nul
if not exist "%TEMP%\lorebox_devs.txt" goto :gotdev
chcp 936 >nul
for /f "tokens=1* delims=:" %%a in ('findstr /I "NVIDIA AMD Radeon Intel Vulkan" "%TEMP%\lorebox_devs.txt" ^| findstr /I /V "CPU"') do (
    set "DEV_NAME=%%a"
    set "DEV_NAME=!DEV_NAME: =!"
    set "DEV_ARG=--device !DEV_NAME!"
    for /f "tokens=2 delims=(" %%m in ("%%b") do (
        for /f "tokens=1 delims= " %%v in ("%%m") do set "VK_VRAM=%%v"
    )
    goto :gotdev
)

:gotdev
if exist "%TEMP%\lorebox_devs.txt" del "%TEMP%\lorebox_devs.txt" >nul 2>nul

set "NVSMI="
where nvidia-smi >nul 2>nul && set "NVSMI=nvidia-smi"
if not defined NVSMI if exist "%ProgramFiles%\NVIDIA Corporation\NVSMI\nvidia-smi.exe" set "NVSMI=%ProgramFiles%\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
set "VRAM_FREE="
if defined NVSMI (
    "%NVSMI%" --query-gpu=memory.total --format=csv,noheader,nounits > "%TEMP%\lorebox_vram.txt" 2>nul
    if exist "%TEMP%\lorebox_vram.txt" (
        set /p VRAM=<"%TEMP%\lorebox_vram.txt"
        del "%TEMP%\lorebox_vram.txt" >nul 2>nul
    )
    "%NVSMI%" --query-gpu=memory.free --format=csv,noheader,nounits > "%TEMP%\lorebox_vram_free.txt" 2>nul
    if exist "%TEMP%\lorebox_vram_free.txt" (
        set /p VRAM_FREE=<"%TEMP%\lorebox_vram_free.txt"
        del "%TEMP%\lorebox_vram_free.txt" >nul 2>nul
    )
)
if not defined VRAM if defined VK_VRAM set "VRAM=!VK_VRAM!"

if defined VRAM (
    set "VRAM=!VRAM: =!"
    set /a VRAM_NUM=!VRAM! 2>nul
    if !VRAM_NUM! GEQ 6500 (
        set "NGL=99"
        set "GPU_DESC=GPU 全层加速 - 显存 !VRAM_NUM! MB"
    ) else if !VRAM_NUM! GEQ 3500 (
        set "NGL=18"
        set "GPU_DESC=GPU+CPU 混合加速 - 显存 !VRAM_NUM! MB"
    )
)
if defined VRAM_FREE (
    set "VRAM_FREE=!VRAM_FREE: =!"
    set /a VRAM_FREE_NUM=!VRAM_FREE! 2>nul
    if !NGL!==99 if !VRAM_FREE_NUM! LSS 6500 (
        set "CTX=4096"
        set "GPU_DESC=GPU 全层加速 - 显存 !VRAM_NUM! MB / 空闲 !VRAM_FREE_NUM! MB"
    ) else if !NGL!==99 (
        set "GPU_DESC=GPU 全层加速 - 显存 !VRAM_NUM! MB / 空闲 !VRAM_FREE_NUM! MB"
    )
)

echo [2/3] 正在启动知匣 LoreBox RAG 底座：
echo       模型：%MODEL%
echo       加速：%GPU_DESC% %DEV_ARG%  上下文：-c %CTX%
echo       地址：%URL%  [纯离线本机回环]

set "PS_DEV="
if defined DEV_NAME set "PS_DEV=,'--device','%DEV_NAME%'"
powershell -NoProfile -Command "$p = Start-Process -FilePath '%BIN%' -ArgumentList '-m','%MODEL%','--path','%WEB%','--host','127.0.0.1','--port','%PORT%','-c','%CTX%','-np','1','-ctk','q8_0','-ctv','q8_0','-ngl','%NGL%','-fa','auto'%PS_DEV% -WindowStyle Minimized -PassThru; Set-Content -Path '%PID_FILE%' -Value $p.Id" 2>nul
if not exist "%PID_FILE%" (
    start "LoreBox_LlamaServer" /MIN "%BIN%" -m "%MODEL%" --path "%WEB%" --host 127.0.0.1 --port %PORT% -c %CTX% -np 1 -ctk q8_0 -ctv q8_0 -ngl %NGL% %DEV_ARG% -fa auto
)

echo [3/3] 正在等待模型加载就绪 [约 3~15 秒]...
for /l %%i in (1,1,60) do (
    curl.exe -sf "%URL%/health" >nul 2>nul
    if !errorlevel!==0 (
        echo.
        echo [成功] LoreBox RAG 已就绪！正在打开浏览器：%URL%
        start "" "%URL%"
        echo 提示：使用完毕双击「LoreBox_停止.bat」即可安全退出。
        timeout /t 3 >nul
        exit /b 0
    )
    timeout /t 1 >nul
)

echo.
echo [警告] GPU 启动超时，自动切换纯 CPU 模式重试 [-c 4096]...
if exist "%PID_FILE%" (
    set "OLD_PID="
    set /p OLD_PID=<"%PID_FILE%"
    if defined OLD_PID taskkill /F /PID !OLD_PID! >nul 2>nul
    del "%PID_FILE%" >nul 2>nul
)
powershell -NoProfile -Command "$p = Start-Process -FilePath '%BIN%' -ArgumentList '-m','%MODEL%','--path','%WEB%','--host','127.0.0.1','--port','%PORT%','-c','4096','-np','1','-ngl','0' -WindowStyle Minimized -PassThru; Set-Content -Path '%PID_FILE%' -Value $p.Id" 2>nul
for /l %%i in (1,1,60) do (
    curl.exe -sf "%URL%/health" >nul 2>nul
    if !errorlevel!==0 (
        echo [成功] 已以纯 CPU 兜底模式启动：%URL%
        start "" "%URL%"
        timeout /t 3 >nul
        exit /b 0
    )
    timeout /t 1 >nul
)

echo [失败] 启动失败，请检查模型文件是否完整。
pause
exit /b 1
