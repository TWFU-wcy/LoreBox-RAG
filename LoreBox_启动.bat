@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem 0. 自动扫描根目录 knowledges\ 并毫秒级同步到 web\knowledges (兼容 llama-server 静态托管安全策略)
if not exist "knowledges" mkdir "knowledges" >nul 2>nul
powershell -NoProfile -Command "$kbDir = Join-Path (Get-Location).Path 'knowledges'; $idxTrack = Join-Path (Get-Location).Path 'web\knowledges_index.json'; $idxLocal = Join-Path (Get-Location).Path 'web\knowledges_index.local.json'; $readPath = if (Test-Path -LiteralPath $idxLocal) { $idxLocal } else { $idxTrack }; $oldDef = ''; $oldOrd = @(); if (Test-Path -LiteralPath $readPath) { try { $oldObj = [System.IO.File]::ReadAllText($readPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json; if ($oldObj.defaultPack) { $oldDef = [string]$oldObj.defaultPack }; if ($oldObj.packs) { foreach ($op in $oldObj.packs) { if ($op.id) { $oldOrd += [string]$op.id } } } } catch {} }; $found = @{}; foreach ($d in (Get-ChildItem -LiteralPath $kbDir -Directory -ErrorAction SilentlyContinue | Sort-Object Name)) { $mfPath = Join-Path $d.FullName 'manifest.json'; if (Test-Path -LiteralPath $mfPath) { try { $mf = [System.IO.File]::ReadAllText($mfPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json; $packId = if ($mf.id) { [string]$mf.id } else { $d.Name }; $nm = if ($mf.name) { [string]$mf.name } else { $packId }; $sub = if ($mf.subtitle) { [string]$mf.subtitle } else { '' }; $ic = if ($mf.icon) { [string]$mf.icon } else { [char]::ConvertFromUtf32(0x1F4DA) }; $md = if ($mf.mode) { [string]$mf.mode } else { 'qa' }; $mods = 0; $its = 0; if ($mf.stats) { if ($mf.stats.modules) { $mods = [int]$mf.stats.modules }; if ($mf.stats.items) { $its = [int]$mf.stats.items } }; $found[$packId] = [ordered]@{ id=$packId; name=$nm; subtitle=$sub; icon=$ic; mode=$md; modules=$mods; items=$its; path=$d.Name } } catch {} } }; $ordered = @(); foreach ($k in $oldOrd) { if ($found.ContainsKey($k)) { $ordered += $found[$k]; $found.Remove($k) } }; foreach ($k in ($found.Keys | Sort-Object)) { $ordered += $found[$k] }; $def = if ($oldDef -and (@($ordered | Where-Object { $_.id -eq $oldDef }).Count -gt 0)) { $oldDef } elseif ($ordered.Count -gt 0) { [string]$ordered[0].id } else { '' }; $reg = [ordered]@{ schemaVersion=2; defaultPack=$def; packs=$ordered }; $json = $reg | ConvertTo-Json -Depth 5; [System.IO.File]::WriteAllText($idxLocal, $json, (New-Object System.Text.UTF8Encoding($false)))" >nul 2>nul
if not exist "web\knowledges_index.local.json" python tools\lorebox_pack.py --sync-only >nul 2>nul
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

rem 3. 全品牌 Vulkan GPU 智能选卡（优先独显，同级选显存最大；解析不到显存时回退首张匹配卡）
set "NGL=0"
set "DEV_NAME="
set "DEV_ARG="
set "DEV_LABEL="
set "DEV_TIER="
set "VRAM="
set "VK_VRAM="
set "VK_VRAM_FREE="
set "VRAM_FREE="
set "MODEL_MB="
set "MODEL_LAYERS="
set "EST_MODE="
set "EST_REASON="
set "GPU_DESC=纯 CPU 兜底模式"
set "LB_DEVS_FILE=%TEMP%\lorebox_devs.txt"
set "LB_OUT_FILE=%TEMP%\lorebox_gpu_cfg.txt"
if exist "%LB_OUT_FILE%" del "%LB_OUT_FILE%" >nul 2>nul

"%BIN%" --list-devices > "%LB_DEVS_FILE%" 2>nul
if not exist "%LB_DEVS_FILE%" goto :gotdev
chcp 936 >nul
powershell -NoProfile -Command "$lines = Get-Content -LiteralPath $env:LB_DEVS_FILE -ErrorAction SilentlyContinue; $cands = @(); $idx = 0; foreach ($ln in $lines) { if ($ln -match '^\s*([A-Za-z0-9_-]+)\s*:\s*(.+)$') { $id = $matches[1].Trim(); $desc = $matches[2].Trim(); if (($desc -match 'NVIDIA|AMD|Radeon|Intel|Vulkan') -and ($desc -notmatch '\bCPU\b')) { $tot = 0; $fr = 0; if ($desc -match '(\d+)\s*(MiB|MB|GiB|GB)\s*free') { $fr = [int]$matches[1]; if ($matches[2] -match '^G') { $fr = $fr * 1024 } }; if ($desc -match '\(\s*(\d+)\s*(MiB|MB|GiB|GB)') { $tot = [int]$matches[1]; if ($matches[2] -match '^G') { $tot = $tot * 1024 } } elseif ($desc -match '(\d+)\s*(MiB|MB|GiB|GB)') { $tot = [int]$matches[1]; if ($matches[2] -match '^G') { $tot = $tot * 1024 } }; $tier = 1; if (($desc -match 'NVIDIA|GeForce|RTX|GTX|Quadro|Tesla') -or ($desc -match 'Radeon\s+(RX|PRO|VII|R[579]\b)|FirePro|Instinct') -or ($desc -match 'Arc\s+[AB]\d+|Arc\s+Pro')) { $tier = 2 }; $label = ($desc -replace '\s*\([^)]*\)\s*$', '').Trim(); $cands += [PSCustomObject]@{ Id=$id; Label=$label; Tier=$tier; Tot=$tot; Free=$fr; Idx=$idx }; $idx++ } } }; if ($cands.Count -gt 0) { $hasVram = @($cands | Where-Object { $_.Tot -gt 0 }).Count -gt 0; if ($hasVram) { $best = $cands | Sort-Object @{Expression='Tier';Descending=$true}, @{Expression='Tot';Descending=$true}, @{Expression='Idx';Descending=$false} | Select-Object -First 1 } else { $best = $cands[0] }; $out = @(); $out += ('DEV_NAME=' + $best.Id); $out += ('DEV_LABEL=' + $best.Label); $out += ('DEV_TIER=' + $best.Tier); if ($best.Tot -gt 0) { $out += ('VK_VRAM=' + $best.Tot) }; if ($best.Free -gt 0) { $out += ('VK_VRAM_FREE=' + $best.Free) }; [System.IO.File]::WriteAllLines($env:LB_OUT_FILE, $out, [System.Text.Encoding]::GetEncoding(936)) }" >nul 2>nul
if exist "%LB_OUT_FILE%" (
    for /f "usebackq tokens=1* delims==" %%a in ("%LB_OUT_FILE%") do set "%%a=%%b"
    del "%LB_OUT_FILE%" >nul 2>nul
)
if defined DEV_NAME (
    set "DEV_ARG=--device !DEV_NAME!"
    goto :gotdev
)

rem PowerShell 不可用或解析失败时，回退原有首张匹配设备逻辑
for /f "tokens=1* delims=:" %%a in ('findstr /I "NVIDIA AMD Radeon Intel Vulkan" "%LB_DEVS_FILE%" ^| findstr /I /V "CPU"') do (
    set "DEV_NAME=%%a"
    set "DEV_NAME=!DEV_NAME: =!"
    set "DEV_ARG=--device !DEV_NAME!"
    set "DEV_LABEL=%%b"
    for /f "tokens=2 delims=(" %%m in ("%%b") do (
        for /f "tokens=1 delims= " %%v in ("%%m") do set "VK_VRAM=%%v"
    )
    goto :gotdev
)

:gotdev
if exist "%LB_DEVS_FILE%" del "%LB_DEVS_FILE%" >nul 2>nul

rem 仅在选中 NVIDIA 显卡且 Vulkan 未返回总显存或空闲显存时查询 nvidia-smi
set "NEED_NVSMI=0"
if defined DEV_LABEL (
    echo(!DEV_LABEL!| findstr /I "NVIDIA" >nul 2>nul
    if not errorlevel 1 (
        if not defined VK_VRAM set "NEED_NVSMI=1"
        if not defined VK_VRAM_FREE set "NEED_NVSMI=1"
    )
)
if "%NEED_NVSMI%"=="1" (
    set "NVSMI="
    where nvidia-smi >nul 2>nul && set "NVSMI=nvidia-smi"
    if not defined NVSMI if exist "%ProgramFiles%\NVIDIA Corporation\NVSMI\nvidia-smi.exe" set "NVSMI=%ProgramFiles%\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
    if defined NVSMI (
        if not defined VK_VRAM (
            "!NVSMI!" --query-gpu=memory.total --format=csv,noheader,nounits > "%TEMP%\lorebox_vram.txt" 2>nul
            if exist "%TEMP%\lorebox_vram.txt" (
                set /p VRAM=<"%TEMP%\lorebox_vram.txt"
                del "%TEMP%\lorebox_vram.txt" >nul 2>nul
            )
        )
        if not defined VK_VRAM_FREE (
            "!NVSMI!" --query-gpu=memory.free --format=csv,noheader,nounits > "%TEMP%\lorebox_vram_free.txt" 2>nul
            if exist "%TEMP%\lorebox_vram_free.txt" (
                set /p VRAM_FREE=<"%TEMP%\lorebox_vram_free.txt"
                del "%TEMP%\lorebox_vram_free.txt" >nul 2>nul
            )
        )
    )
)
if not defined VRAM if defined VK_VRAM set "VRAM=!VK_VRAM!"
if not defined VRAM_FREE if defined VK_VRAM_FREE set "VRAM_FREE=!VK_VRAM_FREE!"

rem 4. 按模型文件总大小、GGUF 层数与空闲显存保守估算 -ngl 和 -c；估算失败时回退原有显存分级
set "LB_MODEL_PATH=%MODEL%"
set "LB_VRAM_TOTAL=%VRAM%"
set "LB_VRAM_FREE=%VRAM_FREE%"
set "LB_EST_FILE=%TEMP%\lorebox_est_cfg.txt"
if exist "%LB_EST_FILE%" del "%LB_EST_FILE%" >nul 2>nul
powershell -NoProfile -Command "$mp = $env:LB_MODEL_PATH; $tot = 0; $fr = 0; [int]::TryParse(($env:LB_VRAM_TOTAL -replace '\s',''), [ref]$tot) | Out-Null; [int]::TryParse(($env:LB_VRAM_FREE -replace '\s',''), [ref]$fr) | Out-Null; $modelMb = 0; $layers = 0; if ($mp -and (Test-Path -LiteralPath $mp)) { $fi = Get-Item -LiteralPath $mp; $totalBytes = [int64]0; if ($fi.Name -match '^(.*)-\d{5}-of-(\d{5})\.gguf$') { $pref = $matches[1]; $pat = $pref + '-*-of-' + $matches[2] + '.gguf'; foreach ($s in (Get-ChildItem -LiteralPath $fi.DirectoryName -Filter $pat -ErrorAction SilentlyContinue)) { $totalBytes += [int64]$s.Length } } else { $totalBytes = [int64]$fi.Length }; $modelMb = [int][math]::Ceiling($totalBytes / 1048576.0); try { $fs = [System.IO.File]::OpenRead($mp); $buf = New-Object byte[] 8192; $n = $fs.Read($buf, 0, 8192); $fs.Close(); $asc = [System.Text.Encoding]::ASCII.GetString($buf, 0, $n); $ix = $asc.IndexOf('.block_count'); if ($ix -ge 0) { $off = $ix + 12; if ($off + 8 -le $n) { $vt = [BitConverter]::ToUInt32($buf, $off); $val = 0; if ($vt -eq 4) { $val = [int][BitConverter]::ToUInt32($buf, $off + 4) } elseif ($vt -eq 10 -and ($off + 12 -le $n)) { $val = [int][BitConverter]::ToUInt64($buf, $off + 4) }; if ($val -ge 8 -and $val -le 160) { $layers = $val } } } } catch {} }; if ($modelMb -gt 0 -and $layers -eq 0) { if ($modelMb -le 2200) { $layers = 24 } else { $layers = 28 } }; $effFree = $fr; if ($effFree -le 0 -and $tot -gt 0) { $effFree = [int][math]::Floor($tot * 0.85) }; $out = @(); $out += ('MODEL_MB=' + $modelMb); $out += ('MODEL_LAYERS=' + $layers); if ($modelMb -gt 0 -and $tot -gt 0 -and $effFree -gt 0) { if ($effFree -ge ($modelMb + 1400)) { $ngl = 99; $ctx = 8192; $rsn = 'auto_full_8k' } elseif ($effFree -ge ($modelMb + 950)) { $ngl = 99; $ctx = 4096; $rsn = 'auto_full_4k' } else { $ctx = 4096; $avail = $effFree - 950; if ($avail -lt 600) { $ngl = 0; $rsn = 'auto_cpu' } else { $est = [int][math]::Floor(($avail / [double]$modelMb) * $layers * 0.85); $ngl = [math]::Max(0, [math]::Min($layers - 1, $est)); $rsn = 'auto_partial' } }; $out += 'EST_MODE=auto'; $out += ('EST_REASON=' + $rsn); $out += ('NGL=' + $ngl); $out += ('CTX=' + $ctx); $out += ('EFF_FREE=' + $effFree) } else { $out += 'EST_MODE=fallback' }; [System.IO.File]::WriteAllLines($env:LB_EST_FILE, $out, [System.Text.Encoding]::GetEncoding(936))" >nul 2>nul
if exist "%LB_EST_FILE%" (
    for /f "usebackq tokens=1* delims==" %%a in ("%LB_EST_FILE%") do set "%%a=%%b"
    del "%LB_EST_FILE%" >nul 2>nul
)

if "!EST_MODE!"=="auto" (
    if "!EST_REASON!"=="auto_full_8k" set "GPU_DESC=GPU 全层加速 [按模型与空闲显存估算]"
    if "!EST_REASON!"=="auto_full_4k" set "GPU_DESC=GPU 全层加速 [空闲显存偏紧，自动降上下文至 4096]"
    if "!EST_REASON!"=="auto_partial" set "GPU_DESC=GPU+CPU 混合加速 [按模型与空闲显存估算卸载 !NGL!/!MODEL_LAYERS! 层]"
    if "!EST_REASON!"=="auto_cpu" set "GPU_DESC=纯 CPU 兜底模式 [空闲显存不足]"
) else (
    rem 估算失败时回退原有显存分级
    if defined VRAM (
        set "VRAM=!VRAM: =!"
        set /a VRAM_NUM=!VRAM! 2>nul
        if !VRAM_NUM! GEQ 6500 (
            set "NGL=99"
            set "GPU_DESC=GPU 全层加速 [旧版显存分级]"
        ) else if !VRAM_NUM! GEQ 3500 (
            set "NGL=18"
            set "GPU_DESC=GPU+CPU 混合加速 [旧版显存分级]"
        )
    )
    if defined VRAM_FREE (
        set "VRAM_FREE=!VRAM_FREE: =!"
        set /a VRAM_FREE_NUM=!VRAM_FREE! 2>nul
        if !NGL!==99 if !VRAM_FREE_NUM! LSS 6500 set "CTX=4096"
    )
    if !NGL!==0 set "CTX=4096"
)

set "TIER_TAG="
if "!DEV_TIER!"=="2" set "TIER_TAG=[独显] "
if "!DEV_TIER!"=="1" set "TIER_TAG=[核显/其他] "
set "VRAM_INFO="
if defined VRAM set "VRAM_INFO=总显存 !VRAM! MB"
if defined VRAM_FREE (
    if defined VRAM_INFO (set "VRAM_INFO=!VRAM_INFO! / 空闲 !VRAM_FREE! MB") else (set "VRAM_INFO=空闲 !VRAM_FREE! MB")
) else if defined EFF_FREE (
    if defined VRAM_INFO set "VRAM_INFO=!VRAM_INFO! / 估算空闲 !EFF_FREE! MB"
)
echo [2/3] 正在启动知匣 LoreBox RAG 底座：
if defined MODEL_MB (
    echo       模型：%MODEL% [约 !MODEL_MB! MB / !MODEL_LAYERS! 层]
) else (
    echo       模型：%MODEL%
)
if defined DEV_NAME (
    if defined VRAM_INFO (echo       选卡：!DEV_NAME! - !TIER_TAG!!DEV_LABEL! [!VRAM_INFO!]) else (echo       选卡：!DEV_NAME! - !TIER_TAG!!DEV_LABEL!)
)
echo       加速：%GPU_DESC%
echo       参数：-ngl !NGL!  -c !CTX!  -np 1  -ctk q8_0  -ctv q8_0  -fa auto !DEV_ARG!
echo       地址：%URL%  [纯离线本机回环]

set "LB_BIN=%BIN%"
set "LB_MODEL=%MODEL%"
set "LB_WEB=%WEB%"
set "LB_PORT=%PORT%"
set "LB_CTX=%CTX%"
set "LB_NGL=%NGL%"
set "LB_DEV=%DEV_NAME%"
set "LB_PID_FILE=%PID_FILE%"
powershell -NoProfile -Command "$q = [char]34; $a = '-m ' + $q + $env:LB_MODEL + $q + ' --path ' + $q + $env:LB_WEB + $q + ' --host 127.0.0.1 --port ' + $env:LB_PORT + ' -c ' + $env:LB_CTX + ' -np 1 -ctk q8_0 -ctv q8_0 -ngl ' + $env:LB_NGL + ' -fa auto'; if ($env:LB_DEV) { $a = $a + ' --device ' + $env:LB_DEV }; $p = Start-Process -FilePath $env:LB_BIN -ArgumentList $a -WindowStyle Minimized -PassThru; Set-Content -Path $env:LB_PID_FILE -Value $p.Id" 2>nul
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
set "LB_BIN=%BIN%"
set "LB_MODEL=%MODEL%"
set "LB_WEB=%WEB%"
set "LB_PORT=%PORT%"
set "LB_PID_FILE=%PID_FILE%"
powershell -NoProfile -Command "$q = [char]34; $a = '-m ' + $q + $env:LB_MODEL + $q + ' --path ' + $q + $env:LB_WEB + $q + ' --host 127.0.0.1 --port ' + $env:LB_PORT + ' -c 4096 -np 1 -ngl 0'; $p = Start-Process -FilePath $env:LB_BIN -ArgumentList $a -WindowStyle Minimized -PassThru; Set-Content -Path $env:LB_PID_FILE -Value $p.Id" 2>nul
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
