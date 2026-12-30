// Windows helper for Link our PAIN. Compiled at runtime by win-helper.ps1 (C# 5).
// Everything it changes is restored when stdin closes.
using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

public static class PainHelper
{
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    struct DEVMODE
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
        public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra;
        public int dmFields, dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
        public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
        public short dmLogPixels;
        public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
        public int dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MAGCOLOREFFECT { [MarshalAs(UnmanagedType.ByValArray, SizeConst = 25)] public float[] transform; }

    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool SwapMouseButton(bool swap);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref int c, uint d);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SystemParametersInfoPtr(uint a, uint b, IntPtr c, uint d);
    [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, UIntPtr e);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr e);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern bool EnumDisplaySettings(string dev, int mode, ref DEVMODE dm);
    [DllImport("user32.dll", CharSet = CharSet.Ansi)] static extern int ChangeDisplaySettings(ref DEVMODE dm, int flags);
    [DllImport("Magnification.dll")] static extern bool MagInitialize();
    [DllImport("Magnification.dll")] static extern bool MagUninitialize();
    [DllImport("Magnification.dll")] static extern bool MagSetFullscreenColorEffect(ref MAGCOLOREFFECT fx);

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int NotImpl1();
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev);
    }
    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    }
    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        int f(); int g(); int h(); int i();
        [PreserveSig] int SetMasterVolumeLevelScalar(float v, Guid ctx);
        int j();
        [PreserveSig] int GetMasterVolumeLevelScalar(out float v);
        int k(); int l(); int m(); int n();
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid ctx);
        [PreserveSig] int GetMute(out bool mute);
    }

    static readonly object OutLock = new object();
    static readonly object PosLock = new object();
    static volatile float sx = 1, sy = 1;
    static volatile bool lag, keys, running = true;
    static int lx, ly;
    static float fx, fy;
    static readonly float[,] queue = new float[22, 2];
    static int qi;

    static bool swapped, origSwap, rotated, speedChanged, volChanged, muteChanged, capsToggled, magOn;
    static int origSpeed;
    static float origVol;
    static bool origMute;
    static DEVMODE origMode;

    static void Out(string s) { lock (OutLock) { Console.Out.WriteLine(s); Console.Out.Flush(); } }

    static IAudioEndpointVolume Audio()
    {
        var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        IMMDevice dev;
        if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0) return null;
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return null;
        return (IAudioEndpointVolume)o;
    }

    static void Warp(int x, int y)
    {
        lock (PosLock)
        {
            SetCursorPos(x, y);
            POINT p; GetCursorPos(out p);
            lx = p.X; ly = p.Y; fx = p.X; fy = p.Y;
        }
    }

    static void Loop()
    {
        bool[] down = new bool[256];
        while (running)
        {
            if (sx != 1 || sy != 1 || lag)
            {
                lock (PosLock)
                {
                    POINT p; GetCursorPos(out p);
                    float dx = (p.X - lx) * sx, dy = (p.Y - ly) * sy;
                    if (lag)
                    {
                        float ox = queue[qi, 0], oy = queue[qi, 1];
                        queue[qi, 0] = dx; queue[qi, 1] = dy;
                        qi = (qi + 1) % 22;
                        dx = ox; dy = oy;
                    }
                    if (dx != 0 || dy != 0 || p.X != lx || p.Y != ly)
                    {
                        int minX = GetSystemMetrics(76), minY = GetSystemMetrics(77);
                        int maxX = minX + GetSystemMetrics(78) - 1, maxY = minY + GetSystemMetrics(79) - 1;
                        fx = Math.Max(minX, Math.Min(maxX, fx + dx));
                        fy = Math.Max(minY, Math.Min(maxY, fy + dy));
                        SetCursorPos((int)Math.Round(fx), (int)Math.Round(fy));
                        GetCursorPos(out p);
                        lx = p.X; ly = p.Y;
                    }
                }
            }
            if (keys)
            {
                // Only reports that some key was pressed, never which one.
                bool hit = false;
                for (int vk = 8; vk < 255; vk++)
                {
                    bool d = (GetAsyncKeyState(vk) & 0x8000) != 0;
                    if (d && !down[vk]) hit = true;
                    down[vk] = d;
                }
                if (hit) Out("!key");
            }
            Thread.Sleep(8);
        }
    }

    static void TapCaps()
    {
        keybd_event(0x14, 0x45, 1, UIntPtr.Zero);
        keybd_event(0x14, 0x45, 3, UIntPtr.Zero);
        Thread.Sleep(30);
    }

    static DEVMODE NewMode()
    {
        DEVMODE dm = new DEVMODE();
        dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
        return dm;
    }

    static bool Rotate(int turns)
    {
        DEVMODE dm = NewMode();
        if (!EnumDisplaySettings(null, -1, ref dm)) return false;
        if (!rotated) origMode = dm;
        int target = (origMode.dmDisplayOrientation + turns) % 4;
        if ((target + dm.dmDisplayOrientation) % 2 == 1)
        {
            int t = dm.dmPelsWidth; dm.dmPelsWidth = dm.dmPelsHeight; dm.dmPelsHeight = t;
        }
        dm.dmDisplayOrientation = target;
        dm.dmFields = 0x80 | 0x80000 | 0x100000;
        if (ChangeDisplaySettings(ref dm, 0) != 0) return false;
        rotated = true;
        return true;
    }

    static void Unrotate()
    {
        if (!rotated) return;
        DEVMODE dm = origMode;
        dm.dmFields = 0x80 | 0x80000 | 0x100000;
        ChangeDisplaySettings(ref dm, 0);
        rotated = false;
    }

    static bool Color(float[] m)
    {
        if (!magOn) { if (!MagInitialize()) return false; magOn = true; }
        MAGCOLOREFFECT e = new MAGCOLOREFFECT();
        e.transform = m;
        return MagSetFullscreenColorEffect(ref e);
    }

    static void Uncolor()
    {
        if (!magOn) return;
        float[] m = new float[25];
        for (int i = 0; i < 5; i++) m[i * 6] = 1;
        Color(m);
        MagUninitialize();
        magOn = false;
    }

    static void SetTransform(float x, float y, bool l)
    {
        lock (PosLock)
        {
            POINT p; GetCursorPos(out p);
            lx = p.X; ly = p.Y; fx = p.X; fy = p.Y;
            Array.Clear(queue, 0, queue.Length);
            sx = x; sy = y; lag = l;
        }
    }

    static string Handle(string[] a)
    {
        var ci = CultureInfo.InvariantCulture;
        switch (a[0])
        {
            case "pos": { POINT p; GetCursorPos(out p); return p.X + " " + p.Y; }
            case "warp": Warp(int.Parse(a[1], ci), int.Parse(a[2], ci)); return "ok";
            case "transform": SetTransform(float.Parse(a[1], ci), float.Parse(a[2], ci), a[3] == "1"); return "ok";
            case "wheel": mouse_event(0x0800, 0, 0, int.Parse(a[1], ci) * 120, UIntPtr.Zero); return "ok";
            case "rclick":
                {
                    bool sw = GetSystemMetrics(23) != 0;
                    mouse_event(sw ? 0x02u : 0x08u, 0, 0, 0, UIntPtr.Zero);
                    mouse_event(sw ? 0x04u : 0x10u, 0, 0, 0, UIntPtr.Zero);
                    return "ok";
                }
            case "swap":
                if (!swapped) { origSwap = GetSystemMetrics(23) != 0; swapped = true; }
                SwapMouseButton(!origSwap); return "ok";
            case "unswap": Unswap(); return "ok";
            case "speed":
                {
                    if (!speedChanged) { SystemParametersInfo(0x70, 0, ref origSpeed, 0); speedChanged = true; }
                    int v = (int)Math.Round(origSpeed * float.Parse(a[1], ci));
                    v = Math.Max(1, Math.Min(20, v));
                    return SystemParametersInfoPtr(0x71, 0, new IntPtr(v), 0) ? "ok" : "fail";
                }
            case "unspeed": Unspeed(); return "ok";
            case "caps":
                TapCaps(); capsToggled = !capsToggled; return "ok";
            case "uncaps": Uncaps(); return "ok";
            case "keys": keys = a[1] == "1"; return "ok";
            case "rotate": return Rotate(int.Parse(a[1], ci)) ? "ok" : "fail";
            case "unrotate": Unrotate(); return "ok";
            case "color":
                {
                    float[] m = new float[25];
                    for (int i = 0; i < 25; i++) m[i] = float.Parse(a[i + 1], ci);
                    return Color(m) ? "ok" : "fail";
                }
            case "uncolor": Uncolor(); return "ok";
            case "getvol":
                {
                    var au = Audio(); if (au == null) return "fail";
                    float v; bool mu; au.GetMasterVolumeLevelScalar(out v); au.GetMute(out mu);
                    return ((int)Math.Round(v * 100)).ToString(ci) + " " + (mu ? "1" : "0");
                }
            case "vol":
                {
                    var au = Audio(); if (au == null) return "fail";
                    if (!volChanged) { au.GetMasterVolumeLevelScalar(out origVol); volChanged = true; }
                    au.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, int.Parse(a[1], ci))) / 100f, Guid.Empty);
                    return "ok";
                }
            case "unvol": Unvol(); return "ok";
            case "mute":
                {
                    var au = Audio(); if (au == null) return "fail";
                    if (!muteChanged) { au.GetMute(out origMute); muteChanged = true; }
                    au.SetMute(true, Guid.Empty); return "ok";
                }
            case "unmute": Unmute(); return "ok";
            case "restore": Restore(); return "ok";
        }
        return "fail";
    }

    static void Unswap() { if (swapped) { SwapMouseButton(origSwap); swapped = false; } }
    static void Unspeed() { if (speedChanged) { SystemParametersInfoPtr(0x71, 0, new IntPtr(origSpeed), 0); speedChanged = false; } }
    static void Uncaps() { if (capsToggled) { TapCaps(); capsToggled = false; } }
    static void Unvol() { if (volChanged) { var au = Audio(); if (au != null) au.SetMasterVolumeLevelScalar(origVol, Guid.Empty); volChanged = false; } }
    static void Unmute() { if (muteChanged) { var au = Audio(); if (au != null) au.SetMute(origMute, Guid.Empty); muteChanged = false; } }

    static void Try(ThreadStart s) { try { s(); } catch (Exception) { } }

    static void Restore()
    {
        keys = false;
        SetTransform(1, 1, false);
        Try(Unswap); Try(Unspeed); Try(Uncaps); Try(Unrotate); Try(Uncolor); Try(Unvol); Try(Unmute);
    }

    public static void Run()
    {
        SetProcessDPIAware();
        var t = new Thread(Loop); t.IsBackground = true; t.Start();
        Out("ready");
        try
        {
            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                string[] parts = line.Trim().Split(' ');
                if (parts.Length < 2) continue;
                string[] args = new string[parts.Length - 1];
                Array.Copy(parts, 1, args, 0, args.Length);
                string res;
                try { res = Handle(args); } catch (Exception) { res = "fail"; }
                Out(parts[0] + " " + res);
            }
        }
        finally
        {
            running = false;
            Restore();
        }
    }
}
