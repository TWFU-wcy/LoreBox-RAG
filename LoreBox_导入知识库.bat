@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ========================================================
echo   知匣 LoreBox v0.3 -- 知识库卡带一键导入工具
echo ========================================================
echo.

set "TARGET=%~1"
if defined TARGET goto :check_target

echo 正在打开文件夹选择窗口 [也可直接把文件或文件夹拖到本脚本图标上]...
for /f "usebackq delims=" %%I in (`powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '选择要导入为知匣知识卡带的文档文件夹 (.md/.txt/.docx/.pdf/.html)'; if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath }"`) do set "TARGET=%%I"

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
echo [完成] 知识卡带「%PACK_NAME%」已就绪！
echo        回到浏览器点击顶部知识卡带旁的刷新按钮即可立即切换使用。
echo.
pause
