@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "HELPER=%ROOT%\tools\lorebox_helper.ps1"
set "LB_RUN_TAG=%RANDOM%_%RANDOM%"

if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" banner -Title "知匣 LoreBox RAG  知识库一键导入工具" -Subtitle "支持 .md / .txt / .docx / .pdf / .html  ·  增量编码不重复耗时" 2>nul
) else (
    echo ============================================================
    echo   知匣 LoreBox RAG  知识库一键导入工具
    echo ============================================================
)

rem [1/3] 检查 Python 与依赖（缺依赖时支持一键通过国内清华镜像自动安装）
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[1/3] 检查运行环境与依赖..."
)
python --version >nul 2>nul
if errorlevel 1 (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind err -Text "未检测到可用的 Python 3 环境。"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "说明：日常问答不需要 Python，只有把自己的文档做成知识库时才需要。"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "1. 打开 https://www.python.org/downloads/ 下载安装 Python 3"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "2. 安装时务必勾选 Add python.exe to PATH"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "3. 安装完成后重新双击本脚本（依赖会自动提示安装）"
    ) else (
        echo [错误] 未检测到可用的 Python 3 环境。请访问 https://www.python.org/downloads/ 安装并勾选 Add python.exe to PATH。
    )
    echo.
    pause
    exit /b 1
)

set "MISS_PKGS="
for /f "usebackq delims=" %%M in (`python -c "import importlib.util, sys; req=[('numpy','numpy'),('onnxruntime','onnxruntime'),('bs4','beautifulsoup4')]; miss=[p for m,p in req if importlib.util.find_spec(m) is None]; print(' '.join(miss)); sys.exit(1 if miss else 0)" 2^>nul`) do set "MISS_PKGS=%%M"
if defined MISS_PKGS (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "缺少核心依赖包：!MISS_PKGS!"
    ) else (
        echo [提示] 缺少核心依赖包：!MISS_PKGS!
    )
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" confirm -Title "是否立即通过国内清华镜像自动安装全部依赖？" -YesLabel "立即自动安装" -NoLabel "取消并稍后手动安装"
        if errorlevel 1 (
            echo.
            echo 你可以稍后手动执行：pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
            pause
            exit /b 1
        )
    ) else (
        set "DO_INSTALL="
        set /p "DO_INSTALL=是否立即通过国内清华镜像自动安装全部依赖？[Y/n] (直接回车=是): "
        if /i "!DO_INSTALL!"=="n" (
            echo.
            echo 你可以稍后手动执行：pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
            pause
            exit /b 1
        )
    )
    echo.
    python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    if errorlevel 1 (
        echo.
        if exist "%HELPER%" (
            powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind err -Text "自动安装失败，请检查网络或手动执行：pip install -r requirements.txt"
        ) else (
            echo [错误] 自动安装失败，请检查网络或手动执行：pip install -r requirements.txt
        )
        pause
        exit /b 1
    )
    echo.
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind ok -Text "依赖安装完成，继续导入知识库..."
    )
)

set "MISS_OPT="
for /f "usebackq delims=" %%O in (`python -c "import importlib.util; req=[('docx','python-docx'),('pypdf','pypdf')]; miss=[p for m,p in req if importlib.util.find_spec(m) is None]; print(' '.join(miss))" 2^>nul`) do set "MISS_OPT=%%O"
if defined MISS_OPT (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "可选依赖未安装：!MISS_OPT!（仅导入 .docx/.pdf 时需要）"
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "如需支持，执行：pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple"
    )
)

rem [2/3] 选择目标文件或文件夹
set "TARGET=%~1"
if defined TARGET goto :check_target
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[2/3] 请选择文档文件夹或单个文档（也可直接拖放到本脚本图标上）..."
    set "LB_SRC_OUT=%TEMP%\lorebox_import_src_!LB_RUN_TAG!.txt"
    if exist "!LB_SRC_OUT!" del "!LB_SRC_OUT!" >nul 2>nul
    powershell -NoProfile -STA -ExecutionPolicy Bypass -File "%HELPER%" pick-source -OutFile "!LB_SRC_OUT!"
    if errorlevel 2 (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "已取消，未选择任何文档。"
        timeout /t 2 >nul
        exit /b 0
    )
    if exist "!LB_SRC_OUT!" (
        chcp 65001 >nul
        for /f "usebackq tokens=1* delims==" %%a in ("!LB_SRC_OUT!") do set "%%a=%%b"
        chcp 936 >nul
        del "!LB_SRC_OUT!" >nul 2>nul
    )
) else (
    for /f "usebackq delims=" %%I in (`powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '选择要导入为知匣知识库的文档文件夹 (.md/.txt/.docx/.pdf/.html)'; if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath }"`) do set "TARGET=%%I"
)
if not defined TARGET (
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind warn -Text "已取消，未选择任何文档。"
    ) else (
        echo [提示] 已取消，未选择任何文件夹。
    )
    timeout /t 2 >nul
    exit /b 0
)

:check_target
if not exist "%TARGET%" (
    echo [错误] 路径不存在：%TARGET%
    pause
    exit /b 1
)

for %%F in ("%TARGET%") do set "DEFAULT_NAME=%%~nF"
set "PACK_NAME="
if exist "%HELPER%" (
    set "LB_NAME_OUT=%TEMP%\lorebox_import_name_!LB_RUN_TAG!.txt"
    if exist "!LB_NAME_OUT!" del "!LB_NAME_OUT!" >nul 2>nul
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" prompt-name -DefaultName "%DEFAULT_NAME%" -SourcePath "%TARGET%" -OutFile "!LB_NAME_OUT!"
    if exist "!LB_NAME_OUT!" (
        chcp 65001 >nul
        for /f "usebackq tokens=1* delims==" %%a in ("!LB_NAME_OUT!") do set "%%a=%%b"
        chcp 936 >nul
        del "!LB_NAME_OUT!" >nul 2>nul
    )
) else (
    echo   已选中：%TARGET%
    echo.
    set /p "PACK_NAME=请输入知识库名称 [直接回车默认用 %DEFAULT_NAME%]: "
)
if not defined PACK_NAME set "PACK_NAME=%DEFAULT_NAME%"

rem [3/3] 切片并离线编码
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind step -Text "[3/3] 正在切片并用离线 BGE 模型编码（相同内容自动跳过）..."
) else (
    echo [3/3] 正在切片并用离线 BGE 模型编码...
)
python tools\lorebox_pack.py "%TARGET%" --name "%PACK_NAME%"
if errorlevel 1 (
    echo.
    if exist "%HELPER%" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind err -Text "导入过程中出现错误，请按上方提示排查后重试。"
    ) else (
        echo [错误] 导入过程中出现错误，请检查上方提示。
    )
    pause
    exit /b 1
)

robocopy "knowledges" "web\knowledges" /MIR /NFL /NDL /NJH /NJS /NP >nul 2>nul
echo.
if exist "%HELPER%" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind ok -Text "知识库「%PACK_NAME%」已就绪！"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%HELPER%" msg -Kind hint -Text "下一步：回到浏览器，点击顶部知识库下拉框旁的「刷新」按钮即可立即切换使用。"
) else (
    echo [完成] 知识库「%PACK_NAME%」已就绪！回到浏览器点击顶部刷新按钮即可使用。
)
echo.
pause
