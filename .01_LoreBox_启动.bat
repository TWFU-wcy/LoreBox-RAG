@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "HELPER=%ROOT%\tools\lorebox_helper.ps1"
set "BIN=bin\llama-server.exe"
set "WEB=web"
set "CTX=4096"
set "NGL=0"
set "PID_FILE=%TEMP%\lorebox_server.pid"
set "LOG_FILE=%TEMP%\lorebox_server.log"
set "LOG_CPU_FILE=%TEMP%\lorebox_server_cpu.log"

if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" banner -Title "知匣 LoreBox RAG  本地离线知识库工作台" -Subtitle "纯离线本机运行  ·  数据不出电脑  ·  缺失组件自动引导" 2>nul
) else (
    echo ============================================================
    echo   知匣 LoreBox RAG  本地离线知识库工作台
    echo ============================================================
)

rem [1/4] 同步知识库并检查运行组件（缺失可自动通过国内镜像下载解压）
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[1/4] 同步本地知识库并检查运行组件..."
) else (
    echo [1/4] 同步本地知识库并检查运行组件...
)
if not exist "knowledges" mkdir "knowledges" >nul 2>nul
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" sync-kb -Root "%ROOT%"
)
if not exist "web\knowledges_index.local.json" python tools\lorebox_pack.py --sync-only >nul 2>nul
robocopy "knowledges" "web\knowledges" /MIR /NFL /NDL /NJH /NJS /NP >nul 2>nul

if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" ensure-runtime -Root "%ROOT%"
    if errorlevel 1 (
        echo.
        pause
        exit /b 1
    )
) else if not exist "%BIN%" (
    echo [错误] 未找到推理引擎 %BIN%
    echo 请前往 llama.cpp 官方 Release 下载 win-vulkan-x64 压缩包，将 llama-server.exe 与 *.dll 解压到 bin\：
    echo   https://github.com/ggml-org/llama.cpp/releases/tag/b13559
    pause
    exit /b 1
)

rem [2/4] 检查本地模型（无模型时扫描电脑配置并推荐国内魔搭直连下载）
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[2/4] 检查本地大模型..."
) else (
    echo [2/4] 检查本地大模型...
)
set "MODEL="
set "LB_RUN_TAG=%RANDOM%_%RANDOM%"
set "LB_MODEL_OUT=%TEMP%\lorebox_model_cfg_%LB_RUN_TAG%.txt"
if exist "%LB_MODEL_OUT%" del "%LB_MODEL_OUT%" >nul 2>nul
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" select-or-download-model -Root "%ROOT%" -Bin "%ROOT%\%BIN%" -OutFile "%LB_MODEL_OUT%"
    if errorlevel 1 (
        echo.
        pause
        exit /b 1
    )
    if exist "%TEMP%\lorebox_model_cfg.txt" del "%TEMP%\lorebox_model_cfg.txt" >nul 2>nul
    if exist "%LB_MODEL_OUT%" (
        chcp 65001 >nul
        for /f "usebackq tokens=1* delims==" %%a in ("%LB_MODEL_OUT%") do set "%%a=%%b"
        chcp 936 >nul
        del "%LB_MODEL_OUT%" >nul 2>nul
    )
) else (
    for %%F in (models\*.gguf) do (
        if not defined MODEL set "MODEL=%%F"
    )
)
if not defined MODEL (
    echo [错误] models\ 目录下未找到可用模型，请将 .gguf 模型放入 models\ 后重试。
    pause
    exit /b 1
)

rem [3/4] 清理旧实例、探测空闲端口、检测显卡并估算参数
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[3/4] 检测硬件并准备启动参数..."
) else (
    echo [3/4] 检测硬件并准备启动参数...
)
if exist "%PID_FILE%" (
    set "OLD_PID="
    set /p OLD_PID=<"%PID_FILE%"
    if defined OLD_PID taskkill /F /PID !OLD_PID! >nul 2>nul
    del "%PID_FILE%" >nul 2>nul
)

set "PORT="
for /l %%p in (8787,1,8795) do (
    netstat -ano | findstr /R /C:":%%p .*LISTENING" >nul 2>nul
    if errorlevel 1 (
        if not defined PORT set "PORT=%%p"
    )
)
if not defined PORT set "PORT=8787"
set "URL=http://127.0.0.1:%PORT%"

set "DEV_NAME="
set "DEV_ARG="
set "DEV_LABEL="
set "DEV_TIER="
set "VRAM="
set "VRAM_FREE="
set "EFF_FREE="
set "MODEL_MB="
set "MODEL_LAYERS="
set "EST_MODE="
set "EST_REASON="
set "GPU_DESC=纯 CPU 兜底模式"
set "LB_HW_OUT=%TEMP%\lorebox_hw_cfg_%LB_RUN_TAG%.txt"
if exist "%LB_HW_OUT%" del "%LB_HW_OUT%" >nul 2>nul
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" detect-hw -Root "%ROOT%" -Bin "%ROOT%\%BIN%" -ModelPath "%MODEL%" -OutFile "%LB_HW_OUT%"
    if exist "%TEMP%\lorebox_hw_cfg.txt" del "%TEMP%\lorebox_hw_cfg.txt" >nul 2>nul
    if exist "%LB_HW_OUT%" (
        chcp 65001 >nul
        for /f "usebackq tokens=1* delims==" %%a in ("%LB_HW_OUT%") do set "%%a=%%b"
        chcp 936 >nul
        del "%LB_HW_OUT%" >nul 2>nul
    )
)
if defined DEV_NAME set "DEV_ARG=--device !DEV_NAME!"
if "!EST_MODE!"=="auto" (
    if "!EST_REASON!"=="auto_full_8k" set "GPU_DESC=GPU 全层加速 [按模型与空闲显存估算]"
    if "!EST_REASON!"=="auto_full_4k" set "GPU_DESC=GPU 全层加速 [空闲显存偏紧，自动降上下文至 4096]"
    if "!EST_REASON!"=="auto_partial" set "GPU_DESC=GPU+CPU 混合加速 [估算卸载 !NGL!/!MODEL_LAYERS! 层]"
    if "!EST_REASON!"=="auto_cpu" set "GPU_DESC=纯 CPU 兜底模式 [空闲显存不足]"
    if "!EST_REASON!"=="auto_igpu_partial" set "GPU_DESC=核显+CPU 混合加速 [共享内存保守卸载 !NGL!/!MODEL_LAYERS! 层]"
    if "!EST_REASON!"=="auto_igpu_cpu" set "GPU_DESC=纯 CPU 兜底模式 [核显共享内存保守回退]"
) else (
    if "!NGL!"=="99" set "GPU_DESC=GPU 全层加速 [旧版显存分级]"
    if "!NGL!"=="18" set "GPU_DESC=GPU+CPU 混合加速 [旧版显存分级]"
)

if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" show-summary -Model "!MODEL!" -ModelMb "!MODEL_MB!" -ModelLayers "!MODEL_LAYERS!" -DevName "!DEV_NAME!" -DevLabel "!DEV_LABEL!" -DevTier "!DEV_TIER!" -Vram "!VRAM!" -VramFree "!VRAM_FREE!" -EffFree "!EFF_FREE!" -GpuDesc "!GPU_DESC!" -Ngl "!NGL!" -Ctx "!CTX!" -Url "!URL!" -DevArg "!DEV_ARG!"
) else (
    echo   模型：!MODEL!  加速：!GPU_DESC!  参数：-ngl !NGL! -c !CTX! !DEV_ARG!
    echo   地址：!URL!
)

rem [4/4] 启动本地模型服务（使用环境变量 + 双引号，兼容含空格路径）
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[4/4] 正在启动本地模型服务，请稍候 [约 3~15 秒]..."
) else (
    echo [4/4] 正在启动本地模型服务，请稍候 [约 3~15 秒]...
)
set "LB_BIN=%BIN%"
set "LB_MODEL=%MODEL%"
set "LB_WEB=%WEB%"
set "LB_PORT=%PORT%"
set "LB_CTX=%CTX%"
set "LB_NGL=%NGL%"
set "LB_DEV=%DEV_NAME%"
set "LB_PID_FILE=%PID_FILE%"
set "LB_LOG_FILE=%LOG_FILE%"
set "LB_RUN_MODE=CPU"
if defined DEV_NAME (
    if "!NGL!"=="99" (
        set "LB_RUN_MODE=GPU"
    ) else if not "!NGL!"=="0" (
        set "LB_RUN_MODE=GPU+CPU"
    )
)
if exist "%LOG_FILE%" del "%LOG_FILE%" >nul 2>nul
if exist "%LOG_CPU_FILE%" del "%LOG_CPU_FILE%" >nul 2>nul
powershell -NoProfile -Command "$q = [char]34; $a = '-m ' + $q + $env:LB_MODEL + $q + ' --path ' + $q + $env:LB_WEB + $q + ' --host 127.0.0.1 --port ' + $env:LB_PORT + ' -c ' + $env:LB_CTX + ' -np 1 -ctk q8_0 -ctv q8_0 -ngl ' + $env:LB_NGL + ' -fa auto --log-file ' + $q + $env:LB_LOG_FILE + $q; if ($env:LB_DEV) { $a = $a + ' --device ' + $env:LB_DEV }; $p = Start-Process -FilePath $env:LB_BIN -ArgumentList $a -WindowStyle Minimized -PassThru; Set-Content -Path $env:LB_PID_FILE -Value $p.Id" 2>nul
if not exist "%PID_FILE%" (
    start "LoreBox_LlamaServer" /MIN "%BIN%" -m "%MODEL%" --path "%WEB%" --host 127.0.0.1 --port %PORT% -c %CTX% -np 1 -ctk q8_0 -ctv q8_0 -ngl %NGL% %DEV_ARG% -fa auto --log-file "%LOG_FILE%"
)

for /l %%i in (1,1,60) do (
    curl.exe -sf "%URL%/health" >nul 2>nul
    if !errorlevel!==0 (
        echo.
        if exist "%HELPER%" (
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" show-ready -Root "%ROOT%" -Model "!MODEL!" -RunMode "!LB_RUN_MODE!" -Port "!PORT!" -Url "!URL!"
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind ok -Text "LoreBox RAG 已就绪，正在打开浏览器：!URL!"
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "关闭方式：双击「.02_LoreBox_停止.bat」，或直接关掉任务栏最小化的黑色模型窗口（仅关浏览器标签页不会停止模型）。"
        ) else (
            echo [完成] LoreBox RAG 已就绪，正在打开浏览器：!URL!
            echo        关闭方式：双击「.02_LoreBox_停止.bat」或关掉任务栏最小化的黑色模型窗口。
        )
        start "" "%URL%"
        if exist "%HELPER%" powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" check-update 2>nul
        timeout /t 3 >nul
        exit /b 0
    )
    timeout /t 1 >nul
)

echo.
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "GPU 模式启动超时，正在自动切换纯 CPU 模式重试 [-c 4096]..."
) else (
    echo [提示] GPU 模式启动超时，正在自动切换纯 CPU 模式重试 [-c 4096]...
)
if exist "%PID_FILE%" (
    set "OLD_PID="
    set /p OLD_PID=<"%PID_FILE%"
    if defined OLD_PID taskkill /F /PID !OLD_PID! >nul 2>nul
    del "%PID_FILE%" >nul 2>nul
)
set "LB_LOG_CPU_FILE=%LOG_CPU_FILE%"
powershell -NoProfile -Command "$q = [char]34; $a = '-m ' + $q + $env:LB_MODEL + $q + ' --path ' + $q + $env:LB_WEB + $q + ' --host 127.0.0.1 --port ' + $env:LB_PORT + ' -c 4096 -np 1 -ngl 0 --log-file ' + $q + $env:LB_LOG_CPU_FILE + $q; $p = Start-Process -FilePath $env:LB_BIN -ArgumentList $a -WindowStyle Minimized -PassThru; Set-Content -Path $env:LB_PID_FILE -Value $p.Id" 2>nul
for /l %%i in (1,1,60) do (
    curl.exe -sf "%URL%/health" >nul 2>nul
    if !errorlevel!==0 (
        echo.
        if exist "%HELPER%" (
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" show-ready -Root "%ROOT%" -Model "!MODEL!" -RunMode "CPU" -Port "!PORT!" -Url "!URL!"
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind ok -Text "已以纯 CPU 模式启动：!URL!（速度较慢，属正常现象）"
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "关闭方式：双击「.02_LoreBox_停止.bat」，或直接关掉任务栏最小化的黑色模型窗口。"
        ) else (
            echo [完成] 已以纯 CPU 模式启动：!URL!
        )
        start "" "%URL%"
        if exist "%HELPER%" powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" check-update 2>nul
        timeout /t 3 >nul
        exit /b 0
    )
    timeout /t 1 >nul
)

echo.
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind err -Text "启动失败，请按下面三项排查："
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "1. 确认 models\ 里的 .gguf 模型下载完整（分卷模型两个都要在）；"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "2. 关闭占内存的大程序后再试（7B 建议 16GB 内存，8GB 内存/核显可用 3B，老办公本可用 1.5B）；"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "3. 确认杀毒软件没有拦截 bin\llama-server.exe。"
    if exist "%LOG_FILE%" powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "排查日志 [GPU]：%LOG_FILE%"
    if exist "%LOG_CPU_FILE%" powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "排查日志 [CPU]：%LOG_CPU_FILE%"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "如需反馈问题，可将上述日志文件一并发给作者排查。"
) else (
    echo [错误] 启动失败，请检查模型文件是否完整、内存是否足够、杀毒软件是否拦截 bin\llama-server.exe。
    if exist "%LOG_FILE%" echo        排查日志 [GPU]：%LOG_FILE%
    if exist "%LOG_CPU_FILE%" echo        排查日志 [CPU]：%LOG_CPU_FILE%
)
pause
exit /b 1
