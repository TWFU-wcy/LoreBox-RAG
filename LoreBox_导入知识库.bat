@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ========================================================
echo   知匣 LoreBox -- 知识库一键导入工具
echo ========================================================
echo.

rem 环境自检：先检测 Python 与核心依赖，避免直接抛出 traceback
python --version >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到可用的 Python 3 环境。
    echo.
    echo 说明：日常浏览和问答不需要 Python，仅在新建或导入自定义知识库时需要。
    echo 解决方法：
    echo   1. 下载并安装 Python 3：https://www.python.org/downloads/
    echo   2. 安装界面务必勾选 "Add python.exe to PATH"
    echo   3. 安装完成后重新打开终端，在本目录执行：pip install -r requirements.txt
    echo.
    pause
    exit /b 1
)

set "MISS_PKGS="
for /f "usebackq delims=" %%M in (`python -c "import importlib.util, sys; req=[('numpy','numpy'),('onnxruntime','onnxruntime'),('bs4','beautifulsoup4')]; miss=[p for m,p in req if importlib.util.find_spec(m) is None]; print(' '.join(miss)); sys.exit(1 if miss else 0)" 2^>nul`) do set "MISS_PKGS=%%M"
if defined MISS_PKGS (
    echo [错误] 缺少导入知识库必需的 Python 依赖包：!MISS_PKGS!
    echo.
    echo 解决方法：在本目录执行以下命令安装依赖：
    echo   pip install -r requirements.txt
    echo 若下载较慢，可改用国内镜像：
    echo   pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    echo.
    pause
    exit /b 1
)
python -c "import importlib.util, sys; req=[('numpy','numpy'),('onnxruntime','onnxruntime'),('bs4','beautifulsoup4')]; miss=[p for m,p in req if importlib.util.find_spec(m) is None]; sys.exit(1 if miss else 0)" >nul 2>nul
if errorlevel 1 (
    echo [错误] 检测核心 Python 依赖失败，请在本目录执行：pip install -r requirements.txt
    pause
    exit /b 1
)

set "MISS_OPT="
for /f "usebackq delims=" %%O in (`python -c "import importlib.util; req=[('docx','python-docx'),('pypdf','pypdf')]; miss=[p for m,p in req if importlib.util.find_spec(m) is None]; print(' '.join(miss))" 2^>nul`) do set "MISS_OPT=%%O"
if defined MISS_OPT (
    echo [提示] 尚未安装可选依赖：!MISS_OPT!
    echo        仅在导入 .docx 或 .pdf 文件时需要；如需支持，请运行：pip install -r requirements.txt
    echo.
)

set "TARGET=%~1"
if defined TARGET goto :check_target

echo 正在打开文件夹选择窗口 [也可直接把文件或文件夹拖到本脚本图标上]...
for /f "usebackq delims=" %%I in (`powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '选择要导入为知匣知识库的文档文件夹 (.md/.txt/.docx/.pdf/.html)'; if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath }"`) do set "TARGET=%%I"

if not defined TARGET (
    echo [已取消] 未选择任何文件或文件夹。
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
echo 已选中：%TARGET%
echo.
set "PACK_NAME="
set /p "PACK_NAME=请输入知识库名称 [直接回车默认用 %DEFAULT_NAME%]: "
if not defined PACK_NAME set "PACK_NAME=%DEFAULT_NAME%"

echo.
echo 正在切片并用离线 BGE 模型编码 [已存在相同内容会自动增量跳过]...
python tools\lorebox_pack.py "%TARGET%" --name "%PACK_NAME%"
if errorlevel 1 (
    echo.
    echo [失败] 导入过程中出现错误，请检查上方提示。
    pause
    exit /b 1
)

echo.
robocopy "knowledges" "web\knowledges" /MIR /NFL /NDL /NJH /NJS /NP >nul 2>nul
echo [完成] 知识库「%PACK_NAME%」已就绪！
echo        回到浏览器点击顶部知识库旁的刷新按钮即可立即切换使用。
echo.
pause
