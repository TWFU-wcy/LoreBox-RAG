param(
    [Parameter(Position = 0)]
    [string]$Action = "",
    [string]$Root = "",
    [string]$Bin = "",
    [string]$ModelPath = "",
    [string]$OutFile = "",
    [string]$Title = "",
    [string]$Subtitle = "",
    [string]$Kind = "info",
    [string]$Text = "",
    [string]$Model = "",
    [string]$ModelMb = "",
    [string]$ModelLayers = "",
    [string]$DevName = "",
    [string]$DevLabel = "",
    [string]$DevTier = "",
    [string]$Vram = "",
    [string]$VramFree = "",
    [string]$EffFree = "",
    [string]$GpuDesc = "",
    [string]$Ngl = "",
    [string]$Ctx = "",
    [string]$Url = "",
    [string]$DevArg = "",
    [string]$YesLabel = "是，立即继续",
    [string]$NoLabel = "否，跳过",
    [switch]$DefaultNo,
    [string]$DefaultName = "",
    [string]$SourcePath = "",
    [string]$CurrentVersion = "",
    [string]$MockTag = "",
    [string]$Port = "",
    [string]$RunMode = "",
    [string]$LogFile = "",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$LOREBOX_VERSION      = "0.4.3"
$LOREBOX_REPO         = "TWFU-wcy/LoreBox-RAG"
$LOREBOX_RELEASES_URL = "https://github.com/$LOREBOX_REPO/releases/latest"

# ============================================================
# 官方上游组件配置区（升级上游版本时请同步更新 docs/CHECKSUMS.md）
# ============================================================
$LLAMA_CPP_TAG          = "b13559"
$LLAMA_CPP_ZIP_NAME     = "llama-$LLAMA_CPP_TAG-bin-win-vulkan-x64.zip"
$LLAMA_CPP_OFFICIAL_URL = "https://github.com/ggml-org/llama.cpp/releases/download/$LLAMA_CPP_TAG/$LLAMA_CPP_ZIP_NAME"
$LLAMA_CPP_SHA256       = "4d21c498e36e6ae685ad5a42deffb3b1824957e4fce7b522069fa341ee137031"

$BGE_ONNX_OFFICIAL_URL  = "https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/main/onnx/model_quantized.onnx"
$BGE_ONNX_URLS          = @(
    "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master/onnx/model_quantized.onnx",
    "https://hf-mirror.com/Xenova/bge-small-zh-v1.5/resolve/main/onnx/model_quantized.onnx",
    $BGE_ONNX_OFFICIAL_URL
)
$BGE_ONNX_SHA256        = "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc"
$BGE_ONNX_BYTES         = [int64]24010842

$ORT_WASM_VERSION       = "1.18.0"
$ORT_WASM_OFFICIAL_URL  = "https://unpkg.com/onnxruntime-web@$ORT_WASM_VERSION/dist/ort-wasm-simd.wasm"
$ORT_WASM_URLS          = @(
    "https://registry.npmmirror.com/onnxruntime-web/$ORT_WASM_VERSION/files/dist/ort-wasm-simd.wasm",
    $ORT_WASM_OFFICIAL_URL,
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@$ORT_WASM_VERSION/dist/ort-wasm-simd.wasm"
)
$ORT_WASM_SHA256        = "f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4"
$ORT_WASM_BYTES         = [int64]10595041

$LLAMA_CORE_MANIFEST    = [ordered]@{
    "llama-server.exe"      = @{ Bytes = [int64]10240;    Sha256 = "c411a9dcb733c1445107df83e439315e6838181c46be0349aa94bc208fb3c9ef" }
    "llama-server-impl.dll" = @{ Bytes = [int64]10654208; Sha256 = "55ec123488d1fcaa5f40ef57ef7808530aee16d9bbbf8a53c14e1230b8d0dcaf" }
    "llama-common.dll"      = @{ Bytes = [int64]8945152;  Sha256 = "45843ec748331db051f25adbfe14e4d98cb1a08bce244b9f9c630dbedac42fe7" }
    "llama.dll"             = @{ Bytes = [int64]4700672;  Sha256 = "785f892304e4abe5d3afb09e92abe2a82df5c10e8b70c2607eceb20285a3ed7e" }
    "mtmd.dll"              = @{ Bytes = [int64]3515904;  Sha256 = "adc32ae765418e41e58e73e8e070afd22b713018cddb8e6a4e1270e390fd69b8" }
    "ggml.dll"              = @{ Bytes = [int64]78848;    Sha256 = "89c21eda5224ec31819cb83d5f48a5286d46270c0c1c27627274e3c7d487a3ec" }
    "ggml-base.dll"         = @{ Bytes = [int64]889856;   Sha256 = "dc4c05d2e2eb3525dfc12910642a4fb7b338bbaab05f418bb71bfd0dc39d8fef" }
    "ggml-vulkan.dll"       = @{ Bytes = [int64]8462336;  Sha256 = "27e41ee522890a3dc8e8799ded3c01068e3eef5d605a9ea02bd75f1acb78dcfa" }
    "ggml-cpu-x64.dll"      = @{ Bytes = [int64]1002496;  Sha256 = "6664e3fd55d496bb850b9b1e3de526eb4ccecaef492ac284ea57b4a8b583c629" }
    "libomp.dll"            = @{ Bytes = [int64]856064;   Sha256 = "1e4222f195d84e7355109d778e751dfe3c085e42c947f7fe3d7853181329dd40" }
}
$LLAMA_CORE_FILES       = @($LLAMA_CORE_MANIFEST.Keys)
$DISK_SAFETY_MARGIN     = [int64](256 * 1024 * 1024)

# 推荐模型官方 SHA-256 与精确字节数（来源：魔搭 ModelScope 官方仓库，经 hf-mirror 交叉验证）
$MODEL_SHA256_MAP = @{
    "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf" = "dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db"
    "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf" = "539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a"
    "qwen2.5-3b-instruct-q4_k_m.gguf"                = "626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d"
    "qwen2.5-1.5b-instruct-q4_k_m.gguf"              = "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e"
}
$MODEL_BYTES_MAP = @{
    "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf" = [int64]3993201344
    "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf" = [int64]689872288
    "qwen2.5-3b-instruct-q4_k_m.gguf"                = [int64]2104932768
    "qwen2.5-1.5b-instruct-q4_k_m.gguf"              = [int64]1117320736
}
$MODEL_META_MAP = @{
    "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf" = @{
        Repo = "Qwen2.5-7B-Instruct-GGUF"; Label = "7B 分卷 1/2"; Tier = "7b"
        Note = "主力档，建议 8GB 显存独显或 16GB 内存，正确率最高"
        NonCommercial = $false
    }
    "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf" = @{
        Repo = "Qwen2.5-7B-Instruct-GGUF"; Label = "7B 分卷 2/2"; Tier = "7b"
        Note = "主力档，建议 8GB 显存独显或 16GB 内存，正确率最高"
        NonCommercial = $false
    }
    "qwen2.5-3b-instruct-q4_k_m.gguf" = @{
        Repo = "Qwen2.5-3B-Instruct-GGUF"; Label = "3B 单文件"; Tier = "3b"
        Note = "均衡档，8GB 内存或核显优先推荐，正确率明显好于 1.5B（非商用研究许可）"
        NonCommercial = $true
    }
    "qwen2.5-1.5b-instruct-q4_k_m.gguf" = @{
        Repo = "Qwen2.5-1.5B-Instruct-GGUF"; Label = "1.5B 单文件"; Tier = "1.5b"
        Note = "保底档，4GB 内存、纯 CPU 即可运行，老办公本可用"
        NonCommercial = $false
    }
}
$MODEL_3B_LICENSE_NOTICE = "注意：Qwen2.5-3B 为 Qwen Research License 非商用研究许可，仅供个人学习与研究评估，请勿用于商业用途。"

function Get-DisplayWidth {
    param([string]$Text)
    if (-not $Text) { return 0 }
    $w = 0
    for ($i = 0; $i -lt $Text.Length; $i++) {
        $code = [int][char]$Text[$i]
        if (($code -ge 0x4E00 -and $code -le 0x9FFF) -or
            ($code -ge 0x3400 -and $code -le 0x4DBF) -or
            ($code -ge 0xF900 -and $code -le 0xFAFF) -or
            ($code -ge 0xFF00 -and $code -le 0xFFEF) -or
            ($code -ge 0x3000 -and $code -le 0x303F) -or
            ($code -ge 0x3040 -and $code -le 0x30FF) -or
            ($code -ge 0xAC00 -and $code -le 0xD7AF) -or
            ($code -eq 0x2014) -or
            ($code -eq 0x2026) -or
            ($code -ge 0x2018 -and $code -le 0x201F)) {
            $w += 2
        } elseif ($code -ge 0x20) {
            $w += 1
        }
    }
    return $w
}

function Format-TruncateWidth {
    param([string]$Text, [int]$MaxWidth)
    if (-not $Text) { return "" }
    if ((Get-DisplayWidth $Text) -le $MaxWidth) { return $Text }
    if ($MaxWidth -le 3) { return ("." * [math]::Max(0, $MaxWidth)) }
    $limit = $MaxWidth - 3
    $sb = New-Object System.Text.StringBuilder
    $w = 0
    for ($i = 0; $i -lt $Text.Length; $i++) {
        $ch = $Text[$i]
        $cw = Get-DisplayWidth ([string]$ch)
        if (($w + $cw) -gt $limit) { break }
        [void]$sb.Append($ch)
        $w += $cw
    }
    return ($sb.ToString() + "...")
}

function Format-PadRightWidth {
    param([string]$Text, [int]$Width)
    $t = Format-TruncateWidth -Text $Text -MaxWidth $Width
    $pad = $Width - (Get-DisplayWidth $t)
    if ($pad -gt 0) { return ($t + (" " * $pad)) }
    return $t
}

function Format-PadLeftWidth {
    param([string]$Text, [int]$Width)
    $t = Format-TruncateWidth -Text $Text -MaxWidth $Width
    $pad = $Width - (Get-DisplayWidth $t)
    if ($pad -gt 0) { return ((" " * $pad) + $t) }
    return $t
}

function Initialize-LoreBoxNative {
    if (-not ([System.Management.Automation.PSTypeName]'LoreBoxConsole').Type) {
        $cs = @'
using System;
using System.Runtime.InteropServices;

public class LoreBoxInputEvent
{
    public string Kind;
    public int Vk;
    public char Ch;
    public bool Ctrl;
    public int X;
    public int Y;
    public int WheelDelta;
}

public static class LoreBoxConsole
{
    private const int STD_INPUT_HANDLE = -10;
    private const int STD_OUTPUT_HANDLE = -11;
    private const uint ENABLE_ECHO_INPUT = 0x0004;
    private const uint ENABLE_LINE_INPUT = 0x0002;
    private const uint ENABLE_MOUSE_INPUT = 0x0010;
    private const uint ENABLE_WINDOW_INPUT = 0x0008;
    private const uint ENABLE_QUICK_EDIT_MODE = 0x0040;
    private const uint ENABLE_EXTENDED_FLAGS = 0x0080;
    private const ushort KEY_EVENT = 0x0001;
    private const ushort MOUSE_EVENT = 0x0002;
    private const ushort WINDOW_BUFFER_SIZE_EVENT = 0x0004;
    private const uint FROM_LEFT_1ST_BUTTON_PRESSED = 0x0001;
    private const uint DOUBLE_CLICK = 0x0002;
    private const uint MOUSE_WHEELED = 0x0004;
    private const uint LEFT_CTRL_PRESSED = 0x0008;
    private const uint RIGHT_CTRL_PRESSED = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    public struct COORD
    {
        public short X;
        public short Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SMALL_RECT
    {
        public short Left;
        public short Top;
        public short Right;
        public short Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct CONSOLE_SCREEN_BUFFER_INFO
    {
        public COORD dwSize;
        public COORD dwCursorPosition;
        public ushort wAttributes;
        public SMALL_RECT srWindow;
        public COORD dwMaximumWindowSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct CONSOLE_CURSOR_INFO
    {
        public uint dwSize;
        public bool bVisible;
    }

    [StructLayout(LayoutKind.Explicit, CharSet = CharSet.Unicode)]
    public struct KEY_EVENT_RECORD
    {
        [FieldOffset(0)]
        public int bKeyDown;
        [FieldOffset(4)]
        public ushort wRepeatCount;
        [FieldOffset(6)]
        public ushort wVirtualKeyCode;
        [FieldOffset(8)]
        public ushort wVirtualScanCode;
        [FieldOffset(10)]
        public char UnicodeChar;
        [FieldOffset(12)]
        public uint dwControlKeyState;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSE_EVENT_RECORD
    {
        public COORD dwMousePosition;
        public uint dwButtonState;
        public uint dwControlKeyState;
        public uint dwEventFlags;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct INPUT_RECORD
    {
        [FieldOffset(0)]
        public ushort EventType;
        [FieldOffset(4)]
        public KEY_EVENT_RECORD KeyEvent;
        [FieldOffset(4)]
        public MOUSE_EVENT_RECORD MouseEvent;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GetStdHandle(int nStdHandle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetConsoleScreenBufferInfo(IntPtr hConsoleOutput, out CONSOLE_SCREEN_BUFFER_INFO info);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleCursorPosition(IntPtr hConsoleOutput, COORD dwCursorPosition);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetConsoleCursorInfo(IntPtr hConsoleOutput, out CONSOLE_CURSOR_INFO info);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleCursorInfo(IntPtr hConsoleOutput, ref CONSOLE_CURSOR_INFO info);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool ReadConsoleInputW(IntPtr hConsoleInput, [Out] INPUT_RECORD[] lpBuffer, uint nLength, out uint lpNumberOfEventsRead);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool FlushConsoleInputBuffer(IntPtr hConsoleInput);

    private static uint _savedInMode = 0;
    private static bool _hasSavedIn = false;
    private static CONSOLE_CURSOR_INFO _savedCursor;
    private static bool _hasSavedCursor = false;
    private static bool _prevLeftDown = false;

    public static bool IsInteractive()
    {
        try
        {
            if (Console.IsInputRedirected || Console.IsOutputRedirected)
            {
                return false;
            }
            IntPtr hIn = GetStdHandle(STD_INPUT_HANDLE);
            IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
            uint mIn, mOut;
            return GetConsoleMode(hIn, out mIn) && GetConsoleMode(hOut, out mOut);
        }
        catch
        {
            return false;
        }
    }

    public static bool BeginTui()
    {
        if (!IsInteractive()) return false;
        IntPtr hIn = GetStdHandle(STD_INPUT_HANDLE);
        IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
        uint mode;
        if (!GetConsoleMode(hIn, out mode)) return false;
        _savedInMode = mode;
        _hasSavedIn = true;
        _prevLeftDown = false;

        uint newMode = mode;
        newMode &= ~ENABLE_QUICK_EDIT_MODE;
        newMode &= ~ENABLE_LINE_INPUT;
        newMode &= ~ENABLE_ECHO_INPUT;
        newMode |= ENABLE_EXTENDED_FLAGS | ENABLE_MOUSE_INPUT | ENABLE_WINDOW_INPUT;
        SetConsoleMode(hIn, newMode);
        FlushConsoleInputBuffer(hIn);

        CONSOLE_CURSOR_INFO cur;
        if (GetConsoleCursorInfo(hOut, out cur))
        {
            _savedCursor = cur;
            _hasSavedCursor = true;
            CONSOLE_CURSOR_INFO hidden = cur;
            hidden.bVisible = false;
            SetConsoleCursorInfo(hOut, ref hidden);
        }
        return true;
    }

    public static void EndTui()
    {
        IntPtr hIn = GetStdHandle(STD_INPUT_HANDLE);
        IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
        if (_hasSavedIn)
        {
            SetConsoleMode(hIn, _savedInMode);
            _hasSavedIn = false;
        }
        if (_hasSavedCursor)
        {
            CONSOLE_CURSOR_INFO cur = _savedCursor;
            SetConsoleCursorInfo(hOut, ref cur);
            _hasSavedCursor = false;
        }
        _prevLeftDown = false;
    }

    public static int GetCursorTop()
    {
        IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
        CONSOLE_SCREEN_BUFFER_INFO info;
        if (GetConsoleScreenBufferInfo(hOut, out info))
        {
            return info.dwCursorPosition.Y;
        }
        return 0;
    }

    public static int GetBufferWidth()
    {
        IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
        CONSOLE_SCREEN_BUFFER_INFO info;
        if (GetConsoleScreenBufferInfo(hOut, out info))
        {
            return info.dwSize.X;
        }
        return 80;
    }

    public static int GetWindowHeight()
    {
        IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
        CONSOLE_SCREEN_BUFFER_INFO info;
        if (GetConsoleScreenBufferInfo(hOut, out info))
        {
            int h = info.srWindow.Bottom - info.srWindow.Top + 1;
            if (h >= 10) return h;
        }
        return 30;
    }

    public static void SetCursorPos(int x, int y)
    {
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        IntPtr hOut = GetStdHandle(STD_OUTPUT_HANDLE);
        COORD pos;
        pos.X = (short)x;
        pos.Y = (short)y;
        SetConsoleCursorPosition(hOut, pos);
    }

    public static LoreBoxInputEvent ReadEvent()
    {
        IntPtr hIn = GetStdHandle(STD_INPUT_HANDLE);
        INPUT_RECORD[] buf = new INPUT_RECORD[1];
        while (true)
        {
            uint read = 0;
            if (!ReadConsoleInputW(hIn, buf, 1, out read) || read == 0)
            {
                LoreBoxInputEvent evCancel = new LoreBoxInputEvent();
                evCancel.Kind = "Key";
                evCancel.Vk = 27;
                return evCancel;
            }
            INPUT_RECORD rec = buf[0];
            if (rec.EventType == KEY_EVENT)
            {
                if (rec.KeyEvent.bKeyDown != 0)
                {
                    LoreBoxInputEvent ev = new LoreBoxInputEvent();
                    ev.Kind = "Key";
                    ev.Vk = rec.KeyEvent.wVirtualKeyCode;
                    ev.Ch = rec.KeyEvent.UnicodeChar;
                    ev.Ctrl = (rec.KeyEvent.dwControlKeyState & (LEFT_CTRL_PRESSED | RIGHT_CTRL_PRESSED)) != 0;
                    return ev;
                }
            }
            else if (rec.EventType == MOUSE_EVENT)
            {
                uint flags = rec.MouseEvent.dwEventFlags;
                uint btn = rec.MouseEvent.dwButtonState;
                bool leftDown = (btn & FROM_LEFT_1ST_BUTTON_PRESSED) != 0;
                if (flags == MOUSE_WHEELED)
                {
                    int delta = (short)((btn >> 16) & 0xFFFF);
                    LoreBoxInputEvent ev = new LoreBoxInputEvent();
                    ev.Kind = "MouseWheel";
                    ev.X = rec.MouseEvent.dwMousePosition.X;
                    ev.Y = rec.MouseEvent.dwMousePosition.Y;
                    ev.WheelDelta = delta;
                    return ev;
                }
                if (flags == DOUBLE_CLICK && leftDown)
                {
                    _prevLeftDown = leftDown;
                    LoreBoxInputEvent ev = new LoreBoxInputEvent();
                    ev.Kind = "MouseDoubleClick";
                    ev.X = rec.MouseEvent.dwMousePosition.X;
                    ev.Y = rec.MouseEvent.dwMousePosition.Y;
                    return ev;
                }
                if (flags == 0)
                {
                    bool rising = leftDown && !_prevLeftDown;
                    _prevLeftDown = leftDown;
                    if (rising)
                    {
                        LoreBoxInputEvent ev = new LoreBoxInputEvent();
                        ev.Kind = "MouseClick";
                        ev.X = rec.MouseEvent.dwMousePosition.X;
                        ev.Y = rec.MouseEvent.dwMousePosition.Y;
                        return ev;
                    }
                }
            }
            else if (rec.EventType == WINDOW_BUFFER_SIZE_EVENT)
            {
                LoreBoxInputEvent ev = new LoreBoxInputEvent();
                ev.Kind = "Resize";
                return ev;
            }
        }
    }
}

[ComImport]
[Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
internal class LoreBoxFileOpenDialogCoclass
{
}

[ComImport]
[Guid("42f85136-db7e-439c-85f1-e4075d135fc8")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface ILoreBoxFileOpenDialog
{
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
    void SetFileTypeIndex(uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise(IntPtr pfde, out uint pdwCookie);
    void Unadvise(uint dwCookie);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(ILoreBoxShellItem psi);
    void SetFolder(ILoreBoxShellItem psi);
    void GetFolder(out ILoreBoxShellItem ppsi);
    void GetCurrentSelection(out ILoreBoxShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out ILoreBoxShellItem ppsi);
}

[ComImport]
[Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface ILoreBoxShellItem
{
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out ILoreBoxShellItem ppsi);
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(ILoreBoxShellItem psi, uint hint, out int piOrder);
}

public static class LoreBoxFolderDialog
{
    private const uint FOS_PICKFOLDERS = 0x00000020;
    private const uint FOS_FORCEFILESYSTEM = 0x00000040;
    private const uint FOS_PATHMUSTEXIST = 0x00000800;
    private const uint SIGDN_FILESYSPATH = 0x80058000;

    public static string PickFolder(string title)
    {
        ILoreBoxFileOpenDialog dlg = (ILoreBoxFileOpenDialog)new LoreBoxFileOpenDialogCoclass();
        try
        {
            uint opts;
            dlg.GetOptions(out opts);
            dlg.SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
            if (!string.IsNullOrEmpty(title))
            {
                dlg.SetTitle(title);
            }
            int hr = dlg.Show(IntPtr.Zero);
            if (hr != 0)
            {
                return null;
            }
            ILoreBoxShellItem item;
            dlg.GetResult(out item);
            if (item == null)
            {
                return null;
            }
            string path;
            item.GetDisplayName(SIGDN_FILESYSPATH, out path);
            return path;
        }
        finally
        {
            Marshal.ReleaseComObject(dlg);
        }
    }
}
'@
        Add-Type -TypeDefinition $cs -Language CSharp -ErrorAction Stop | Out-Null
    }
}

function Write-Line {
    param([string]$Message, [string]$Color = "Gray", [switch]$NoNewline)
    if ($NoNewline) {
        Write-Host $Message -ForegroundColor $Color -NoNewline
    } else {
        Write-Host $Message -ForegroundColor $Color
    }
}

function Write-Banner {
    param([string]$BannerTitle, [string]$BannerSub)
    $sep = "=" * 72
    Write-Host ""
    Write-Line $sep "Cyan"
    Write-Line ("  " + $BannerTitle) "White"
    if ($BannerSub) {
        Write-Line ("  " + $BannerSub) "DarkGray"
    }
    Write-Line $sep "Cyan"
}

function Write-Msg {
    param([string]$MsgKind, [string]$MsgText)
    switch ($MsgKind.ToLower()) {
        "step" {
            Write-Host ""
            Write-Line ("[步骤] " + $MsgText) "Cyan"
        }
        "ok" {
            Write-Line ("[完成] " + $MsgText) "Green"
        }
        "warn" {
            Write-Line ("[提示] " + $MsgText) "Yellow"
        }
        "err" {
            Write-Line ("[错误] " + $MsgText) "Red"
        }
        "hint" {
            Write-Line ("       " + $MsgText) "DarkGray"
        }
        default {
            Write-Line ("  " + $MsgText) "Gray"
        }
    }
}

function Write-PadLine {
    param(
        [string]$Text,
        [int]$Width = 72,
        [ConsoleColor]$ForegroundColor = [ConsoleColor]::Gray,
        [ConsoleColor]$BackgroundColor = [ConsoleColor]::Black,
        [switch]$UseBg
    )
    $out = Format-PadRightWidth -Text $Text -Width $Width
    if ($UseBg) {
        Write-Host $out -ForegroundColor $ForegroundColor -BackgroundColor $BackgroundColor
    } else {
        Write-Host $out -ForegroundColor $ForegroundColor
    }
}

function Clear-TuiBlock {
    param([int]$AnchorY, [int]$LineCount, [int]$Width = 72)
    $blank = " " * $Width
    for ($i = 0; $i -lt $LineCount; $i++) {
        [LoreBoxConsole]::SetCursorPos(0, $AnchorY + $i)
        Write-Host $blank -NoNewline
    }
    [LoreBoxConsole]::SetCursorPos(0, $AnchorY)
}

function Invoke-TuiConfirm {
    param(
        [string]$Prompt,
        [string]$YesText = "是，立即继续",
        [string]$NoText = "否，跳过",
        [switch]$DefaultToNo
    )
    $canTui = $false
    try {
        Initialize-LoreBoxNative
        $canTui = [LoreBoxConsole]::IsInteractive()
    } catch {
        $canTui = $false
    }

    if (-not $canTui) {
        $hint = if ($DefaultToNo) { "[y/N] (直接回车=否)" } else { "[Y/n] (直接回车=是)" }
        $ans = Read-Host ($Prompt + " " + $hint)
        if (-not $ans -or -not $ans.Trim()) { return (-not $DefaultToNo) }
        $low = $ans.Trim().ToLower()
        return ($low -in @("y", "yes"))
    }

    $selectedYes = -not $DefaultToNo
    $yesBtn = "[ > " + $YesText + " (Y) ]"
    $noBtn  = "[   " + $NoText + " (N) ]"
    $lineWidth = 72
    $menuHeight = 4
    if ($Prompt) { $menuHeight = 5 }

    for ($k = 0; $k -lt $menuHeight; $k++) { Write-Host "" }
    $anchorY = [LoreBoxConsole]::GetCursorTop() - $menuHeight
    if ($anchorY -lt 0) { $anchorY = 0 }

    $btnRowOffset = if ($Prompt) { 1 } else { 0 }
    $result = -not $DefaultToNo

    if (-not [LoreBoxConsole]::BeginTui()) {
        $ans = Read-Host ($Prompt + " [Y/n]")
        if (-not $ans -or -not $ans.Trim()) { return (-not $DefaultToNo) }
        return ($ans.Trim().ToLower() -in @("y", "yes"))
    }
    try {
        while ($true) {
            [LoreBoxConsole]::SetCursorPos(0, $anchorY)
            $yLabel = if ($selectedYes) { "[ > " + $YesText + " (Y) ]" } else { "[   " + $YesText + " (Y) ]" }
            $nLabel = if (-not $selectedYes) { "[ > " + $NoText + " (N) ]" } else { "[   " + $NoText + " (N) ]" }
            $yW = Get-DisplayWidth $yLabel
            $nW = Get-DisplayWidth $nLabel
            $gap = 4
            $prefix = "  "
            $yesX1 = 2
            $yesX2 = $yesX1 + $yW - 1
            $noX1 = $yesX2 + 1 + $gap
            $noX2 = $noX1 + $nW - 1

            if ($Prompt) {
                Write-PadLine -Text ("  " + $Prompt) -Width $lineWidth -ForegroundColor White
            }
            Write-Host $prefix -NoNewline
            if ($selectedYes) {
                Write-Host $yLabel -ForegroundColor Black -BackgroundColor Cyan -NoNewline
            } else {
                Write-Host $yLabel -ForegroundColor Gray -NoNewline
            }
            Write-Host (" " * $gap) -NoNewline
            if (-not $selectedYes) {
                Write-Host $nLabel -ForegroundColor Black -BackgroundColor Yellow -NoNewline
            } else {
                Write-Host $nLabel -ForegroundColor Gray -NoNewline
            }
            $used = 2 + $yW + $gap + $nW
            if ($used -lt $lineWidth) { Write-Host (" " * ($lineWidth - $used)) } else { Write-Host "" }

            Write-PadLine -Text "" -Width $lineWidth -ForegroundColor DarkGray
            Write-PadLine -Text "  操作: 左右/上下切换  |  回车/左键 确认  |  Y/N 快捷选择  |  Esc 取消" -Width $lineWidth -ForegroundColor DarkGray

            $ev = [LoreBoxConsole]::ReadEvent()
            if ($ev.Kind -eq "Key") {
                if ($ev.Ctrl -and ($ev.Vk -eq 67)) {
                    $result = $false
                    break
                }
                if ($ev.Vk -in @(37, 39, 38, 40, 9)) {
                    $selectedYes = -not $selectedYes
                } elseif ($ev.Vk -eq 13) {
                    $result = $selectedYes
                    break
                } elseif ($ev.Vk -eq 27) {
                    $result = $false
                    break
                } elseif ($ev.Ch -eq 'y' -or $ev.Ch -eq 'Y') {
                    $result = $true
                    break
                } elseif ($ev.Ch -eq 'n' -or $ev.Ch -eq 'N') {
                    $result = $false
                    break
                }
            } elseif ($ev.Kind -eq "MouseClick" -or $ev.Kind -eq "MouseDoubleClick") {
                if ($ev.Y -eq ($anchorY + $btnRowOffset)) {
                    if ($ev.X -ge $yesX1 -and $ev.X -le $yesX2) {
                        $result = $true
                        break
                    } elseif ($ev.X -ge $noX1 -and $ev.X -le $noX2) {
                        $result = $false
                        break
                    }
                }
            }
        }
    } finally {
        [LoreBoxConsole]::EndTui()
    }

    Clear-TuiBlock -AnchorY $anchorY -LineCount $menuHeight -Width $lineWidth
    if ($Prompt) {
        $chosenText = if ($result) { $YesText } else { $NoText }
        $chosenColor = if ($result) { "Green" } else { "Yellow" }
        Write-Host ("  " + $Prompt + " ") -ForegroundColor DarkGray -NoNewline
        Write-Host ("[" + $chosenText + "]") -ForegroundColor $chosenColor
    }
    return $result
}

function Invoke-TuiSelect {
    param(
        [string]$Title = "",
        [string]$SubTitle = "",
        [array]$Headers = @(),
        [array]$Items = @(),
        [int]$DefaultIndex = 0,
        [string]$ConfirmLabel = "确认选择",
        [string]$CancelLabel = ""
    )
    if (-not $Items -or $Items.Count -eq 0) { return -1 }

    $canTui = $false
    try {
        Initialize-LoreBoxNative
        $canTui = [LoreBoxConsole]::IsInteractive()
    } catch {
        $canTui = $false
    }

    $lineWidth = 78
    $sep = "-" * 72
    $hasHeaders = ($Headers -and $Headers.Count -gt 0)

    # 非交互环境回退：使用对齐表格 + Read-Host
    if (-not $canTui) {
        Write-Host ""
        if ($Title) { Write-Line ("  " + $Title) "White" }
        if ($SubTitle) { Write-Line ("  " + $SubTitle) "DarkGray" }
        Write-Line $sep "Cyan"
        if ($hasHeaders) {
            $hdr = "  " + (Format-PadRightWidth "编号" 6)
            foreach ($h in $Headers) {
                $cell = if ($h.Align -eq "right") { Format-PadLeftWidth $h.Label $h.Width } else { Format-PadRightWidth $h.Label $h.Width }
                $hdr += $cell + "  "
            }
            Write-Line $hdr "DarkGray"
        }
        for ($i = 0; $i -lt $Items.Count; $i++) {
            $it = $Items[$i]
            $numTag = Format-PadRightWidth ("[" + ($i + 1) + "]") 6
            $row = "  " + $numTag
            if ($hasHeaders) {
                for ($c = 0; $c -lt $Headers.Count; $c++) {
                    $h = $Headers[$c]
                    $val = if ($it.Cells -and $c -lt $it.Cells.Count) { [string]$it.Cells[$c] } else { "" }
                    $cell = if ($h.Align -eq "right") { Format-PadLeftWidth $val $h.Width } else { Format-PadRightWidth $val $h.Width }
                    $row += $cell + "  "
                }
            } else {
                $row += [string]$it.Label
            }
            if ($it.Badge) { $row += " " + $it.Badge }
            $col = if ($it.Color) { $it.Color } else { "White" }
            Write-Line $row $col
            if ($it.Note) { Write-Line ("        " + $it.Note) "DarkGray" }
        }
        Write-Line $sep "Cyan"
        while ($true) {
            $pickRaw = Read-Host ("请输入编号 1-" + $Items.Count + " [直接回车默认选 " + ($DefaultIndex + 1) + "，输入 0/q 取消]")
            if ($null -eq $pickRaw) { return -1 }
            $trimmed = $pickRaw.Trim()
            if (-not $trimmed) {
                if ($Items[$DefaultIndex].Disabled) {
                    Write-Msg "warn" "默认推荐项不可用，请手动输入其他可用编号（或 0/q 取消）。"
                    continue
                }
                return $DefaultIndex
            }
            if ($trimmed.ToLower() -in @("0", "q", "quit", "exit")) {
                return -1
            }
            $parsed = 0
            if ([int]::TryParse($trimmed, [ref]$parsed) -and $parsed -ge 1 -and $parsed -le $Items.Count) {
                $candIdx = $parsed - 1
                if ($Items[$candIdx].Disabled) {
                    Write-Msg "warn" ("选项 [" + $parsed + "] 不完整或不可用，请选择其他编号。")
                    continue
                }
                return $candIdx
            }
            Write-Msg "warn" ("无效编号：" + $trimmed + "（请输入 1-" + $Items.Count + " 之间的数字，或直接回车 / 输入 0 取消）")
        }
    }

    # 交互式视口计算（支持超过窗口高度时滚动显示）
    $winH = [LoreBoxConsole]::GetWindowHeight()
    $headerLines = 1
    if ($Title) { $headerLines++ }
    if ($SubTitle) { $headerLines++ }
    if ($hasHeaders) { $headerLines++ }

    $rowHeight = 1
    foreach ($it in $Items) {
        if ($it.Note) { $rowHeight = 2; break }
    }
    $footerLines = 4 # 分割线 + 按钮栏 + 提示/警告栏 + 滚动状态栏
    $pageSize = [math]::Max(3, [math]::Floor(($winH - $headerLines - $footerLines - 2) / $rowHeight))
    if ($pageSize -gt $Items.Count) { $pageSize = $Items.Count }
    $showScrollBar = ($Items.Count -gt $pageSize)
    $listAreaLines = ($pageSize * $rowHeight) + $(if ($showScrollBar) { 1 } else { 0 })
    $totalLines = $headerLines + $listAreaLines + 3

    $sel = [math]::Max(0, [math]::Min($Items.Count - 1, $DefaultIndex))
    $scrollOff = 0
    $focusBtn = -1 # -1=列表, 0=确认按钮, 1=取消按钮
    $noticeMsg = ""

    for ($k = 0; $k -lt $totalLines; $k++) { Write-Host "" }
    $anchorY = [LoreBoxConsole]::GetCursorTop() - $totalLines
    if ($anchorY -lt 0) { $anchorY = 0 }

    $confBtnText = "[ " + $ConfirmLabel + " (Enter) ]"
    $cancBtnText = if ($CancelLabel) { "[ " + $CancelLabel + " (Esc) ]" } else { "" }
    $confW = Get-DisplayWidth $confBtnText
    $cancW = Get-DisplayWidth $cancBtnText
    $confX1 = 2
    $confX2 = $confX1 + $confW - 1
    $gap = 4
    $cancX1 = $confX2 + 1 + $gap
    $cancX2 = $cancX1 + $cancW - 1
    $btnRowOffset = $headerLines + $listAreaLines + 1

    $result = -1
    if (-not [LoreBoxConsole]::BeginTui()) {
        return $DefaultIndex
    }
    try {
        while ($true) {
            if ($sel -lt $scrollOff) { $scrollOff = $sel }
            if ($sel -ge ($scrollOff + $pageSize)) { $scrollOff = $sel - $pageSize + 1 }
            $maxOff = [math]::Max(0, $Items.Count - $pageSize)
            if ($scrollOff -gt $maxOff) { $scrollOff = $maxOff }
            if ($scrollOff -lt 0) { $scrollOff = 0 }
            $endIdx = [math]::Min($Items.Count, $scrollOff + $pageSize)

            [LoreBoxConsole]::SetCursorPos(0, $anchorY)
            if ($Title) { Write-PadLine -Text ("  " + $Title) -Width $lineWidth -ForegroundColor White }
            if ($SubTitle) { Write-PadLine -Text ("  " + $SubTitle) -Width $lineWidth -ForegroundColor DarkGray }
            Write-PadLine -Text $sep -Width $lineWidth -ForegroundColor Cyan

            if ($hasHeaders) {
                $hdr = "  " + (Format-PadRightWidth "选择" 6)
                foreach ($h in $Headers) {
                    $cell = if ($h.Align -eq "right") { Format-PadLeftWidth $h.Label $h.Width } else { Format-PadRightWidth $h.Label $h.Width }
                    $hdr += $cell + "  "
                }
                Write-PadLine -Text $hdr -Width $lineWidth -ForegroundColor DarkGray
            }

            $itemRowStart = @{}
            $itemRowEnd = @{}
            $curLine = $headerLines
            for ($i = $scrollOff; $i -lt $endIdx; $i++) {
                $it = $Items[$i]
                $itemRowStart[$i] = $curLine
                $isActive = ($focusBtn -eq -1 -and $i -eq $sel)
                $marker = if ($i -eq $sel) { "> (*) " } else { "  ( ) " }
                $body = ""
                if ($hasHeaders) {
                    for ($c = 0; $c -lt $Headers.Count; $c++) {
                        $h = $Headers[$c]
                        $val = if ($it.Cells -and $c -lt $it.Cells.Count) { [string]$it.Cells[$c] } else { "" }
                        $cell = if ($h.Align -eq "right") { Format-PadLeftWidth $val $h.Width } else { Format-PadRightWidth $val $h.Width }
                        $body += $cell + "  "
                    }
                } else {
                    $body = [string]$it.Label
                }
                $badgeStr = if ($it.Badge) { " " + $it.Badge } else { "" }
                $full = "  " + $marker + $body + $badgeStr

                if ($isActive) {
                    Write-PadLine -Text $full -Width $lineWidth -ForegroundColor Black -BackgroundColor Cyan -UseBg
                } else {
                    $fg = if ($i -eq $sel) { [ConsoleColor]::Green } elseif ($it.Disabled) { [ConsoleColor]::Yellow } elseif ($it.Color) { [ConsoleColor]$it.Color } else { [ConsoleColor]::White }
                    Write-PadLine -Text $full -Width $lineWidth -ForegroundColor $fg
                }
                $curLine++

                if ($rowHeight -eq 2) {
                    if ($it.Note) {
                        Write-PadLine -Text ("        " + $it.Note) -Width $lineWidth -ForegroundColor DarkGray
                    } else {
                        Write-PadLine -Text "" -Width $lineWidth -ForegroundColor DarkGray
                    }
                    $curLine++
                }
                $itemRowEnd[$i] = $curLine - 1
            }

            if ($showScrollBar) {
                $scrollText = "  [显示第 " + ($scrollOff + 1) + "-" + $endIdx + " 项 / 共 " + $Items.Count + " 项 | 上下/滚轮/PgUp/PgDn 滚动]"
                Write-PadLine -Text $scrollText -Width $lineWidth -ForegroundColor DarkGray
            }

            Write-PadLine -Text $sep -Width $lineWidth -ForegroundColor Cyan

            Write-Host "  " -NoNewline
            if ($focusBtn -eq 0) {
                Write-Host $confBtnText -ForegroundColor Black -BackgroundColor Green -NoNewline
            } else {
                Write-Host $confBtnText -ForegroundColor Green -NoNewline
            }
            $used = 2 + $confW
            if ($cancBtnText) {
                Write-Host (" " * $gap) -NoNewline
                if ($focusBtn -eq 1) {
                    Write-Host $cancBtnText -ForegroundColor Black -BackgroundColor Yellow -NoNewline
                } else {
                    Write-Host $cancBtnText -ForegroundColor Gray -NoNewline
                }
                $used += $gap + $cancW
            }
            if ($used -lt $lineWidth) { Write-Host (" " * ($lineWidth - $used)) } else { Write-Host "" }

            if ($noticeMsg) {
                Write-PadLine -Text ("  [提示] " + $noticeMsg) -Width $lineWidth -ForegroundColor Red
            } else {
                $hintTxt = if ($cancBtnText) {
                    "  操作: 上下/滚轮/PgUp/PgDn 切换 | 左键选中 | 双击/回车 确认 | Esc 取消"
                } else {
                    "  操作: 上下/滚轮/PgUp/PgDn 切换 | 左键选中 | 双击/回车 确认"
                }
                Write-PadLine -Text $hintTxt -Width $lineWidth -ForegroundColor DarkGray
            }

            $ev = [LoreBoxConsole]::ReadEvent()
            if ($ev.Kind -eq "Key") {
                if ($ev.Ctrl -and $ev.Vk -eq 67) {
                    $result = -1
                    break
                }
                if ($ev.Vk -eq 38 -or $ev.Ch -eq 'w' -or $ev.Ch -eq 'W') {
                    if ($focusBtn -ne -1) { $focusBtn = -1 } else { $sel = ($sel - 1 + $Items.Count) % $Items.Count }
                    $noticeMsg = ""
                } elseif ($ev.Vk -eq 40 -or $ev.Ch -eq 's' -or $ev.Ch -eq 'S') {
                    if ($focusBtn -eq -1) { $sel = ($sel + 1) % $Items.Count }
                    $noticeMsg = ""
                } elseif ($ev.Vk -eq 33) { # PageUp
                    $focusBtn = -1
                    $sel = [math]::Max(0, $sel - $pageSize)
                    $noticeMsg = ""
                } elseif ($ev.Vk -eq 34) { # PageDown
                    $focusBtn = -1
                    $sel = [math]::Min($Items.Count - 1, $sel + $pageSize)
                    $noticeMsg = ""
                } elseif ($ev.Vk -eq 36) { # Home
                    $focusBtn = -1
                    $sel = 0
                    $noticeMsg = ""
                } elseif ($ev.Vk -eq 35) { # End
                    $focusBtn = -1
                    $sel = $Items.Count - 1
                    $noticeMsg = ""
                } elseif ($ev.Vk -eq 9) {
                    if ($focusBtn -eq -1) { $focusBtn = 0 }
                    elseif ($focusBtn -eq 0 -and $cancBtnText) { $focusBtn = 1 }
                    else { $focusBtn = -1 }
                } elseif ($ev.Vk -eq 37) {
                    if ($focusBtn -eq 1) { $focusBtn = 0 }
                } elseif ($ev.Vk -eq 39) {
                    if ($focusBtn -eq 0 -and $cancBtnText) { $focusBtn = 1 }
                } elseif ($ev.Vk -eq 13) {
                    if ($focusBtn -eq 1) {
                        $result = -1
                        break
                    }
                    if ($Items[$sel].Disabled) {
                        $noticeMsg = "所选条目不完整或不可用，请切换其他选项。"
                        continue
                    }
                    $result = $sel
                    break
                } elseif ($ev.Vk -eq 27) {
                    $result = -1
                    break
                } elseif ($ev.Ch -ge '1' -and $ev.Ch -le '9') {
                    $idxNum = ([int][char]$ev.Ch - [int][char]'1')
                    if ($idxNum -ge 0 -and $idxNum -lt $Items.Count) {
                        $sel = $idxNum
                        $focusBtn = -1
                        $noticeMsg = ""
                    }
                }
            } elseif ($ev.Kind -eq "MouseWheel") {
                $focusBtn = -1
                if ($ev.WheelDelta -gt 0) {
                    $sel = [math]::Max(0, $sel - 1)
                } elseif ($ev.WheelDelta -lt 0) {
                    $sel = [math]::Min($Items.Count - 1, $sel + 1)
                }
                $noticeMsg = ""
            } elseif ($ev.Kind -eq "MouseClick" -or $ev.Kind -eq "MouseDoubleClick") {
                $relY = $ev.Y - $anchorY
                if ($relY -eq $btnRowOffset) {
                    if ($ev.X -ge $confX1 -and $ev.X -le $confX2) {
                        if ($Items[$sel].Disabled) {
                            $noticeMsg = "所选条目不完整或不可用，请切换其他选项。"
                            continue
                        }
                        $result = $sel
                        break
                    } elseif ($cancBtnText -and $ev.X -ge $cancX1 -and $ev.X -le $cancX2) {
                        $result = -1
                        break
                    }
                } else {
                    foreach ($i in $itemRowStart.Keys) {
                        if ($relY -ge $itemRowStart[$i] -and $relY -le $itemRowEnd[$i]) {
                            $sel = [int]$i
                            $focusBtn = -1
                            $noticeMsg = ""
                            if ($ev.Kind -eq "MouseDoubleClick") {
                                if ($Items[$sel].Disabled) {
                                    $noticeMsg = "所选条目不完整或不可用，请切换其他选项。"
                                } else {
                                    $result = $sel
                                }
                            }
                            break
                        }
                    }
                    if ($result -ge 0) { break }
                }
            }
        }
    } finally {
        [LoreBoxConsole]::EndTui()
    }

    Clear-TuiBlock -AnchorY $anchorY -LineCount $totalLines -Width $lineWidth
    if ($result -ge 0) {
        $chosen = $Items[$result]
        $chosenSummary = if ($chosen.Summary) { $chosen.Summary } elseif ($chosen.Label) { $chosen.Label } elseif ($chosen.Cells) { $chosen.Cells[0] } else { "选项 $($result + 1)" }
        Write-Host "  已选择：" -ForegroundColor DarkGray -NoNewline
        Write-Host $chosenSummary -ForegroundColor Green
    } else {
        Write-Host "  已取消选择。" -ForegroundColor Yellow
    }
    return $result
}

function Get-GbkEncoding {
    return [System.Text.Encoding]::GetEncoding(936)
}

function Get-RamGb {
    try {
        Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction Stop
        $bytes = (New-Object Microsoft.VisualBasic.Devices.ComputerInfo).TotalPhysicalMemory
        return [math]::Round($bytes / 1GB, 1)
    } catch {
        return 0
    }
}

function Format-FileSize {
    param([int64]$Bytes)
    if ($Bytes -ge 1GB) { return ("{0:N2} GB" -f ($Bytes / 1GB)) }
    if ($Bytes -ge 1MB) { return ("{0:N1} MB" -f ($Bytes / 1MB)) }
    if ($Bytes -ge 1KB) { return ("{0:N1} KB" -f ($Bytes / 1KB)) }
    return "$Bytes B"
}

function Get-ModelTotalBytes {
    param([System.IO.FileInfo]$FileItem)
    $total = [int64]0
    if ($FileItem.Name -match '^(.*)-\d{5}-of-(\d{5})\.gguf$') {
        $pref = $matches[1]
        $pat = $pref + '-*-of-' + $matches[2] + '.gguf'
        $shards = Get-ChildItem -LiteralPath $FileItem.DirectoryName -Filter $pat -ErrorAction SilentlyContinue
        foreach ($s in $shards) {
            $total += [int64]$s.Length
        }
    } else {
        $total = [int64]$FileItem.Length
    }
    return $total
}

function Get-GpuInfo {
    param([string]$BinPath)
    $res = [ordered]@{
        DevName = ""
        DevLabel = ""
        DevTier = 0
        Vram = 0
        VramFree = 0
    }
    if (-not $BinPath -or -not (Test-Path -LiteralPath $BinPath)) {
        return $res
    }
    $rawLines = @()
    try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $BinPath
        $psi.Arguments = "--list-devices"
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        $p = [System.Diagnostics.Process]::Start($psi)
        if ($p) {
            $errTask = $p.StandardError.ReadToEndAsync()
            $outText = $p.StandardOutput.ReadToEnd()
            $p.WaitForExit()
            if ($errTask) { try { [void]$errTask.Wait(1000) } catch {} }
            $p.Dispose()
            if ($outText) {
                $rawLines = $outText -split "`r?`n"
            }
        }
    } catch {
        $rawLines = @()
    }
    $cands = @()
    $idx = 0
    foreach ($ln in $rawLines) {
        if ($ln -match '^\s*([A-Za-z0-9_-]+)\s*:\s*(.+)$') {
            $id = $matches[1].Trim()
            $desc = $matches[2].Trim()
            if (($desc -match 'NVIDIA|AMD|Radeon|Intel|Vulkan') -and ($desc -notmatch '\bCPU\b')) {
                $tot = 0
                $fr = 0
                if ($desc -match '(\d+)\s*(MiB|MB|GiB|GB)\s*free') {
                    $fr = [int]$matches[1]
                    if ($matches[2] -match '^G') { $fr = $fr * 1024 }
                }
                if ($desc -match '\(\s*(\d+)\s*(MiB|MB|GiB|GB)') {
                    $tot = [int]$matches[1]
                    if ($matches[2] -match '^G') { $tot = $tot * 1024 }
                } elseif ($desc -match '(\d+)\s*(MiB|MB|GiB|GB)') {
                    $tot = [int]$matches[1]
                    if ($matches[2] -match '^G') { $tot = $tot * 1024 }
                }
                $tier = 1
                if (($desc -match 'NVIDIA|GeForce|RTX|GTX|Quadro|Tesla') -or
                    ($desc -match 'Radeon\s+(RX|PRO|VII|R[579]\b)|FirePro|Instinct') -or
                    ($desc -match 'Arc\s+[AB]\d+|Arc\s+Pro')) {
                    $tier = 2
                }
                $label = ($desc -replace '\s*\([^)]*\)\s*$', '').Trim()
                $cands += [PSCustomObject]@{
                    Id = $id
                    Label = $label
                    Tier = $tier
                    Tot = $tot
                    Free = $fr
                    Idx = $idx
                }
                $idx++
            }
        }
    }
    if ($cands.Count -gt 0) {
        $hasVram = @($cands | Where-Object { $_.Tot -gt 0 }).Count -gt 0
        if ($hasVram) {
            $best = $cands | Sort-Object @{Expression='Tier';Descending=$true}, @{Expression='Tot';Descending=$true}, @{Expression='Idx';Descending=$false} | Select-Object -First 1
        } else {
            $best = $cands[0]
        }
        $res.DevName = $best.Id
        $res.DevLabel = $best.Label
        $res.DevTier = $best.Tier
        $res.Vram = $best.Tot
        $res.VramFree = $best.Free
    }

    # 仅在选中 NVIDIA 显卡且 Vulkan 未返回总显存或空闲显存时调用 nvidia-smi
    if ($res.DevLabel -match 'NVIDIA' -and ($res.Vram -le 0 -or $res.VramFree -le 0)) {
        $nvsmi = $null
        $cmdNv = Get-Command nvidia-smi -ErrorAction SilentlyContinue
        if ($cmdNv) {
            $nvsmi = $cmdNv.Source
        } elseif (Test-Path "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe") {
            $nvsmi = "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
        }
        if ($nvsmi) {
            if ($res.Vram -le 0) {
                try {
                    $nvTot = (& $nvsmi --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
                    $parsedTot = 0
                    if ($nvTot -and [int]::TryParse($nvTot.Trim(), [ref]$parsedTot)) { $res.Vram = $parsedTot }
                } catch {}
            }
            if ($res.VramFree -le 0) {
                try {
                    $nvFr = (& $nvsmi --query-gpu=memory.free --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
                    $parsedFr = 0
                    if ($nvFr -and [int]::TryParse($nvFr.Trim(), [ref]$parsedFr)) { $res.VramFree = $parsedFr }
                } catch {}
            }
        }
    }
    return $res
}

function Invoke-SyncKb {
    param([string]$BaseRoot)
    if (-not $BaseRoot) { $BaseRoot = (Get-Location).Path }
    $kbDir = Join-Path $BaseRoot "knowledges"
    if (-not (Test-Path -LiteralPath $kbDir)) {
        New-Item -ItemType Directory -Force -Path $kbDir | Out-Null
    }
    $idxTrack = Join-Path $BaseRoot "web\knowledges_index.json"
    $idxLocal = Join-Path $BaseRoot "web\knowledges_index.local.json"
    $readPath = if (Test-Path -LiteralPath $idxLocal) { $idxLocal } else { $idxTrack }

    $oldDef = ""
    $oldOrd = @()
    if (Test-Path -LiteralPath $readPath) {
        try {
            $oldObj = [System.IO.File]::ReadAllText($readPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($oldObj.defaultPack) { $oldDef = [string]$oldObj.defaultPack }
            if ($oldObj.packs) {
                foreach ($op in $oldObj.packs) {
                    if ($op.id) { $oldOrd += [string]$op.id }
                }
            }
        } catch {}
    }

    $found = @{}
    foreach ($d in (Get-ChildItem -LiteralPath $kbDir -Directory -ErrorAction SilentlyContinue | Sort-Object Name)) {
        $mfPath = Join-Path $d.FullName "manifest.json"
        if (Test-Path -LiteralPath $mfPath) {
            try {
                $mf = [System.IO.File]::ReadAllText($mfPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                if (-not $mf) {
                    Write-Msg "warn" ("跳过空的知识库 manifest：" + $d.Name + "\manifest.json")
                    continue
                }
                $kbFile = if ($mf.files -and $mf.files.kb) { [string]$mf.files.kb } else { "kb.json" }
                if (-not (Test-Path -LiteralPath (Join-Path $d.FullName $kbFile))) {
                    Write-Msg "warn" ("知识库「" + $d.Name + "」缺少 " + $kbFile + "，已跳过。")
                    continue
                }
                $packId = if ($mf.id) { ([string]$mf.id).Trim() } else { $d.Name }
                if (-not $packId) { $packId = $d.Name }
                if ($found.ContainsKey($packId)) {
                    $newId = "$packId-$($d.Name)"
                    $suf = 2
                    while ($found.ContainsKey($newId)) {
                        $newId = "$packId-$($d.Name)-$suf"
                        $suf++
                    }
                    Write-Msg "warn" ("检测到重复知识库 ID「" + $packId + "」（目录：" + $d.Name + "），已自动消歧为「" + $newId + "」。")
                    $packId = $newId
                }
                $nm = if ($mf.name) { [string]$mf.name } else { $packId }
                $sub = if ($mf.subtitle) { [string]$mf.subtitle } else { "" }
                $ic = if ($mf.icon) { [string]$mf.icon } else { [char]::ConvertFromUtf32(0x1F4DA) }
                $md = if ($mf.mode) { [string]$mf.mode } else { "qa" }
                $mods = 0
                $its = 0
                if ($mf.stats) {
                    if ($mf.stats.modules) { $mods = [int]$mf.stats.modules }
                    if ($mf.stats.items) { $its = [int]$mf.stats.items }
                }
                $found[$packId] = [ordered]@{
                    id = $packId
                    name = $nm
                    subtitle = $sub
                    icon = $ic
                    mode = $md
                    modules = $mods
                    items = $its
                    path = $d.Name
                }
            } catch {
                Write-Msg "warn" ("跳过损坏的知识库 manifest「" + $d.Name + "」：" + $_.Exception.Message)
            }
        }
    }

    $ordered = @()
    foreach ($k in $oldOrd) {
        if ($found.ContainsKey($k)) {
            $ordered += $found[$k]
            $found.Remove($k)
        }
    }
    foreach ($k in ($found.Keys | Sort-Object)) {
        $ordered += $found[$k]
    }

    $def = ""
    if ($oldDef -and (@($ordered | Where-Object { $_.id -eq $oldDef }).Count -gt 0)) {
        $def = $oldDef
    } elseif ($ordered.Count -gt 0) {
        $def = [string]$ordered[0].id
    }

    $webDir = Join-Path $BaseRoot "web"
    if (Test-Path -LiteralPath $webDir) {
        $reg = [ordered]@{
            schemaVersion = 2
            defaultPack = $def
            packs = $ordered
        }
        $json = $reg | ConvertTo-Json -Depth 5
        [System.IO.File]::WriteAllText($idxLocal, $json, (New-Object System.Text.UTF8Encoding($false)))
    }

    if ($ordered.Count -gt 0) {
        $names = ($ordered | ForEach-Object { $_.name }) -join "、"
        Write-Line ("  已识别知识库：" + $ordered.Count + " 个（" + $names + "）") "DarkGray"
    } else {
        Write-Line "  未检测到本地知识库（启动后可纯本地模型对话，或运行导入工具添加）" "DarkGray"
    }
}

function Test-FileSha256 {
    param(
        [string]$FilePath,
        [string]$ExpectedSha256,
        [string]$Label = "文件",
        [string]$ManualUrl = ""
    )
    if (-not $ExpectedSha256 -or -not $ExpectedSha256.Trim()) {
        return $true
    }
    if (-not (Test-Path -LiteralPath $FilePath)) {
        Write-Msg "err" ($Label + " 不存在，无法执行 SHA-256 校验。")
        return $false
    }
    $expected = $ExpectedSha256.Trim().ToLowerInvariant()
    try {
        $actual = Get-Sha256Hex -FilePath $FilePath
    } catch {
        Write-Msg "err" ($Label + " 计算 SHA-256 失败，已拒绝使用并删除异常文件：" + $_.Exception.Message)
        Remove-Item -LiteralPath $FilePath -Force -ErrorAction SilentlyContinue
        if ($ManualUrl) {
            Write-Line ("  官方手动下载地址：" + $ManualUrl) "Cyan"
        }
        return $false
    }
    if ($actual -eq $expected) {
        Write-Msg "ok" ($Label + " SHA-256 校验通过")
        return $true
    }
    Write-Msg "err" ($Label + " SHA-256 校验失败，已拒绝使用并删除异常文件！")
    Write-Line ("  期望 SHA-256：" + $expected) "Yellow"
    Write-Line ("  实际 SHA-256：" + $actual) "Red"
    Remove-Item -LiteralPath $FilePath -Force -ErrorAction SilentlyContinue
    if ($ManualUrl) {
        Write-Line ("  官方手动下载地址：" + $ManualUrl) "Cyan"
    }
    return $false
}

function Test-FreeDiskSpace {
    param(
        [string]$TargetPath,
        [int64]$RequiredBytes,
        [string]$Label = "操作",
        [int64]$SafetyMargin = 0
    )
    if ($SafetyMargin -le 0) { $SafetyMargin = $DISK_SAFETY_MARGIN }
    $needed = [math]::Max([int64]0, [int64]$RequiredBytes) + [int64]$SafetyMargin
    try {
        $full = [System.IO.Path]::GetFullPath($TargetPath)
        $rootPath = [System.IO.Path]::GetPathRoot($full)
        if (-not $rootPath -or $rootPath.StartsWith("\\")) {
            return $true
        }
        $di = New-Object System.IO.DriveInfo($rootPath)
        if (-not $di.IsReady) { return $true }
        $freeB = [int64]$di.AvailableFreeSpace
        if ($freeB -lt $needed) {
            Write-Msg "err" ($Label + " 磁盘空间不足（" + $rootPath + "）！")
            Write-Line ("  需要约：" + (Format-FileSize $needed) + "（含 256 MB 余量）  |  当前可用：" + (Format-FileSize $freeB)) "Yellow"
            return $false
        }
    } catch {}
    return $true
}

function Get-RecommendedModelTier {
    param($Gpu, [double]$RamGb = 0)
    $tier = if ($Gpu -and $null -ne $Gpu.DevTier) { [int]$Gpu.DevTier } else { 0 }
    $vram = if ($Gpu -and $null -ne $Gpu.Vram) { [int]$Gpu.Vram } else { 0 }
    $vramFree = if ($Gpu -and $null -ne $Gpu.VramFree) { [int]$Gpu.VramFree } else { 0 }

    if ($tier -eq 2 -and ($vram -ge 6000 -or $vramFree -ge 5400) -and ($RamGb -ge 12 -or $RamGb -le 0)) {
        return "7b"
    }
    if ($RamGb -gt 0 -and $RamGb -lt 7.5) {
        return "1.5b"
    }
    if ($tier -eq 1 -and ($RamGb -ge 7.5 -or $vram -ge 2500)) {
        return "3b"
    }
    if ($tier -eq 2 -and ($RamGb -ge 7.5 -or $RamGb -le 0)) {
        return "3b"
    }
    if ($tier -eq 0 -and $RamGb -ge 7.5) {
        return "3b"
    }
    return "1.5b"
}

function Get-Sha256Hex {
    param([string]$FilePath)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $fs = $null
    try {
        $fs = [System.IO.File]::OpenRead($FilePath)
        $hashBytes = $sha.ComputeHash($fs)
        return ([System.BitConverter]::ToString($hashBytes).Replace("-", "").ToLowerInvariant())
    } finally {
        if ($fs) { $fs.Dispose() }
        if ($sha) { $sha.Dispose() }
    }
}

function Test-GgufHeader {
    param([string]$FilePath)
    if (-not $FilePath -or -not (Test-Path -LiteralPath $FilePath)) {
        return $false
    }
    try {
        $fi = Get-Item -LiteralPath $FilePath -ErrorAction Stop
        if ($fi.Length -lt 24) { return $false }
        $fs = [System.IO.File]::OpenRead($FilePath)
        try {
            $buf = New-Object byte[] 24
            $read = $fs.Read($buf, 0, 24)
            if ($read -lt 24) { return $false }
        } finally {
            $fs.Close()
        }
        # Magic bytes: 'GGUF' (0x47 0x47 0x55 0x46), version 2 or 3
        if ($buf[0] -ne 0x47 -or $buf[1] -ne 0x47 -or $buf[2] -ne 0x55 -or $buf[3] -ne 0x46) {
            return $false
        }
        $ver = [BitConverter]::ToUInt32($buf, 4)
        if ($ver -ne 2 -and $ver -ne 3) {
            return $false
        }
        return $true
    } catch {
        return $false
    }
}

function Test-ModelEntryIntegrity {
    param($Entry, [switch]$VerifyHash)
    $badFiles = @()
    $repairPlan = @()
    $repairable = $false
    $isCustom = $true
    $status = "ok"
    $messages = @()

    $missing = if ($Entry.MissingShards) { @($Entry.MissingShards) } else { @() }
    if ($missing.Count -gt 0) {
        $status = "incomplete"
        $allMissingOfficial = $true
        foreach ($ms in $missing) {
            $msLow = ([string]$ms).ToLowerInvariant()
            $badFiles += "$ms (缺失分卷)"
            if ($MODEL_META_MAP.ContainsKey($msLow)) {
                $isCustom = $false
                $meta = $MODEL_META_MAP[$msLow]
                $repairPlan += @{
                    Label = $meta.Label
                    File = $msLow
                    Repo = $meta.Repo
                }
            } else {
                $allMissingOfficial = $false
            }
        }
        if ($allMissingOfficial -and $repairPlan.Count -gt 0) {
            $repairable = $true
        }
        $messages += ("缺少分卷：" + ($missing -join ", "))
    }

    $files = if ($Entry.Files) { @($Entry.Files) } else { @() }
    $checkedOfficial = $false
    $seenRepair = @{}
    foreach ($rp in $repairPlan) { $seenRepair[$rp.File] = $true }

    foreach ($fi in $files) {
        if (-not $fi) { continue }
        $fPath = if ($fi -is [System.IO.FileInfo]) { $fi.FullName } else { [string]$fi }
        $fName = [System.IO.Path]::GetFileName($fPath)
        $fLow = $fName.ToLowerInvariant()
        $official = $MODEL_BYTES_MAP.ContainsKey($fLow)
        if ($official) {
            $checkedOfficial = $true
            $isCustom = $false
        }

        if (-not (Test-Path -LiteralPath $fPath)) {
            if ($status -eq "ok") { $status = "incomplete" }
            $badFiles += "$fName (缺失)"
            $messages += "$fName 不存在"
            if ($official -and -not $seenRepair.ContainsKey($fLow)) {
                $meta = $MODEL_META_MAP[$fLow]
                $repairPlan += @{ Label = $meta.Label; File = $fLow; Repo = $meta.Repo }
                $seenRepair[$fLow] = $true
            }
            continue
        }

        $itemLen = (Get-Item -LiteralPath $fPath).Length
        $hdrOk = ($itemLen -gt 0) -and (Test-GgufHeader -FilePath $fPath)
        if (-not $hdrOk) {
            $status = "corrupt"
            $badFiles += "$fName (文件头损坏/非有效 GGUF)"
            $messages += "$fName 不是有效的 GGUF 文件或已损坏"
            if ($official -and -not $seenRepair.ContainsKey($fLow)) {
                $meta = $MODEL_META_MAP[$fLow]
                $repairPlan += @{ Label = $meta.Label; File = $fLow; Repo = $meta.Repo }
                $seenRepair[$fLow] = $true
            }
            continue
        }

        if ($official) {
            $expBytes = $MODEL_BYTES_MAP[$fLow]
            if ($itemLen -ne $expBytes) {
                $status = "corrupt"
                $badFiles += "$fName (大小不符: $itemLen != $expBytes)"
                $messages += ("$fName 大小异常（当前 " + (Format-FileSize $itemLen) + "，期望 " + (Format-FileSize $expBytes) + "）")
                if (-not $seenRepair.ContainsKey($fLow)) {
                    $meta = $MODEL_META_MAP[$fLow]
                    $repairPlan += @{ Label = $meta.Label; File = $fLow; Repo = $meta.Repo }
                    $seenRepair[$fLow] = $true
                }
                continue
            }
            if ($VerifyHash -and $MODEL_SHA256_MAP.ContainsKey($fLow)) {
                $expSha = $MODEL_SHA256_MAP[$fLow].Trim().ToLowerInvariant()
                Write-Line ("  正在校验已有模型 " + $fName + " 的 SHA-256（大文件可能需要数秒）...") "DarkGray"
                $actual = ""
                try {
                    $actual = Get-Sha256Hex -FilePath $fPath
                } catch {
                    $actual = ""
                }
                if (-not $actual -or $actual -ne $expSha) {
                    $status = "corrupt"
                    $badFiles += "$fName (SHA-256 校验失败)"
                    $messages += "$fName SHA-256 校验不通过"
                    if (-not $seenRepair.ContainsKey($fLow)) {
                        $meta = $MODEL_META_MAP[$fLow]
                        $repairPlan += @{ Label = $meta.Label; File = $fLow; Repo = $meta.Repo }
                        $seenRepair[$fLow] = $true
                    }
                    continue
                }
            }
        }
    }

    if ($status -ne "ok" -and $checkedOfficial -and $repairPlan.Count -gt 0 -and -not ($missing | Where-Object { -not $MODEL_META_MAP.ContainsKey(([string]$_).ToLowerInvariant()) })) {
        $repairable = $true
    }

    return [PSCustomObject]@{
        Status     = $status
        Ok         = ($status -eq "ok")
        BadFiles   = $badFiles
        Messages   = $messages
        Repairable = $repairable
        RepairPlan = $repairPlan
        IsCustom   = $isCustom
    }
}

function Invoke-DownloadPlanFiles {
    param([string]$ModelsDir, [array]$PlanFiles)
    $needModelBytes = [int64]0
    foreach ($pf in $PlanFiles) {
        $expB = if ($MODEL_BYTES_MAP.ContainsKey($pf.File)) { $MODEL_BYTES_MAP[$pf.File] } else { [int64]0 }
        if ($expB -le 0) { continue }
        $df = Join-Path $ModelsDir $pf.File
        $dp = $df + ".part"
        if (Test-Path -LiteralPath $df) {
            $dLen = (Get-Item -LiteralPath $df).Length
            if ($dLen -eq $expB) { continue }
        }
        $pLen = if (Test-Path -LiteralPath $dp) { (Get-Item -LiteralPath $dp).Length } else { [int64]0 }
        if ($pLen -lt $expB) {
            $needModelBytes += ($expB - $pLen)
        }
    }
    if ($needModelBytes -gt 0 -and -not (Test-FreeDiskSpace -TargetPath $ModelsDir -RequiredBytes $needModelBytes -Label "下载本地模型")) {
        return $false
    }

    foreach ($pf in $PlanFiles) {
        $destFinal = Join-Path $ModelsDir $pf.File
        $expectedSha = if ($MODEL_SHA256_MAP.ContainsKey($pf.File)) { $MODEL_SHA256_MAP[$pf.File] } else { "" }
        $expectedBytes = if ($MODEL_BYTES_MAP.ContainsKey($pf.File)) { $MODEL_BYTES_MAP[$pf.File] } else { [int64]0 }
        $manualUrl = "https://modelscope.cn/models/Qwen/" + $pf.Repo + "/resolve/master/" + $pf.File
        if (Test-Path -LiteralPath $destFinal) {
            $curSize = (Get-Item -LiteralPath $destFinal).Length
            $sizeMatches = if ($expectedBytes -gt 0) { $curSize -eq $expectedBytes } else { $curSize -ge 104857600 }
            if ($sizeMatches) {
                if ($expectedSha) {
                    $existingOk = Test-FileSha256 -FilePath $destFinal -ExpectedSha256 $expectedSha -Label ($pf.Label + " " + $pf.File) -ManualUrl $manualUrl
                    if ($existingOk) {
                        Write-Msg "ok" ("已存在且校验通过，跳过：" + $pf.File)
                        continue
                    }
                    Write-Msg "warn" ("检测到已有模型文件损坏，已删除并重新下载：" + $pf.File)
                } else {
                    Write-Msg "ok" ("已存在，跳过：" + $pf.File)
                    continue
                }
            } else {
                Write-Msg "warn" ("检测到已有模型文件大小异常（" + (Format-FileSize $curSize) + "），已删除并重新下载：" + $pf.File)
                Remove-Item -LiteralPath $destFinal -Force -ErrorAction SilentlyContinue
            }
        }
        $destPart = $destFinal + ".part"
        $urls = @(
            $manualUrl,
            ("https://hf-mirror.com/Qwen/" + $pf.Repo + "/resolve/main/" + $pf.File),
            ("https://huggingface.co/Qwen/" + $pf.Repo + "/resolve/main/" + $pf.File)
        )
        Write-Host ""
        $ok = Invoke-DownloadWithMirrors -Urls $urls -PartPath $destPart -MinBytes 104857600 -ExpectedBytes $expectedBytes -Label ($pf.Label + " " + $pf.File) -ExpectedSha256 $expectedSha -ManualUrl $manualUrl
        if (-not $ok) {
            Write-Host ""
            Write-Msg "err" ("下载或校验失败：" + $pf.File)
            if (Test-Path -LiteralPath $destPart) {
                Write-Line ("  下载中断，已下载进度保留在 " + $destPart + "，重新双击启动可断点续传。") "Yellow"
            } else {
                Write-Line "  校验失败的临时文件已删除，请重新双击 LoreBox_启动.bat 重新下载，或手动下载后放入 models\ 目录。" "Yellow"
            }
            Write-Line ("  国内手动直链：" + $manualUrl) "Cyan"
            return $false
        }
        Move-Item -LiteralPath $destPart -Destination $destFinal -Force
        Write-Msg "ok" ("已就绪：" + $pf.File)
    }
    return $true
}

function Repair-OfficialModelEntry {
    param([string]$ModelsDir, $Entry, $CheckResult)
    if (-not $CheckResult.Repairable -or -not $CheckResult.RepairPlan -or $CheckResult.RepairPlan.Count -eq 0) {
        Write-Msg "err" ("模型不完整或已损坏，且不在自动修复清单内：" + $Entry.DisplayName)
        foreach ($m in $CheckResult.Messages) {
            Write-Line ("    - " + $m) "Yellow"
        }
        Write-Line "  请手动删除损坏文件并重新放入完整 .gguf 模型后再启动。" "Gray"
        return $false
    }
    Write-Host ""
    Write-Line ("-" * 72) "Yellow"
    Write-Msg "warn" ("检测到已有模型文件异常，无法安全启动：" + $Entry.DisplayName)
    foreach ($bf in $CheckResult.BadFiles) {
        Write-Line ("    - " + $bf) "Yellow"
    }
    Write-Line ("-" * 72) "Yellow"
    $confirmed = Invoke-TuiConfirm -Prompt "是否从官方上游重新下载补齐/修复以上文件并校验 SHA-256？" -YesText "立即修复并校验" -NoText "取消启动"
    if (-not $confirmed) {
        Write-Msg "warn" "已取消修复与启动。"
        return $false
    }
    foreach ($rp in $CheckResult.RepairPlan) {
        $badPath = Join-Path $ModelsDir $rp.File
        if (Test-Path -LiteralPath $badPath) {
            Remove-Item -LiteralPath $badPath -Force -ErrorAction SilentlyContinue
        }
    }
    Write-Msg "step" "开始重新下载并校验模型文件..."
    $dlOk = Invoke-DownloadPlanFiles -ModelsDir $ModelsDir -PlanFiles $CheckResult.RepairPlan
    if (-not $dlOk) {
        return $false
    }
    # 修复后确保目标入口文件存在，并再次全量校验
    $allFiles = @()
    $stillMissing = @()
    foreach ($rp in $CheckResult.RepairPlan) {
        $fp = Join-Path $ModelsDir $rp.File
        if (Test-Path -LiteralPath $fp) {
            $allFiles += (Get-Item -LiteralPath $fp)
        } else {
            $stillMissing += $rp.File
        }
    }
    if ($stillMissing.Count -gt 0) {
        Write-Msg "err" ("修复后仍缺失文件：" + ($stillMissing -join ", "))
        return $false
    }
    if ($Entry.Files) {
        foreach ($origF in $Entry.Files) {
            if (-not $origF) { continue }
            $op = if ($origF -is [System.IO.FileInfo]) { $origF.FullName } else { [string]$origF }
            $on = [System.IO.Path]::GetFileName($op).ToLowerInvariant()
            if ((Test-Path -LiteralPath $op) -and -not ($allFiles | Where-Object { $_.Name.ToLowerInvariant() -eq $on })) {
                $allFiles += (Get-Item -LiteralPath $op)
            }
        }
    }
    $recheckEntry = [PSCustomObject]@{
        DisplayName = $Entry.DisplayName
        Files = $allFiles
        MissingShards = $stillMissing
    }
    $recheck = Test-ModelEntryIntegrity -Entry $recheckEntry -VerifyHash
    if (-not $recheck.Ok) {
        Write-Msg "err" ("修复后校验仍未通过：" + ($recheck.BadFiles -join ", "))
        return $false
    }
    return $true
}

function Test-RuntimeStatus {
    param([string]$BaseRoot, [switch]$VerifyHash)
    $binDir = Join-Path $BaseRoot "bin"
    $bgePath = Join-Path $BaseRoot "web\assets\bge_model_quantized.onnx"
    $ortPath = Join-Path $BaseRoot "web\assets\ort-wasm-simd.wasm"

    $llamaBad = @()
    $llamaMissingCount = 0
    foreach ($cf in $LLAMA_CORE_MANIFEST.Keys) {
        $spec = $LLAMA_CORE_MANIFEST[$cf]
        $cp = Join-Path $binDir $cf
        if (-not (Test-Path -LiteralPath $cp)) {
            $llamaBad += "$cf (缺失)"
            $llamaMissingCount++
            continue
        }
        $actualLen = (Get-Item -LiteralPath $cp).Length
        if ($actualLen -ne $spec.Bytes) {
            $llamaBad += "$cf (大小异常)"
            continue
        }
        if ($VerifyHash) {
            $ch = ""
            try {
                $ch = Get-Sha256Hex -FilePath $cp
            } catch {
                $ch = ""
            }
            if (-not $ch -or $ch -ne $spec.Sha256) {
                $llamaBad += "$cf (哈希校验失败)"
            }
        }
    }
    $needLlama = ($llamaBad.Count -gt 0)
    $llamaStatus = if (-not $needLlama) {
        "ok"
    } elseif ($llamaMissingCount -eq $LLAMA_CORE_MANIFEST.Count -and -not (Test-Path -LiteralPath (Join-Path $binDir "llama-server.exe"))) {
        "missing"
    } else {
        "corrupt"
    }

    $needBge = $false
    $bgeStatus = "ok"
    if (-not (Test-Path -LiteralPath $bgePath)) {
        $needBge = $true; $bgeStatus = "missing"
    } elseif ((Get-Item -LiteralPath $bgePath).Length -ne $BGE_ONNX_BYTES) {
        $needBge = $true; $bgeStatus = "corrupt"
    } elseif ($VerifyHash) {
        $bh = ""
        try { $bh = Get-Sha256Hex -FilePath $bgePath } catch { $bh = "" }
        if (-not $bh -or $bh -ne $BGE_ONNX_SHA256) {
            $needBge = $true; $bgeStatus = "corrupt"
        }
    }

    $needOrt = $false
    $ortStatus = "ok"
    if (-not (Test-Path -LiteralPath $ortPath)) {
        $needOrt = $true; $ortStatus = "missing"
    } elseif ((Get-Item -LiteralPath $ortPath).Length -ne $ORT_WASM_BYTES) {
        $needOrt = $true; $ortStatus = "corrupt"
    } elseif ($VerifyHash) {
        $oh = ""
        try { $oh = Get-Sha256Hex -FilePath $ortPath } catch { $oh = "" }
        if (-not $oh -or $oh -ne $ORT_WASM_SHA256) {
            $needOrt = $true; $ortStatus = "corrupt"
        }
    }

    $missCount = 0
    if ($needLlama) { $missCount++ }
    if ($needBge) { $missCount++ }
    if ($needOrt) { $missCount++ }

    return [PSCustomObject]@{
        NeedLlama = $needLlama
        LlamaStatus = $llamaStatus
        LlamaBadFiles = $llamaBad
        NeedBge = $needBge
        BgeStatus = $bgeStatus
        NeedOrt = $needOrt
        OrtStatus = $ortStatus
        BadCount = $missCount
    }
}

function Invoke-DownloadWithMirrors {
    param(
        [string[]]$Urls,
        [string]$PartPath,
        [int64]$MinBytes = 1048576,
        [int64]$ExpectedBytes = 0,
        [string]$Label = "文件",
        [string]$ExpectedSha256 = "",
        [string]$ManualUrl = ""
    )
    $parent = Split-Path -Parent $PartPath
    if ($parent -and -not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }

    # 预先检查 .part 是否已完整或超出预期大小，避免 curl -C - 触发 HTTP 416 卡死
    if (Test-Path -LiteralPath $PartPath) {
        $existingLen = (Get-Item -LiteralPath $PartPath).Length
        if ($ExpectedBytes -gt 0 -and $existingLen -ge $ExpectedBytes) {
            if ($ExpectedSha256 -and $existingLen -eq $ExpectedBytes) {
                if (Test-FileSha256 -FilePath $PartPath -ExpectedSha256 $ExpectedSha256 -Label $Label -ManualUrl $ManualUrl) {
                    return $true
                }
            }
            Write-Msg "warn" ("检测到异常/过大的断点文件（" + (Format-FileSize $existingLen) + "），已清理后重新下载...")
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
        }
    }

    foreach ($u in $Urls) {
        Write-Line ("  正在从线路下载 " + $Label + "：") "Cyan"
        Write-Line ("  " + $u) "DarkGray"
        & curl.exe -fL --progress-bar -C - --connect-timeout 15 --speed-limit 10240 --speed-time 30 --retry 2 --retry-delay 2 -o $PartPath $u
        $rc = $LASTEXITCODE

        # 续传偏移异常（exit 33 Range error / exit 22 HTTP 416）时先验哈希，未通过则删 .part 从头重试一次
        if ($rc -in @(33, 22) -and (Test-Path -LiteralPath $PartPath)) {
            $curLen = (Get-Item -LiteralPath $PartPath).Length
            if ($ExpectedBytes -gt 0 -and $curLen -eq $ExpectedBytes -and $ExpectedSha256) {
                if (Test-FileSha256 -FilePath $PartPath -ExpectedSha256 $ExpectedSha256 -Label $Label -ManualUrl $ManualUrl) {
                    return $true
                }
            }
            Write-Msg "warn" "续传偏移异常，正在清理断点文件并从头重试当前线路..."
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
            & curl.exe -fL --progress-bar --connect-timeout 15 --speed-limit 10240 --speed-time 30 --retry 1 --retry-delay 2 -o $PartPath $u
            $rc = $LASTEXITCODE
        }

        if ($rc -eq 0 -and (Test-Path -LiteralPath $PartPath)) {
            $len = (Get-Item -LiteralPath $PartPath).Length
            $sizeOk = if ($ExpectedBytes -gt 0) { $len -eq $ExpectedBytes } else { $len -ge $MinBytes }
            if ($sizeOk) {
                if ($ExpectedSha256) {
                    Write-Line ("  正在校验 " + $Label + " 的 SHA-256（大文件可能需要几秒到十几秒）...") "DarkGray"
                    $hashOk = Test-FileSha256 -FilePath $PartPath -ExpectedSha256 $ExpectedSha256 -Label $Label -ManualUrl $ManualUrl
                    if ($hashOk) {
                        return $true
                    }
                    Write-Msg "warn" "已清理校验失败的临时文件，正在尝试下一条线路..."
                    continue
                }
                return $true
            }
            Write-Msg "warn" ("下载文件大小异常（" + (Format-FileSize $len) + "），可能被拦截或未完成，已清理并尝试下一条镜像...")
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
        } else {
            if ((Test-Path -LiteralPath $PartPath) -and $ExpectedBytes -gt 0 -and (Get-Item -LiteralPath $PartPath).Length -ge $ExpectedBytes) {
                Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
            }
            Write-Msg "warn" "当前线路下载失败或停滞超时，正在切换下一条镜像线路..."
        }
    }
    return $false
}

function Invoke-EnsureRuntime {
    param([string]$BaseRoot, [switch]$IsDryRun)
    if (-not $BaseRoot) { $BaseRoot = (Get-Location).Path }
    $binExe = Join-Path $BaseRoot "bin\llama-server.exe"
    $bgePath = Join-Path $BaseRoot "web\assets\bge_model_quantized.onnx"
    $ortPath = Join-Path $BaseRoot "web\assets\ort-wasm-simd.wasm"

    $rt = Test-RuntimeStatus -BaseRoot $BaseRoot -VerifyHash:(-not $IsDryRun)
    $needLlama = $rt.NeedLlama
    $needBge   = $rt.NeedBge
    $needOrt   = $rt.NeedOrt

    if (-not $needLlama -and -not $needBge -and -not $needOrt) {
        Write-Line "  运行组件检查：完整" "DarkGray"
        exit 0
    }

    $missingItems = @()
    $estMb = 0
    $estBytes = [int64]0
    if ($needLlama) {
        $lTag = if ($rt.LlamaStatus -eq "corrupt") { "不完整/缺失核心 DLL: $($rt.LlamaBadFiles -join ', ')" } else { "缺失" }
        $missingItems += "bin\llama-server.exe（llama.cpp $LLAMA_CPP_TAG，约 30 MB · $lTag）"
        $estMb += 30
        $estBytes += [int64](120 * 1024 * 1024)
    }
    if ($needBge) {
        $bTag = if ($rt.BgeStatus -eq "corrupt") { "文件损坏/截断，需重下" } else { "缺失" }
        $missingItems += "web\assets\bge_model_quantized.onnx（Xenova/bge-small-zh-v1.5，约 23 MB · $bTag）"
        $estMb += 23
        $estBytes += $BGE_ONNX_BYTES
    }
    if ($needOrt) {
        $oTag = if ($rt.OrtStatus -eq "corrupt") { "文件损坏/截断，需重下" } else { "缺失" }
        $missingItems += "web\assets\ort-wasm-simd.wasm（onnxruntime-web $ORT_WASM_VERSION，约 10 MB · $oTag）"
        $estMb += 10
        $estBytes += $ORT_WASM_BYTES
    }

    $llamaMirror1 = "https://gh-proxy.org/" + $LLAMA_CPP_OFFICIAL_URL
    $llamaMirror2 = "https://gh-proxy.com/" + $LLAMA_CPP_OFFICIAL_URL

    Write-Host ""
    Write-Line "------------------------------------------------------------" "Yellow"
    Write-Msg "warn" ("需要补齐或修复本地运行组件（共约 " + $estMb + " MB，直接从官方上游下载并校验 SHA-256）：")
    foreach ($m in $missingItems) {
        Write-Line ("    - " + $m) "Yellow"
    }
    Write-Line "------------------------------------------------------------" "Yellow"

    if ($IsDryRun) {
        if ($needLlama) {
            Write-Msg "info" ("llama.cpp 官方地址：" + $LLAMA_CPP_OFFICIAL_URL)
            Write-Msg "info" ("llama.cpp 优先镜像：" + $llamaMirror1)
            Write-Msg "info" ("llama.cpp SHA-256：" + $LLAMA_CPP_SHA256)
        }
        if ($needBge) {
            Write-Msg "info" ("BGE ONNX 官方地址：" + $BGE_ONNX_OFFICIAL_URL)
            Write-Msg "info" ("BGE ONNX 优先镜像：" + $BGE_ONNX_URLS[0])
            Write-Msg "info" ("BGE ONNX SHA-256：" + $BGE_ONNX_SHA256)
        }
        if ($needOrt) {
            Write-Msg "info" ("ORT WASM 官方地址：" + $ORT_WASM_OFFICIAL_URL)
            Write-Msg "info" ("ORT WASM 优先镜像：" + $ORT_WASM_URLS[0])
            Write-Msg "info" ("ORT WASM SHA-256：" + $ORT_WASM_SHA256)
        }
        Write-Line "  [DryRun] 跳过实际询问与下载" "DarkGray"
        exit 0
    }

    Write-Host ""
    $confirmed = Invoke-TuiConfirm -Prompt "是否立即从官方上游（优先国内镜像）自动下载、校验并放好？" -YesText "立即下载并校验" -NoText "稍后手动下载"
    if (-not $confirmed) {
        Write-Host ""
        Write-Msg "info" "你可以手动从官方上游下载并放到对应目录（校验值见 docs\CHECKSUMS.md）："
        if ($needLlama) {
            Write-Line ("  1. llama.cpp（解压 llama-server.exe 与 *.dll 到 bin\）：" + $LLAMA_CPP_OFFICIAL_URL) "Cyan"
            Write-Line ("     国内镜像：" + $llamaMirror1) "DarkGray"
        }
        if ($needBge) {
            Write-Line ("  2. 中文语义模型（重命名为 bge_model_quantized.onnx 放到 web\assets\）：" + $BGE_ONNX_URLS[0]) "Cyan"
            Write-Line ("     官方源：  " + $BGE_ONNX_OFFICIAL_URL) "DarkGray"
        }
        if ($needOrt) {
            Write-Line ("  3. WASM 运行库（保存为 ort-wasm-simd.wasm 放到 web\assets\）：" + $ORT_WASM_URLS[0]) "Cyan"
            Write-Line ("     官方源：  " + $ORT_WASM_OFFICIAL_URL) "DarkGray"
        }
        exit 1
    }

    if (-not (Test-FreeDiskSpace -TargetPath $BaseRoot -RequiredBytes $estBytes -Label "下载安装运行组件")) {
        exit 1
    }

    if ($needLlama) {
        $tmpZip = Join-Path $env:TEMP "lorebox_llama_win_x64.zip.part"
        $tmpFinal = Join-Path $env:TEMP "lorebox_llama_win_x64.zip"
        $tmpExt = Join-Path $env:TEMP "lorebox_llama_extract"
        if (Test-Path -LiteralPath $tmpExt) { Remove-Item -LiteralPath $tmpExt -Recurse -Force -ErrorAction SilentlyContinue }
        if (Test-Path -LiteralPath $tmpFinal) { Remove-Item -LiteralPath $tmpFinal -Force -ErrorAction SilentlyContinue }

        Write-Msg "step" "下载 llama.cpp $LLAMA_CPP_TAG 推理引擎（Vulkan/CPU）..."
        $ok = Invoke-DownloadWithMirrors -Urls @($llamaMirror1, $llamaMirror2, $LLAMA_CPP_OFFICIAL_URL) -PartPath $tmpZip -MinBytes 10485760 -ExpectedBytes 31118973 -Label "llama.cpp $LLAMA_CPP_TAG" -ExpectedSha256 $LLAMA_CPP_SHA256 -ManualUrl $LLAMA_CPP_OFFICIAL_URL
        if (-not $ok) {
            Remove-Item -LiteralPath $tmpZip -Force -ErrorAction SilentlyContinue
            Remove-Item -LiteralPath $tmpFinal -Force -ErrorAction SilentlyContinue
            Write-Host ""
            Write-Msg "err" "llama.cpp 下载或 SHA-256 校验失败，已拒绝解压安装并清理临时文件。"
            Write-Line ("  官方手动直链：" + $LLAMA_CPP_OFFICIAL_URL) "Cyan"
            Write-Line ("  国内镜像直链：" + $llamaMirror1) "DarkGray"
            Write-Line "  下载后对照 docs\CHECKSUMS.md 核对 SHA-256，并将 llama-server.exe 与 *.dll 解压到 bin\ 目录。" "Gray"
            exit 1
        }

        Move-Item -LiteralPath $tmpZip -Destination $tmpFinal -Force
        Write-Msg "step" "正在原子解压安装 llama-server.exe 与运行库到 bin\ ..."
        $binDir = Join-Path $BaseRoot "bin"
        $stagingDir = Join-Path $BaseRoot ("bin.staging_" + $PID)
        $backupDir = Join-Path $BaseRoot ("bin.backup_" + $PID)
        if (Test-Path -LiteralPath $stagingDir) { Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue }
        if (Test-Path -LiteralPath $backupDir) { Remove-Item -LiteralPath $backupDir -Recurse -Force -ErrorAction SilentlyContinue }
        try {
            New-Item -ItemType Directory -Force -Path $tmpExt | Out-Null
            Expand-Archive -LiteralPath $tmpFinal -DestinationPath $tmpExt -Force

            $srcRoot = $tmpExt
            if (-not (Test-Path -LiteralPath (Join-Path $srcRoot "llama-server.exe"))) {
                $hitExe = Get-ChildItem -LiteralPath $tmpExt -Filter "llama-server.exe" -Recurse -File | Select-Object -First 1
                if ($hitExe) { $srcRoot = $hitExe.DirectoryName }
            }
            New-Item -ItemType Directory -Force -Path $stagingDir | Out-Null
            $serverSrc = Join-Path $srcRoot "llama-server.exe"
            if (Test-Path -LiteralPath $serverSrc) {
                Copy-Item -LiteralPath $serverSrc -Destination (Join-Path $stagingDir "llama-server.exe") -Force
            }
            Get-ChildItem -LiteralPath $srcRoot -Filter "*.dll" -File -ErrorAction SilentlyContinue | ForEach-Object {
                Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stagingDir $_.Name) -Force
            }
            foreach ($cf in $LLAMA_CORE_MANIFEST.Keys) {
                $spec = $LLAMA_CORE_MANIFEST[$cf]
                $stFile = Join-Path $stagingDir $cf
                if (-not (Test-Path -LiteralPath $stFile)) {
                    throw ("压缩包解压后缺少核心文件：" + $cf)
                }
                $stLen = (Get-Item -LiteralPath $stFile).Length
                if ($stLen -ne $spec.Bytes) {
                    throw ("压缩包解压后文件大小异常：" + $cf + "（实际 " + $stLen + "，期望 " + $spec.Bytes + "）")
                }
                $stHash = Get-Sha256Hex -FilePath $stFile
                if ($stHash -ne $spec.Sha256) {
                    throw ("压缩包解压后文件 SHA-256 校验失败：" + $cf)
                }
            }

            $hadOldBin = Test-Path -LiteralPath $binDir
            if ($hadOldBin) {
                Move-Item -LiteralPath $binDir -Destination $backupDir -Force
            }
            try {
                Move-Item -LiteralPath $stagingDir -Destination $binDir -Force
            } catch {
                if ($hadOldBin -and (Test-Path -LiteralPath $backupDir) -and -not (Test-Path -LiteralPath $binDir)) {
                    Move-Item -LiteralPath $backupDir -Destination $binDir -Force -ErrorAction SilentlyContinue
                }
                throw
            }
            if (Test-Path -LiteralPath $backupDir) {
                Remove-Item -LiteralPath $backupDir -Recurse -Force -ErrorAction SilentlyContinue
            }
        } catch {
            Write-Msg "err" ("安装失败（已保持原 bin\ 不变或已回滚）：" + $_.Exception.Message)
            if (Test-Path -LiteralPath $stagingDir) { Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue }
            Write-Line ("  压缩包已保留在：" + $tmpFinal) "DarkGray"
            exit 1
        } finally {
            Remove-Item -LiteralPath $tmpExt -Recurse -Force -ErrorAction SilentlyContinue
            if (Test-Path -LiteralPath $binExe) {
                Remove-Item -LiteralPath $tmpFinal -Force -ErrorAction SilentlyContinue
            }
        }
        if (-not (Test-Path -LiteralPath $binExe)) {
            Write-Msg "err" "安装后仍未找到 bin\llama-server.exe，请手动检查压缩包内容。"
            exit 1
        }
    }

    $assetsDir = Join-Path $BaseRoot "web\assets"
    if (($needBge -or $needOrt) -and -not (Test-Path -LiteralPath $assetsDir)) {
        New-Item -ItemType Directory -Force -Path $assetsDir | Out-Null
    }

    if ($needBge) {
        $bgePart = $bgePath + ".part"
        Write-Msg "step" "下载中文语义检索模型 bge_model_quantized.onnx..."
        $okBge = Invoke-DownloadWithMirrors -Urls $BGE_ONNX_URLS -PartPath $bgePart -MinBytes 10485760 -ExpectedBytes $BGE_ONNX_BYTES -Label "bge_model_quantized.onnx" -ExpectedSha256 $BGE_ONNX_SHA256 -ManualUrl $BGE_ONNX_OFFICIAL_URL
        if (-not $okBge) {
            Remove-Item -LiteralPath $bgePart -Force -ErrorAction SilentlyContinue
            Write-Host ""
            Write-Msg "err" "中文语义检索模型下载或 SHA-256 校验失败，已清理临时文件。"
            Write-Line ("  魔搭直链：" + $BGE_ONNX_URLS[0]) "Cyan"
            Write-Line ("  官方直链：" + $BGE_ONNX_OFFICIAL_URL) "DarkGray"
            Write-Line "  下载后重命名为 bge_model_quantized.onnx 放到 web\assets\ 目录。" "Gray"
            exit 1
        }
        Move-Item -LiteralPath $bgePart -Destination $bgePath -Force
    }

    if ($needOrt) {
        $ortPart = $ortPath + ".part"
        Write-Msg "step" "下载 ONNX Runtime WASM 运行库 ort-wasm-simd.wasm..."
        $okOrt = Invoke-DownloadWithMirrors -Urls $ORT_WASM_URLS -PartPath $ortPart -MinBytes 5242880 -ExpectedBytes $ORT_WASM_BYTES -Label "ort-wasm-simd.wasm" -ExpectedSha256 $ORT_WASM_SHA256 -ManualUrl $ORT_WASM_OFFICIAL_URL
        if (-not $okOrt) {
            Remove-Item -LiteralPath $ortPart -Force -ErrorAction SilentlyContinue
            Write-Host ""
            Write-Msg "err" "WASM 运行库下载或 SHA-256 校验失败，已清理临时文件。"
            Write-Line ("  国内镜像：" + $ORT_WASM_URLS[0]) "Cyan"
            Write-Line ("  官方直链：" + $ORT_WASM_OFFICIAL_URL) "DarkGray"
            Write-Line "  下载后保存为 ort-wasm-simd.wasm 放到 web\assets\ 目录。" "Gray"
            exit 1
        }
        Move-Item -LiteralPath $ortPart -Destination $ortPath -Force
    }

    Write-Msg "ok" "运行组件已从官方上游下载、校验并安装到位！"
    exit 0
}

function Invoke-DetectHw {
    param([string]$BaseRoot, [string]$BinPath, [string]$MPath, [string]$OutCfg)
    if (-not $BaseRoot) { $BaseRoot = (Get-Location).Path }
    if (-not $BinPath) { $BinPath = Join-Path $BaseRoot "bin\llama-server.exe" }
    $ramGb = Get-RamGb
    $gpu = Get-GpuInfo -BinPath $BinPath

    $modelMb = 0
    $layers = 0
    $ngl = 0
    $ctx = 4096
    $effFree = $gpu.VramFree
    $estMode = "fallback"
    $estReason = ""

    if ($MPath) {
        $fullMp = if ([System.IO.Path]::IsPathRooted($MPath)) { $MPath } else { Join-Path $BaseRoot $MPath }
        if (Test-Path -LiteralPath $fullMp) {
            $fi = Get-Item -LiteralPath $fullMp
            $totalBytes = Get-ModelTotalBytes -FileItem $fi
            $modelMb = [int][math]::Ceiling($totalBytes / 1048576.0)
            try {
                $fs = [System.IO.File]::OpenRead($fullMp)
                $buf = New-Object byte[] 8192
                $n = $fs.Read($buf, 0, 8192)
                $fs.Close()
                $asc = [System.Text.Encoding]::ASCII.GetString($buf, 0, $n)
                $ix = $asc.IndexOf(".block_count")
                if ($ix -ge 0) {
                    $off = $ix + 12
                    if ($off + 8 -le $n) {
                        $vt = [BitConverter]::ToUInt32($buf, $off)
                        $val = 0
                        if ($vt -eq 4) {
                            $val = [int][BitConverter]::ToUInt32($buf, $off + 4)
                        } elseif ($vt -eq 10 -and ($off + 12 -le $n)) {
                            $val = [int][BitConverter]::ToUInt64($buf, $off + 4)
                        }
                        if ($val -ge 8 -and $val -le 160) { $layers = $val }
                    }
                }
            } catch {}
            if ($modelMb -gt 0 -and $layers -eq 0) {
                $layers = if ($modelMb -le 1500) { 28 } elseif ($modelMb -le 2600) { 36 } else { 28 }
            }
        }
    }

    if ($effFree -le 0 -and $gpu.Vram -gt 0) {
        $effFree = [int][math]::Floor($gpu.Vram * 0.85)
    }

    if ($modelMb -gt 0 -and $gpu.Vram -gt 0 -and $effFree -gt 0) {
        if ($effFree -ge ($modelMb + 1400)) {
            $ngl = 99
            $ctx = 8192
            $estReason = "auto_full_8k"
        } elseif ($effFree -ge ($modelMb + 950)) {
            $ngl = 99
            $ctx = 4096
            $estReason = "auto_full_4k"
        } else {
            $ctx = 4096
            $avail = $effFree - 950
            if ($avail -lt 600) {
                $ngl = 0
                $estReason = "auto_cpu"
            } else {
                $est = [int][math]::Floor(($avail / [double]$modelMb) * $layers * 0.85)
                $ngl = [math]::Max(0, [math]::Min($layers - 1, $est))
                $estReason = "auto_partial"
            }
        }
        $estMode = "auto"
    } else {
        $estMode = "fallback"
        if ($gpu.Vram -ge 6500) {
            $ngl = 99
            $ctx = if ($gpu.VramFree -gt 0 -and $gpu.VramFree -lt 6500) { 4096 } else { 8192 }
        } elseif ($gpu.Vram -ge 3500) {
            $ngl = 18
            $ctx = 4096
        } else {
            $ngl = 0
            $ctx = 4096
        }
    }

    $out = @()
    $out += ("RAM_GB=" + $ramGb)
    if ($gpu.DevName) { $out += ("DEV_NAME=" + $gpu.DevName) }
    if ($gpu.DevLabel) { $out += ("DEV_LABEL=" + $gpu.DevLabel) }
    if ($gpu.DevTier -gt 0) { $out += ("DEV_TIER=" + $gpu.DevTier) }
    if ($gpu.Vram -gt 0) { $out += ("VRAM=" + $gpu.Vram) }
    if ($gpu.VramFree -gt 0) { $out += ("VRAM_FREE=" + $gpu.VramFree) }
    if ($effFree -gt 0) { $out += ("EFF_FREE=" + $effFree) }
    if ($modelMb -gt 0) { $out += ("MODEL_MB=" + $modelMb) }
    if ($layers -gt 0) { $out += ("MODEL_LAYERS=" + $layers) }
    $out += ("NGL=" + $ngl)
    $out += ("CTX=" + $ctx)
    $out += ("EST_MODE=" + $estMode)
    if ($estReason) { $out += ("EST_REASON=" + $estReason) }

    if ($OutCfg) {
        [System.IO.File]::WriteAllLines($OutCfg, $out, (Get-GbkEncoding))
    } else {
        foreach ($ln in $out) { Write-Output $ln }
    }
}

function Invoke-SelectOrDownloadModel {
    param([string]$BaseRoot, [string]$BinPath, [string]$OutCfg, [switch]$IsDryRun)
    if (-not $BaseRoot) { $BaseRoot = (Get-Location).Path }
    if (-not $BinPath) { $BinPath = Join-Path $BaseRoot "bin\llama-server.exe" }
    $modelsDir = Join-Path $BaseRoot "models"
    if (-not (Test-Path -LiteralPath $modelsDir)) {
        New-Item -ItemType Directory -Force -Path $modelsDir | Out-Null
    }

    $allFiles = Get-ChildItem -LiteralPath $modelsDir -Filter "*.gguf" -File -ErrorAction SilentlyContinue | Sort-Object Name
    $entries = @()
    $shardGroups = @{}
    foreach ($f in $allFiles) {
        if ($f.Name -match '^(.*)-(\d{5})-of-(\d{5})\.gguf$') {
            $pref = $matches[1]
            $curNum = [int]$matches[2]
            $totStr = $matches[3]
            $totNum = [int]$totStr
            $gKey = ($pref.ToLower() + "|" + $totStr)
            if (-not $shardGroups.ContainsKey($gKey)) {
                $shardGroups[$gKey] = @{
                    Prefix = $pref
                    TotStr = $totStr
                    TotNum = $totNum
                    Shards = @{}
                }
            }
            $shardGroups[$gKey].Shards[$curNum] = $f
        } else {
            $entries += [PSCustomObject]@{
                RelPath = "models\" + $f.Name
                DisplayName = $f.Name
                Files = @($f)
                TotalBytes = [int64]$f.Length
                Size = Format-FileSize $f.Length
                Kind = "单文件"
                MissingShards = @()
            }
        }
    }
    foreach ($gk in ($shardGroups.Keys | Sort-Object)) {
        $grp = $shardGroups[$gk]
        $missingShards = @()
        $totBytes = [int64]0
        $firstFile = $null
        $shardFiles = @()
        for ($si = 1; $si -le $grp.TotNum; $si++) {
            if ($grp.Shards.ContainsKey($si)) {
                $sf = $grp.Shards[$si]
                $totBytes += [int64]$sf.Length
                $shardFiles += $sf
                if (-not $firstFile) { $firstFile = $sf }
            } else {
                $missingShards += ("{0}-{1:D5}-of-{2}.gguf" -f $grp.Prefix, $si, $grp.TotStr)
            }
        }
        $entries += [PSCustomObject]@{
            RelPath = if ($firstFile) { "models\" + $firstFile.Name } else { "" }
            DisplayName = $grp.Prefix + ".gguf"
            Files = $shardFiles
            TotalBytes = $totBytes
            Size = Format-FileSize $totBytes
            Kind = ("分卷 " + $grp.TotNum + " 卷")
            MissingShards = $missingShards
        }
    }
    $entries = @($entries | Sort-Object DisplayName)

    if ($entries.Count -eq 1) {
        $sel = $entries[0]
        $check = Test-ModelEntryIntegrity -Entry $sel -VerifyHash:(-not $IsDryRun)
        if (-not $check.Ok) {
            if ($IsDryRun) {
                Write-Msg "err" ("检测到模型不完整或损坏：" + ($check.BadFiles -join ", "))
                exit 1
            }
            $repaired = Repair-OfficialModelEntry -ModelsDir $modelsDir -Entry $sel -CheckResult $check
            if (-not $repaired) {
                exit 1
            }
            if (-not $sel.RelPath -and $check.RepairPlan.Count -gt 0) {
                $sortedPlan = @($check.RepairPlan | Sort-Object { $_.File })
                $sel.RelPath = "models\" + $sortedPlan[0].File
            }
            Write-Msg "ok" ("模型已修复并校验通过：" + $sel.DisplayName)
        } else {
            $okTag = if ($check.IsCustom) { "GGUF 结构校验通过" } elseif ($IsDryRun) { "大小与文件头校验通过" } else { "SHA-256 校验通过" }
            Write-Line ("  已发现模型：" + $sel.DisplayName + "（" + $sel.Size + " · " + $sel.Kind + " · " + $okTag + "）") "DarkGray"
        }
        if ($sel.DisplayName.ToLowerInvariant() -match 'qwen2\.5-3b') {
            Write-Msg "warn" $MODEL_3B_LICENSE_NOTICE
        }
        if ($OutCfg) {
            [System.IO.File]::WriteAllLines($OutCfg, @("MODEL=" + $sel.RelPath), (Get-GbkEncoding))
        }
        exit 0
    }

    if ($entries.Count -gt 1) {
        # 列表展示前快速校验（缺分卷 + 官方精确大小 + GGUF 文件头）
        $checks = @()
        for ($i = 0; $i -lt $entries.Count; $i++) {
            $checks += (Test-ModelEntryIntegrity -Entry $entries[$i])
        }
        $anyHealthy = @($checks | Where-Object { $_.Ok }).Count -gt 0

        # 根据当前电脑配置自动推荐最适配的模型作为默认选项（7B / 3B / 1.5B 三档）
        $ramGb = Get-RamGb
        $gpu = Get-GpuInfo -BinPath $BinPath
        $recTier = Get-RecommendedModelTier -Gpu $gpu -RamGb $ramGb

        $recIdx = -1
        $healthyIndices = @()
        for ($i = 0; $i -lt $entries.Count; $i++) {
            if ($checks[$i].Ok) { $healthyIndices += $i }
        }
        if ($healthyIndices.Count -gt 0) {
            if ($recTier -eq "7b") {
                $bestB = [int64]-1
                foreach ($hi in $healthyIndices) {
                    if ([int64]$entries[$hi].TotalBytes -gt $bestB) { $bestB = [int64]$entries[$hi].TotalBytes; $recIdx = $hi }
                }
            } elseif ($recTier -eq "3b") {
                # 优先 3B 区间（文件名含 3b 或 1.5GB < size <= 3.0GB），次选 <=3.0GB 中最大，最后回退最小健康模型
                $midCands = @($healthyIndices | Where-Object {
                    ($entries[$_].DisplayName.ToLowerInvariant() -match '3b') -or
                    ($entries[$_].TotalBytes -gt [int64](1.5 * 1GB) -and $entries[$_].TotalBytes -le [int64](3.0 * 1GB))
                })
                if ($midCands.Count -gt 0) {
                    $recIdx = $midCands[0]
                } else {
                    $le3 = @($healthyIndices | Where-Object { $entries[$_].TotalBytes -le [int64](3.0 * 1GB) })
                    if ($le3.Count -gt 0) {
                        $bestB = [int64]-1
                        foreach ($hi in $le3) {
                            if ([int64]$entries[$hi].TotalBytes -gt $bestB) { $bestB = [int64]$entries[$hi].TotalBytes; $recIdx = $hi }
                        }
                    } else {
                        $bestB = [int64]::MaxValue
                        foreach ($hi in $healthyIndices) {
                            if ([int64]$entries[$hi].TotalBytes -lt $bestB) { $bestB = [int64]$entries[$hi].TotalBytes; $recIdx = $hi }
                        }
                    }
                }
            } else {
                $bestB = [int64]::MaxValue
                foreach ($hi in $healthyIndices) {
                    if ([int64]$entries[$hi].TotalBytes -lt $bestB) { $bestB = [int64]$entries[$hi].TotalBytes; $recIdx = $hi }
                }
            }
        }
        if ($recIdx -lt 0) { $recIdx = 0 }

        $subInfo = if ($gpu.DevLabel) {
            $tierTxt = if ($gpu.DevTier -eq 2) { "独显" } else { "核显/其他" }
            $vTxt = if ($gpu.Vram -gt 0) { "$($gpu.Vram) MB" } else { "显存未知" }
            "本机配置：$($gpu.DevLabel) [$tierTxt · $vTxt]  |  内存 $ramGb GB  |  推荐档位：$recTier"
        } else {
            "本机配置：未检测到独显（纯 CPU 模式）  |  内存 $ramGb GB  |  推荐档位：$recTier"
        }
        $headers = @(
            @{ Label = "模型名称"; Width = 34; Align = "left" },
            @{ Label = "总大小"; Width = 10; Align = "right" },
            @{ Label = "格式"; Width = 9; Align = "left" }
        )
        $menuItems = @()
        for ($i = 0; $i -lt $entries.Count; $i++) {
            $e = $entries[$i]
            $ck = $checks[$i]
            $lowName = $e.DisplayName.ToLowerInvariant()
            $suitNote = ""
            if ($lowName -match 'qwen2\.5-7b') {
                $suitNote = "主力档，建议 8GB 显存独显或 16GB 内存，正确率最高"
            } elseif ($lowName -match 'qwen2\.5-3b') {
                $suitNote = "均衡档，8GB 内存或核显优先推荐，正确率明显好于 1.5B（非商用研究许可）"
            } elseif ($lowName -match 'qwen2\.5-1\.5b') {
                $suitNote = "保底档，4GB 内存、纯 CPU 即可运行，老办公本可用"
            }
            $badge = if ($ck.Status -eq "incomplete") {
                if ($ck.Repairable) { "[缺分卷·可修复]" } else { "[缺分卷!]" }
            } elseif (-not $ck.Ok) {
                if ($ck.Repairable) { "[已损坏·可修复]" } else { "[已损坏!]" }
            } elseif ($i -eq $recIdx) {
                "[推荐]"
            } else {
                ""
            }
            $isDisabled = (-not $ck.Ok) -and ($anyHealthy -or -not $ck.Repairable)
            if ($ck.Status -ne "ok" -and $ck.Repairable -and -not $anyHealthy) {
                $isDisabled = $false
            }
            $col = if (-not $ck.Ok) { "Yellow" } elseif ($i -eq $recIdx) { "Green" } else { "White" }
            $menuItems += @{
                Cells = @($e.DisplayName, $e.Size, $e.Kind)
                Badge = $badge
                Note = $suitNote
                Disabled = $isDisabled
                Color = $col
                Summary = "$($e.DisplayName) ($($e.Size) · $($e.Kind))"
            }
        }
        if ($IsDryRun) {
            Write-Host ""
            Write-Line ("  检测到多个本地模型，已按当前电脑配置标出推荐项：") "White"
            Write-Line ("  " + $subInfo) "DarkGray"
            Write-Line ("-" * 72) "Cyan"
            $hdr = "  " + (Format-PadRightWidth "选择" 6)
            foreach ($h in $headers) {
                $hdr += $(if ($h.Align -eq "right") { Format-PadLeftWidth $h.Label $h.Width } else { Format-PadRightWidth $h.Label $h.Width }) + "  "
            }
            Write-Line $hdr "DarkGray"
            for ($i = 0; $i -lt $menuItems.Count; $i++) {
                $mi = $menuItems[$i]
                $mk = if ($i -eq $recIdx) { "> (*) " } else { "  ( ) " }
                $row = "  " + $mk + (Format-PadRightWidth $mi.Cells[0] 34) + "  " + (Format-PadLeftWidth $mi.Cells[1] 10) + "  " + (Format-PadRightWidth $mi.Cells[2] 9) + "  " + $mi.Badge
                Write-Line $row $mi.Color
                if ($mi.Note) { Write-Line ("        " + $mi.Note) "DarkGray" }
            }
            Write-Line ("-" * 72) "Cyan"
            Write-Line ("  [DryRun] 默认推荐第 " + ($recIdx + 1) + " 项：" + $entries[$recIdx].DisplayName) "DarkGray"
            exit 0
        }
        $pickIdx = Invoke-TuiSelect -Title "检测到多个本地模型，请选择本次启动使用的模型：" -SubTitle $subInfo -Headers $headers -Items $menuItems -DefaultIndex $recIdx -ConfirmLabel "使用所选模型" -CancelLabel "取消启动"
        if ($pickIdx -lt 0) {
            Write-Msg "warn" "已取消启动。"
            exit 1
        }
        $sel = $entries[$pickIdx]
        $finalCheck = Test-ModelEntryIntegrity -Entry $sel -VerifyHash
        if (-not $finalCheck.Ok) {
            $repaired = Repair-OfficialModelEntry -ModelsDir $modelsDir -Entry $sel -CheckResult $finalCheck
            if (-not $repaired) {
                exit 1
            }
            if (-not $sel.RelPath -and $finalCheck.RepairPlan.Count -gt 0) {
                $sortedPlan = @($finalCheck.RepairPlan | Sort-Object { $_.File })
                $sel.RelPath = "models\" + $sortedPlan[0].File
            }
            Write-Msg "ok" ("模型已修复并校验通过：" + $sel.DisplayName)
        }
        if ($sel.DisplayName.ToLowerInvariant() -match 'qwen2\.5-3b') {
            Write-Msg "warn" $MODEL_3B_LICENSE_NOTICE
        }
        if ($OutCfg) {
            [System.IO.File]::WriteAllLines($OutCfg, @("MODEL=" + $sel.RelPath), (Get-GbkEncoding))
        }
        exit 0
    }

    # models\ 为空 -> 扫描电脑配置 -> 智能推荐（7B / 3B / 1.5B 三档）-> 国内魔搭直连下载
    $ramGb = Get-RamGb
    $gpu = Get-GpuInfo -BinPath $BinPath

    $recTier = Get-RecommendedModelTier -Gpu $gpu -RamGb $ramGb
    $recChoice = if ($recTier -eq "7b") { 1 } elseif ($recTier -eq "3b") { 2 } else { 3 }

    Write-Host ""
    Write-Line ("-" * 72) "Yellow"
    Write-Msg "warn" "models\ 目录里还没有本地大模型（.gguf），为你检测了电脑配置："
    if ($gpu.DevLabel) {
        $tierTxt = if ($gpu.DevTier -eq 2) { "独显" } else { "核显/其他" }
        $vTxt = ""
        if ($gpu.Vram -gt 0) { $vTxt = "总显存 " + $gpu.Vram + " MB" }
        if ($gpu.VramFree -gt 0) {
            if ($vTxt) { $vTxt += " / 空闲 " + $gpu.VramFree + " MB" } else { $vTxt = "空闲 " + $gpu.VramFree + " MB" }
        }
        $gpuLine = if ($vTxt) { "$($gpu.DevLabel) [$tierTxt · $vTxt]" } else { "$($gpu.DevLabel) [$tierTxt]" }
        Write-Line ("    显卡：" + $gpuLine) "White"
    } else {
        Write-Line "    显卡：未检测到支持 Vulkan 的显卡（纯 CPU 模式）" "White"
    }
    if ($ramGb -gt 0) {
        Write-Line ("    内存：" + $ramGb + " GB") "White"
    }
    $dlItems = @(
        @{
            Label = "Qwen2.5-7B-Instruct (Q4_K_M · 约 4.4 GB · 2 分卷)"
            Badge = if ($recChoice -eq 1) { "[推荐]" } else { "" }
            Note = "主力档，建议 8GB 显存独显或 16GB 内存，正确率最高"
            Color = if ($recChoice -eq 1) { "Green" } else { "White" }
            Choice = "1"
        },
        @{
            Label = "Qwen2.5-3B-Instruct (Q4_K_M · 约 1.9 GB · 单文件 · 非商用研究许可)"
            Badge = if ($recChoice -eq 2) { "[推荐]" } else { "" }
            Note = "均衡档，8GB 内存或核显优先推荐，正确率明显好于 1.5B（非商用研究许可，仅供学习研究）"
            Color = if ($recChoice -eq 2) { "Green" } else { "White" }
            Choice = "2"
        },
        @{
            Label = "Qwen2.5-1.5B-Instruct (Q4_K_M · 约 1.0 GB · 单文件)"
            Badge = if ($recChoice -eq 3) { "[推荐]" } else { "" }
            Note = "保底档，4GB 内存、纯 CPU 即可运行，老办公本可用"
            Color = if ($recChoice -eq 3) { "Green" } else { "White" }
            Choice = "3"
        },
        @{
            Label = "同时下载 7B + 1.5B（共约 5.4 GB · Apache 2.0）"
            Badge = ""
            Note = "同时保留主力档与保底档，方便在不同配置电脑上切换"
            Color = "White"
            Choice = "4"
        },
        @{
            Label = "打开魔搭网页手动下载（下载后放到 models\ 目录）"
            Badge = ""
            Note = ""
            Color = "White"
            Choice = "5"
        },
        @{
            Label = "退出启动"
            Badge = ""
            Note = ""
            Color = "DarkGray"
            Choice = "0"
        }
    )

    if ($IsDryRun) {
        Write-Line ("-" * 72) "Cyan"
        Write-Line "  请选择要下载的模型（优先走国内魔搭直连，支持断点续传）：" "White"
        for ($i = 0; $i -lt $dlItems.Count; $i++) {
            $di = $dlItems[$i]
            $tag = if ($di.Badge) { " " + $di.Badge } else { "" }
            $mk = if (($i + 1) -eq $recChoice) { "> (*) " } else { "  ( ) " }
            Write-Line ("  " + $mk + $di.Label + $tag) $di.Color
            if ($di.Note) { Write-Line ("        " + $di.Note) "DarkGray" }
        }
        Write-Line ("-" * 72) "Cyan"
        Write-Msg "info" ("推荐选项：[$recChoice]（档位：$recTier）")
        Write-Line "  [DryRun] 7B 国内直连源：https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/master/qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf" "DarkGray"
        Write-Line ("  [DryRun] 7B 分卷 1/2 SHA-256：" + $MODEL_SHA256_MAP["qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf"]) "DarkGray"
        Write-Line ("  [DryRun] 7B 分卷 2/2 SHA-256：" + $MODEL_SHA256_MAP["qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf"]) "DarkGray"
        Write-Line "  [DryRun] 3B 国内直连源：https://modelscope.cn/models/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/master/qwen2.5-3b-instruct-q4_k_m.gguf" "DarkGray"
        Write-Line ("  [DryRun] 3B 单文件 SHA-256：" + $MODEL_SHA256_MAP["qwen2.5-3b-instruct-q4_k_m.gguf"]) "DarkGray"
        Write-Line "  [DryRun] 1.5B 国内直连源：https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/qwen2.5-1.5b-instruct-q4_k_m.gguf" "DarkGray"
        Write-Line ("  [DryRun] 1.5B 单文件 SHA-256：" + $MODEL_SHA256_MAP["qwen2.5-1.5b-instruct-q4_k_m.gguf"]) "DarkGray"
        exit 0
    }

    $selIdx = Invoke-TuiSelect -Title "请选择要下载的模型（优先走国内魔搭直连，支持断点续传）：" -Items $dlItems -DefaultIndex ($recChoice - 1) -ConfirmLabel "确认选择" -CancelLabel "退出"
    $choice = if ($selIdx -lt 0) { "0" } else { $dlItems[$selIdx].Choice }

    if ($choice -eq "0") {
        Write-Msg "info" "已取消启动。"
        exit 1
    }
    if ($choice -eq "5") {
        $pageUrl = if ($recTier -eq "7b") {
            "https://modelscope.cn/models/Qwen/Qwen2.5-7B-Instruct-GGUF/files"
        } elseif ($recTier -eq "3b") {
            "https://modelscope.cn/models/Qwen/Qwen2.5-3B-Instruct-GGUF/files"
        } else {
            "https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/files"
        }
        Write-Msg "info" ("正在打开浏览器：" + $pageUrl)
        Write-Line "  请下载所有 q4_k_m 对应的 .gguf 文件（分卷模型需把全部分卷一起放入），" "Gray"
        Write-Line ("  放进 " + $modelsDir + " 后再重新双击 LoreBox_启动.bat。") "Gray"
        Start-Process $pageUrl | Out-Null
        exit 1
    }

    $planFiles = @()
    $targetEntry = ""
    if ($choice -eq "1") {
        $planFiles = @(
            @{
                Label = "7B 分卷 1/2"
                File = "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf"
                Repo = "Qwen2.5-7B-Instruct-GGUF"
            },
            @{
                Label = "7B 分卷 2/2"
                File = "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf"
                Repo = "Qwen2.5-7B-Instruct-GGUF"
            }
        )
        $targetEntry = "models\qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf"
    } elseif ($choice -eq "2") {
        Write-Msg "warn" $MODEL_3B_LICENSE_NOTICE
        $planFiles = @(
            @{
                Label = "3B 单文件"
                File = "qwen2.5-3b-instruct-q4_k_m.gguf"
                Repo = "Qwen2.5-3B-Instruct-GGUF"
            }
        )
        $targetEntry = "models\qwen2.5-3b-instruct-q4_k_m.gguf"
    } elseif ($choice -eq "3") {
        $planFiles = @(
            @{
                Label = "1.5B 单文件"
                File = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
                Repo = "Qwen2.5-1.5B-Instruct-GGUF"
            }
        )
        $targetEntry = "models\qwen2.5-1.5b-instruct-q4_k_m.gguf"
    } elseif ($choice -eq "4") {
        $planFiles = @(
            @{
                Label = "7B 分卷 1/2"
                File = "qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf"
                Repo = "Qwen2.5-7B-Instruct-GGUF"
            },
            @{
                Label = "7B 分卷 2/2"
                File = "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf"
                Repo = "Qwen2.5-7B-Instruct-GGUF"
            },
            @{
                Label = "1.5B 单文件"
                File = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
                Repo = "Qwen2.5-1.5B-Instruct-GGUF"
            }
        )
        $targetEntry = if ($recTier -eq "7b") {
            "models\qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf"
        } else {
            "models\qwen2.5-1.5b-instruct-q4_k_m.gguf"
        }
    } else {
        Write-Msg "err" ("无效选项：" + $choice)
        exit 1
    }

    Write-Host ""
    Write-Msg "step" "开始自动下载模型（中断后重新运行会自动断点续传）..."
    if (-not (Invoke-DownloadPlanFiles -ModelsDir $modelsDir -PlanFiles $planFiles)) {
        exit 1
    }

    if ($OutCfg) {
        [System.IO.File]::WriteAllLines($OutCfg, @("MODEL=" + $targetEntry), (Get-GbkEncoding))
    }
    exit 0
}

function Invoke-PickSource {
    param([string]$OutCfg)
    $items = @(
        @{
            Label = "选择文档文件夹（批量导入目录内全部文档）"
            Note = "支持自动递归扫描 .md / .txt / .docx / .pdf / .html"
            Color = "Green"
            Mode = "folder"
        },
        @{
            Label = "选择单个文档文件"
            Note = "支持 .md / .markdown / .txt / .docx / .pdf / .html / .htm"
            Color = "White"
            Mode = "file"
        },
        @{
            Label = "取消导入"
            Note = ""
            Color = "DarkGray"
            Mode = "cancel"
        }
    )
    $idx = Invoke-TuiSelect -Title "请选择导入方式（也可直接将文件/文件夹拖放到本脚本图标上）：" -Items $items -DefaultIndex 0 -ConfirmLabel "确认" -CancelLabel "取消"
    if ($idx -lt 0 -or $items[$idx].Mode -eq "cancel") {
        exit 2
    }
    $picked = $null
    $mode = $items[$idx].Mode
    if ($mode -eq "folder") {
        try {
            Initialize-LoreBoxNative
            $picked = [LoreBoxFolderDialog]::PickFolder("选择要导入为知匣知识库的文档文件夹")
        } catch {
            Add-Type -AssemblyName System.Windows.Forms
            $f = New-Object System.Windows.Forms.Form
            $f.TopMost = $true
            $d = New-Object System.Windows.Forms.FolderBrowserDialog
            $d.Description = "选择要导入为知匣知识库的文档文件夹 (.md/.txt/.docx/.pdf/.html)"
            if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) {
                $picked = $d.SelectedPath
            }
            $f.Dispose()
        }
    } else {
        Add-Type -AssemblyName System.Windows.Forms
        $f = New-Object System.Windows.Forms.Form
        $f.TopMost = $true
        $dlg = New-Object System.Windows.Forms.OpenFileDialog
        $dlg.Title = "选择要导入为知匣知识库的文档文件"
        $dlg.Filter = "支持文档 (*.md;*.markdown;*.txt;*.docx;*.pdf;*.html;*.htm)|*.md;*.markdown;*.txt;*.docx;*.pdf;*.html;*.htm|所有文件 (*.*)|*.*"
        if ($dlg.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) {
            $picked = $dlg.FileName
        }
        $f.Dispose()
    }
    if (-not $picked) {
        exit 2
    }
    if ($OutCfg) {
        [System.IO.File]::WriteAllLines($OutCfg, @("TARGET=" + $picked), (Get-GbkEncoding))
    } else {
        Write-Output ("TARGET=" + $picked)
    }
    exit 0
}

function Invoke-PromptName {
    param([string]$DefName, [string]$SrcPath, [string]$OutCfg)
    $sep = "-" * 72
    Write-Host ""
    Write-Line $sep "Cyan"
    if ($SrcPath) {
        Write-Host ("  " + (Format-PadRightWidth "已选来源：" 12)) -ForegroundColor DarkGray -NoNewline
        Write-Host $SrcPath -ForegroundColor White
    }
    Write-Host ("  " + (Format-PadRightWidth "默认名称：" 12)) -ForegroundColor DarkGray -NoNewline
    Write-Host $DefName -ForegroundColor Green
    Write-Line $sep "Cyan"
    $raw = Read-Host "  请输入知识库名称 [直接回车使用默认名]"
    $finalName = if ($raw -and $raw.Trim()) { $raw.Trim() } else { $DefName }
    if ($OutCfg) {
        [System.IO.File]::WriteAllLines($OutCfg, @("PACK_NAME=" + $finalName), (Get-GbkEncoding))
    } else {
        Write-Output ("PACK_NAME=" + $finalName)
    }
    exit 0
}

function Invoke-ShowSummary {
    $sep = "-" * 72
    $tierTag = ""
    if ($DevTier -eq "2") { $tierTag = "[独显] " }
    elseif ($DevTier -eq "1") { $tierTag = "[核显/其他] " }

    $vramInfo = ""
    if ($Vram) { $vramInfo = "总显存 $Vram MB" }
    if ($VramFree) {
        if ($vramInfo) { $vramInfo += " / 空闲 $VramFree MB" } else { $vramInfo = "空闲 $VramFree MB" }
    } elseif ($EffFree) {
        if ($vramInfo) { $vramInfo += " / 估算空闲 $EffFree MB" }
    }

    $modelLine = if ($ModelMb -and $ModelLayers) { "$Model  [约 $ModelMb MB / $ModelLayers 层]" } else { $Model }
    $gpuLine = if ($DevName) {
        if ($vramInfo) { "$DevName - $tierTag$DevLabel  [$vramInfo]" } else { "$DevName - $tierTag$DevLabel" }
    } else {
        "纯 CPU 模式"
    }

    Write-Host ""
    Write-Line $sep "Cyan"
    Write-Line "  启动配置摘要" "White"
    Write-Line $sep "DarkGray"
    Write-Host ("  " + (Format-PadRightWidth "模型：" 8)) -ForegroundColor DarkGray -NoNewline
    Write-Host $modelLine -ForegroundColor White
    Write-Host ("  " + (Format-PadRightWidth "选卡：" 8)) -ForegroundColor DarkGray -NoNewline
    Write-Host $gpuLine -ForegroundColor White
    Write-Host ("  " + (Format-PadRightWidth "加速：" 8)) -ForegroundColor DarkGray -NoNewline
    Write-Host $GpuDesc -ForegroundColor Cyan
    Write-Host ("  " + (Format-PadRightWidth "参数：" 8)) -ForegroundColor DarkGray -NoNewline
    Write-Host ("-ngl $Ngl  -c $Ctx  -np 1  -ctk q8_0  -ctv q8_0  -fa auto " + $DevArg).Trim() -ForegroundColor DarkGray
    Write-Host ("  " + (Format-PadRightWidth "地址：" 8)) -ForegroundColor DarkGray -NoNewline
    Write-Host "$Url  [纯离线本机回环]" -ForegroundColor Green
    Write-Line $sep "Cyan"
}

function Compare-SemVer {
    param([string]$RemoteVer, [string]$LocalVer)
    if (-not $RemoteVer -or -not $LocalVer) { return $false }
    $rClean = ($RemoteVer.Trim() -replace '^[vV]', '') -replace '-.*$', ''
    $lClean = ($LocalVer.Trim() -replace '^[vV]', '') -replace '-.*$', ''
    if (-not ($rClean -match '^\d+(\.\d+){0,2}$') -or -not ($lClean -match '^\d+(\.\d+){0,2}$')) {
        return $false
    }
    $rParts = @($rClean.Split('.') | ForEach-Object { [int]$_ })
    $lParts = @($lClean.Split('.') | ForEach-Object { [int]$_ })
    while ($rParts.Count -lt 3) { $rParts += 0 }
    while ($lParts.Count -lt 3) { $lParts += 0 }
    for ($i = 0; $i -lt 3; $i++) {
        if ($rParts[$i] -gt $lParts[$i]) { return $true }
        if ($rParts[$i] -lt $lParts[$i]) { return $false }
    }
    return $false
}

function Invoke-CheckUpdate {
    param([string]$LocalVer = "", [string]$OverrideTag = "")
    if (-not $LocalVer) { $LocalVer = $LOREBOX_VERSION }
    try {
        $tag = ""
        if ($OverrideTag) {
            $tag = $OverrideTag.Trim()
        } else {
            $apiUrl = "https://api.github.com/repos/$LOREBOX_REPO/releases/latest"
            $raw = & curl.exe -fsSL --connect-timeout 2 --max-time 3 -H "Accept: application/vnd.github+json" -H "User-Agent: LoreBox-RAG" $apiUrl 2>$null
            if ($LASTEXITCODE -ne 0 -or -not $raw) {
                exit 0
            }
            $jsonStr = if ($raw -is [array]) { $raw -join "`n" } else { [string]$raw }
            $obj = $jsonStr | ConvertFrom-Json
            if ($obj -and $obj.tag_name) {
                $tag = [string]$obj.tag_name
            }
        }
        if ($tag -and (Compare-SemVer -RemoteVer $tag -LocalVer $LocalVer)) {
            $displayTag = if ($tag -match '^[vV]') { $tag } else { "v" + $tag }
            Write-Msg "warn" ("有新版本 " + $displayTag + "，可前往 GitHub 下载：" + $LOREBOX_RELEASES_URL)
        }
    } catch {
        # 断网、超时、限流或解析失败一律静默跳过，绝不阻塞或报错
    }
    exit 0
}

function Invoke-ShowReady {
    param(
        [string]$BaseRoot,
        [string]$ModelArg,
        [string]$ModeArg,
        [string]$PortArg,
        [string]$UrlArg
    )
    if (-not $BaseRoot) { $BaseRoot = (Get-Location).Path }

    # 组件状态（复用 Test-RuntimeStatus 快速校验核心文件与精确字节数）
    $rt = Test-RuntimeStatus -BaseRoot $BaseRoot
    $compTxt = if ($rt.BadCount -eq 0) { "完整" } else { "缺/异常 $($rt.BadCount) 项" }

    # 模型状态
    $modelName = if ($ModelArg) { [System.IO.Path]::GetFileName($ModelArg) } else { "未指定" }
    $modelTxt = if ($ModeArg) { "$modelName ($ModeArg)" } else { $modelName }

    # 知识库状态
    $kbCount = 0
    $idxLocal = Join-Path $BaseRoot "web\knowledges_index.local.json"
    $idxTrack = Join-Path $BaseRoot "web\knowledges_index.json"
    $idxPath = if (Test-Path -LiteralPath $idxLocal) { $idxLocal } elseif (Test-Path -LiteralPath $idxTrack) { $idxTrack } else { "" }
    if ($idxPath) {
        try {
            $idxObj = [System.IO.File]::ReadAllText($idxPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($idxObj -and $idxObj.packs) {
                $kbCount = @($idxObj.packs).Count
            }
        } catch {}
    }
    $kbTxt = if ($kbCount -gt 0) { "$kbCount 个" } else { "0 个(纯对话)" }

    # 端口状态
    $portTxt = if ($PortArg -and $UrlArg) { "$PortArg ($UrlArg)" } elseif ($UrlArg) { $UrlArg } else { $PortArg }

    Write-Line ("[就绪] 组件: " + $compTxt + " | 模型: " + $modelTxt + " | 知识库: " + $kbTxt + " | 端口: " + $portTxt) "Green"
}

switch ($Action.ToLower()) {
    "banner" { Write-Banner -BannerTitle $Title -BannerSub $Subtitle }
    "msg" { Write-Msg -MsgKind $Kind -MsgText $Text }
    "sync-kb" { Invoke-SyncKb -BaseRoot $Root }
    "ensure-runtime" { Invoke-EnsureRuntime -BaseRoot $Root -IsDryRun:$DryRun }
    "detect-hw" { Invoke-DetectHw -BaseRoot $Root -BinPath $Bin -MPath $ModelPath -OutCfg $OutFile }
    "select-or-download-model" { Invoke-SelectOrDownloadModel -BaseRoot $Root -BinPath $Bin -OutCfg $OutFile -IsDryRun:$DryRun }
    "show-summary" { Invoke-ShowSummary }
    "show-ready" { Invoke-ShowReady -BaseRoot $Root -ModelArg $Model -ModeArg $RunMode -PortArg $Port -UrlArg $Url }
    "check-update" { Invoke-CheckUpdate -LocalVer $CurrentVersion -OverrideTag $MockTag }
    "confirm" {
        $ok = Invoke-TuiConfirm -Prompt $Title -YesText $YesLabel -NoText $NoLabel -DefaultToNo:$DefaultNo
        if ($ok) { exit 0 } else { exit 1 }
    }
    "pick-source" { Invoke-PickSource -OutCfg $OutFile }
    "prompt-name" { Invoke-PromptName -DefName $DefaultName -SrcPath $SourcePath -OutCfg $OutFile }
    default {
        Write-Msg "err" ("未知操作：" + $Action)
        exit 1
    }
}
