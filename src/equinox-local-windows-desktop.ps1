param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('AppList','AppLaunch','AppOpen','AppQuit','AppRelaunch','AppFocus','WindowFocus','WindowClose','WindowMinimize','WindowRestore','WindowMaximize','WindowMove','WindowResize','WindowSetBounds','WindowCapture')]
  [string]$Mode,
  [string]$Name = '',
  [int]$TargetPid = 0,
  [string]$Hwnd = '',
  [switch]$Force,
  [int]$X = 0,
  [int]$Y = 0,
  [int]$Width = 0,
  [int]$Height = 0,
  [string]$OutputDirectory = '',
  [ValidateRange(1,10)][int]$DurationSeconds = 3,
  [ValidateRange(1,15)][int]$SampleFps = 10,
  [ValidateRange(320,1440)][int]$ResolutionCap = 960,
  [ValidateRange(2,12)][int]$MaxFrames = 8,
  [ValidateRange(0,100)][int]$ThresholdPercent = 1,
  [switch]$CaptureForeground
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# Simple app lifecycle modes do not touch HWND/Win32 functions. Avoid
# compiling the P/Invoke class in their short-lived PowerShell process.
if ($Mode -eq 'AppFocus' -or $Mode.StartsWith('Window', [StringComparison]::OrdinalIgnoreCase)) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class EquinoxDesktopWin32 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool ShowWindowAsync(IntPtr hWnd, int command);
  [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
}
"@
}

function Write-Json($Value) {
  [Console]::Out.Write(($Value | ConvertTo-Json -Compress -Depth 5))
}

function Format-Hwnd([IntPtr]$Value) { return ('0x{0:X}' -f $Value.ToInt64()) }

function Parse-Hwnd([string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value)) { return [IntPtr]::Zero }
  $trimmed = $Value.Trim()
  try {
    if ($trimmed.StartsWith('0x', [StringComparison]::OrdinalIgnoreCase)) {
      return [IntPtr]([Convert]::ToInt64($trimmed.Substring(2), 16))
    }
    return [IntPtr]([Convert]::ToInt64($trimmed, 10))
  } catch { throw 'Window handle must be decimal or 0x-prefixed hexadecimal text.' }
}

function Get-TargetProcesses {
  if ($TargetPid -gt 0) {
    $process = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
    if ($null -eq $process) { throw 'No running app matched the requested PID.' }
    return @($process)
  }
  if ([string]::IsNullOrWhiteSpace($Name)) { throw 'App name or PID is required.' }
  $needle = $Name.Trim()
  try { $needle = [System.IO.Path]::GetFileNameWithoutExtension($needle) } catch [ArgumentException] { }
  $all = @(Get-Process -ErrorAction SilentlyContinue)
  $exact = @($all | Where-Object { $_.ProcessName -ieq $needle })
  if ($exact.Count -gt 0) { return $exact }
  $title = @($all | Where-Object { -not [string]::IsNullOrWhiteSpace($_.MainWindowTitle) -and $_.MainWindowTitle.IndexOf($Name, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
  if ($title.Count -gt 0) { return $title }
  throw 'No running app matched the requested name or window title.'
}

function Resolve-WindowHandle {
  $explicit = Parse-Hwnd $Hwnd
  if ($explicit -ne [IntPtr]::Zero) {
    if (-not [EquinoxDesktopWin32]::IsWindow($explicit)) { throw 'The requested HWND is no longer a valid window.' }
    return $explicit
  }
  $handles = @()
  foreach ($process in @(Get-TargetProcesses)) {
    $process.Refresh()
    if ($process.MainWindowHandle -ne [IntPtr]::Zero -and [EquinoxDesktopWin32]::IsWindow($process.MainWindowHandle)) { $handles += $process.MainWindowHandle }
  }
  $handles = @($handles | Select-Object -Unique)
  if ($handles.Count -eq 0) { throw 'The requested app has no main window.' }
  if ($handles.Count -gt 1) { throw 'Multiple app windows match; use list_windows and retry with an exact HWND.' }
  return [IntPtr]$handles[0]
}

function Get-WindowBounds([IntPtr]$Handle) {
  $rect = New-Object EquinoxDesktopWin32+RECT
  if (-not [EquinoxDesktopWin32]::GetWindowRect($Handle, [ref]$rect)) { throw 'Could not read the target window bounds.' }
  return [pscustomobject]@{ x = $rect.Left; y = $rect.Top; width = $rect.Right - $rect.Left; height = $rect.Bottom - $rect.Top }
}

function Focus-Window([IntPtr]$Handle) {
  if ([EquinoxDesktopWin32]::IsIconic($Handle)) { [void][EquinoxDesktopWin32]::ShowWindowAsync($Handle, 9) }
  else { [void][EquinoxDesktopWin32]::ShowWindowAsync($Handle, 5) }
  [void][EquinoxDesktopWin32]::BringWindowToTop($Handle)
  $requested = [EquinoxDesktopWin32]::SetForegroundWindow($Handle)
  Start-Sleep -Milliseconds 120
  $foreground = [EquinoxDesktopWin32]::GetForegroundWindow()
  if (-not $requested -or $foreground -ne $Handle) { throw 'Windows refused to foreground the requested window.' }
  return [pscustomobject]@{ ok = $true; action = 'focus'; window = (Format-Hwnd $Handle) }
}

function Start-App([string]$FileName) {
  if ([string]::IsNullOrWhiteSpace($FileName)) { throw 'App launch requires name.' }
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $FileName
  $startInfo.UseShellExecute = $true
  $process = [System.Diagnostics.Process]::Start($startInfo)
  if ($null -eq $process) { throw 'Windows did not return a launched process.' }
  return [pscustomobject]@{ ok = $true; action = 'launch'; name = $FileName; pid = $process.Id }
}

function Open-ShellTarget([string]$Target) {
  if ([string]::IsNullOrWhiteSpace($Target)) { throw 'App open requires name.' }
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $Target
  $startInfo.UseShellExecute = $true
  $process = [System.Diagnostics.Process]::Start($startInfo)
  $pidValue = if ($null -eq $process) { 0 } else { $process.Id }
  return [pscustomobject]@{ ok = $true; action = 'open'; name = $Target; pid = $pidValue }
}

function Quit-Apps([bool]$ForceKill) {
  $targets = @(Get-TargetProcesses)
  $requested = 0
  foreach ($process in $targets) {
    try {
      if ($ForceKill) { $process.Kill(); $requested++ }
      elseif ($process.CloseMainWindow()) { $requested++ }
    } catch { throw ('Failed to quit app PID {0}: {1}' -f $process.Id, $_.Exception.Message) }
  }
  $stillRunning = @($targets | ForEach-Object { $_.Id })
  for ($attempt = 0; $attempt -lt 20 -and $stillRunning.Count -gt 0; $attempt++) {
    Start-Sleep -Milliseconds 100
    $remaining = @()
    foreach ($process in $targets) {
      try { $process.Refresh(); if (-not $process.HasExited) { $remaining += $process.Id } } catch {}
    }
    $stillRunning = $remaining
  }
  return [pscustomobject]@{ ok = $true; action = 'quit'; force = $ForceKill; requested = $requested; matched = $targets.Count; stillRunning = $stillRunning }
}

# Compile the capture sampler only when requested. One native capture loop
# avoids starting a new winapp/PowerShell process for every image.
function Capture-Window {
  if ([string]::IsNullOrWhiteSpace($Hwnd) -or [string]::IsNullOrWhiteSpace($OutputDirectory)) { throw 'Capture requires an exact HWND and output directory.' }
  $handle = Resolve-WindowHandle
  Add-Type -AssemblyName System.Drawing
  Add-Type -ReferencedAssemblies @('System.dll','System.Core.dll','System.Drawing.dll') -TypeDefinition @"
using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class EquinoxWindowCapture {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

  public sealed class Frame {
    public string file { get; set; }
    public int timestampMs { get; set; }
    public double changePercent { get; set; }
    public int width { get; set; }
    public int height { get; set; }
  }
  public sealed class Result {
    public string engine { get; set; }
    public int pid { get; set; }
    public string window { get; set; }
    public int durationMs { get; set; }
    public int requestedFps { get; set; }
    public double sampledFps { get; set; }
    public int framesSampled { get; set; }
    public int framesDiffFiltered { get; set; }
    public int framesOmittedAtCap { get; set; }
    public string contactSheet { get; set; }
    public List<Frame> frames { get; set; }
    public List<string> warnings { get; set; }
  }
  static uint Owner(IntPtr h) {
    uint pid;
    if (!IsWindow(h) || GetWindowThreadProcessId(h, out pid)==0 || pid==0) throw new InvalidOperationException("Capture window no longer exists.");
    return pid;
  }
  static void Check(IntPtr h, uint pid, long start, bool foreground) {
    if (Owner(h)!=pid || !IsWindowVisible(h) || IsIconic(h)) throw new InvalidOperationException("Capture window identity or visibility changed.");
    using (Process p=Process.GetProcessById((int)pid)) {
      if (p.StartTime.ToUniversalTime().Ticks!=start) throw new InvalidOperationException("Capture process identity changed.");
    }
    if (foreground && GetForegroundWindow()!=h) throw new InvalidOperationException("Target is no longer the foreground window.");
  }
  static void Save(Bitmap b, string filename) {
    using (FileStream f=new FileStream(filename,FileMode.CreateNew,FileAccess.Write,FileShare.None)) b.Save(f,ImageFormat.Png);
  }
  static double Difference(Bitmap a, Bitmap b) {
    if (a==null) return 100;
    int count=0;
    for(int y=0;y<64;y++) for(int x=0;x<64;x++) {
      Color c=a.GetPixel(x,y),d=b.GetPixel(x,y);
      if (Math.Abs(c.R-d.R)+Math.Abs(c.G-d.G)+Math.Abs(c.B-d.B)>30) count++;
    }
    return 100.0*count/4096.0;
  }
  public static Result Run(IntPtr h,string directory,int seconds,int fps,int cap,int maxFrames,int threshold,bool foreground) {
    SetProcessDPIAware();
    uint pid=Owner(h); long start;
    using(Process p=Process.GetProcessById((int)pid)) start=p.StartTime.ToUniversalTime().Ticks;
    Check(h,pid,start,foreground);
    directory=Path.GetFullPath(directory);
    Directory.CreateDirectory(directory);
    if ((File.GetAttributes(directory)&FileAttributes.ReparsePoint)!=0 || Directory.GetFileSystemEntries(directory).Length!=0)
      throw new InvalidOperationException("Capture output must be an empty non-reparse directory.");
    Result result=new Result {
      engine=foreground?"win32-foreground-region":"win32-print-window",pid=(int)pid,window="0x"+h.ToInt64().ToString("X"),
      requestedFps=fps,frames=new List<Frame>(),warnings=new List<string>(),contactSheet="contact.png"
    };
    if(foreground) result.warnings.Add("Foreground screen-region capture can include visible overlays; capture stops if foreground ownership changes.");
    else result.warnings.Add("PrintWindow is application-dependent; stale or blank pixels are possible. No-motion is not proof that the UI did not change.");
    Stopwatch clock=Stopwatch.StartNew();
    Bitmap previous=null;
    try {
      while (clock.ElapsedMilliseconds<seconds*1000 && result.framesSampled<seconds*fps) {
        Check(h,pid,start,foreground);
        RECT r;
        if (!GetWindowRect(h,out r)) throw new InvalidOperationException("Window bounds are unavailable.");
        int w=r.Right-r.Left, height=r.Bottom-r.Top;
        if(w<1 || height<1 || w>8192 || height>8192 || (long)w*height>20000000) throw new InvalidOperationException("Window exceeds capture pixel budget.");
        int timestamp=(int)clock.ElapsedMilliseconds;
        using (Bitmap full=new Bitmap(w,height,PixelFormat.Format32bppRgb)) {
          using (Graphics g=Graphics.FromImage(full)) {
            if(foreground) g.CopyFromScreen(r.Left,r.Top,0,0,new Size(w,height),CopyPixelOperation.SourceCopy);
            else {
              IntPtr dc=g.GetHdc();
              try { if(!PrintWindow(h,dc,2)) throw new InvalidOperationException("PrintWindow failed; no other screen was captured."); }
              finally {g.ReleaseHdc(dc);}
            }
          }
          Check(h,pid,start,foreground);
          result.framesSampled++;
          using (Bitmap thumb=new Bitmap(full,64,64)) {
            double diff=Difference(previous,thumb);
            if(previous==null || threshold==0 || diff>=threshold) {
              if(result.frames.Count<maxFrames) {
                double scale=Math.Min(1.0,(double)cap/Math.Max(w,height));
                int sw=Math.Max(1,(int)Math.Round(w*scale)),sh=Math.Max(1,(int)Math.Round(height*scale));
                string file=String.Format("keep-{0:0000}.png",result.frames.Count+1);
                using(Bitmap sized=new Bitmap(full,sw,sh)) Save(sized,Path.Combine(directory,file));
                result.frames.Add(new Frame{file=file,timestampMs=timestamp,changePercent=Math.Round(diff,2),width=sw,height=sh});
                if(previous!=null) previous.Dispose();
                previous=new Bitmap(thumb);
              } else result.framesOmittedAtCap++;
            } else result.framesDiffFiltered++;
          }
        }
        int remaining=(int)Math.Min(seconds*1000-clock.ElapsedMilliseconds,(timestamp+1000.0/fps)-clock.ElapsedMilliseconds);
        if(remaining>0)Thread.Sleep(remaining);
      }
    } finally {if(previous!=null)previous.Dispose();}
    result.durationMs=(int)clock.ElapsedMilliseconds;
    result.sampledFps=Math.Round(result.framesSampled*1000.0/Math.Max(1,result.durationMs),2);
    if(result.frames.Count==0)throw new InvalidOperationException("No window frame captured.");
    if(result.sampledFps<fps*0.8)result.warnings.Add("Actual sampling cadence fell below 80% of requested FPS.");
    if(result.framesOmittedAtCap>0)result.warnings.Add("Frame cap reached; later changed samples were omitted.");
    if(result.frames.Count==1)result.warnings.Add("Only one frame kept; visual changes may be below threshold or missed between samples.");
    int cols=Math.Min(4,result.frames.Count),rows=(result.frames.Count+cols-1)/cols;
    using(Bitmap sheet=new Bitmap(cols*240,rows*165,PixelFormat.Format24bppRgb)) {
      using(Graphics g=Graphics.FromImage(sheet)) {
        g.Clear(Color.White);
        for(int i=0;i<result.frames.Count;i++) {
          Frame frame=result.frames[i]; int x=(i%cols)*240,y=(i/cols)*165;
          using(Image image=Image.FromFile(Path.Combine(directory,frame.file))) {
            double scale=Math.Min(230.0/image.Width,140.0/image.Height);
            g.DrawImage(image,x+5,y+5,Math.Max(1,(int)(image.Width*scale)),Math.Max(1,(int)(image.Height*scale)));
          }
          g.DrawString(frame.timestampMs+" ms",SystemFonts.DefaultFont,Brushes.Black,x+5,y+145);
        }
      }
      Save(sheet,Path.Combine(directory,result.contactSheet));
    }
    return result;
  }
}
"@
  # Validate the destination before an optional foreground mutation.
  if (Test-Path -LiteralPath $OutputDirectory) {
    $directoryItem = Get-Item -LiteralPath $OutputDirectory
    if (-not $directoryItem.PSIsContainer -or ($directoryItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or @(Get-ChildItem -LiteralPath $OutputDirectory -Force).Count -ne 0) {
      throw 'Capture output must be an empty non-reparse directory.'
    }
  }
  if ($CaptureForeground.IsPresent) { [void](Focus-Window $handle) }
  $result = [EquinoxWindowCapture]::Run($handle,$OutputDirectory,$DurationSeconds,$SampleFps,$ResolutionCap,$MaxFrames,$ThresholdPercent,$CaptureForeground.IsPresent)
  # Match the existing macOS capture artifact names, without a second video engine.
  $json = $result | ConvertTo-Json -Compress -Depth 7
  $file = [IO.File]::Open((Join-Path $OutputDirectory 'metadata.json'),[IO.FileMode]::CreateNew)
  try { $bytes = [Text.Encoding]::UTF8.GetBytes($json); $file.Write($bytes,0,$bytes.Length) } finally { $file.Dispose() }
  [Console]::Out.Write($json)
}

switch ($Mode) {
  'WindowCapture' { Capture-Window }
  'AppList' {
    $items = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Sort-Object ProcessName, Id | ForEach-Object {
      [pscustomobject]@{ name = $_.ProcessName; pid = $_.Id; title = $_.MainWindowTitle; window = (Format-Hwnd $_.MainWindowHandle) }
    })
    Write-Json ([pscustomobject]@{ apps = $items })
  }
  'AppLaunch' { Write-Json (Start-App $Name) }
  'AppOpen' { Write-Json (Open-ShellTarget $Name) }
  'AppQuit' { Write-Json (Quit-Apps $Force.IsPresent) }
  'AppRelaunch' {
    try { $quit = Quit-Apps $Force.IsPresent; if (@($quit.stillRunning).Count -gt 0) { throw 'App relaunch refused because the existing process did not exit.' } } catch { if ($_.Exception.Message -notmatch '^No running app matched') { throw } }
    $launched = Start-App $Name
    Write-Json ([pscustomobject]@{ ok = $true; action = 'relaunch'; name = $Name; pid = $launched.pid })
  }
  'AppFocus' { Write-Json (Focus-Window (Resolve-WindowHandle)) }
  'WindowFocus' { Write-Json (Focus-Window (Resolve-WindowHandle)) }
  'WindowClose' {
    $handle = Resolve-WindowHandle
    if (-not [EquinoxDesktopWin32]::PostMessage($handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'Could not post WM_CLOSE to the target window.' }
    Start-Sleep -Milliseconds 150
    Write-Json ([pscustomobject]@{ ok = $true; action = 'close'; window = (Format-Hwnd $handle); closed = (-not [EquinoxDesktopWin32]::IsWindow($handle)) })
  }
  'WindowMinimize' { $handle = Resolve-WindowHandle; [void][EquinoxDesktopWin32]::ShowWindowAsync($handle, 6); for ($i = 0; $i -lt 10 -and -not [EquinoxDesktopWin32]::IsIconic($handle); $i++) { Start-Sleep -Milliseconds 100 }; Write-Json ([pscustomobject]@{ ok = $true; action = 'minimize'; window = (Format-Hwnd $handle); minimized = [EquinoxDesktopWin32]::IsIconic($handle) }) }
  'WindowRestore' { $handle = Resolve-WindowHandle; [void][EquinoxDesktopWin32]::ShowWindowAsync($handle, 9); Start-Sleep -Milliseconds 100; Write-Json ([pscustomobject]@{ ok = $true; action = 'restore'; window = (Format-Hwnd $handle); minimized = [EquinoxDesktopWin32]::IsIconic($handle); maximized = [EquinoxDesktopWin32]::IsZoomed($handle) }) }
  'WindowMaximize' { $handle = Resolve-WindowHandle; [void][EquinoxDesktopWin32]::ShowWindowAsync($handle, 3); Start-Sleep -Milliseconds 100; Write-Json ([pscustomobject]@{ ok = $true; action = 'maximize'; window = (Format-Hwnd $handle); maximized = [EquinoxDesktopWin32]::IsZoomed($handle) }) }
  'WindowMove' {
    $handle = Resolve-WindowHandle; $bounds = Get-WindowBounds $handle
    if (-not [EquinoxDesktopWin32]::SetWindowPos($handle, [IntPtr]::Zero, $X, $Y, $bounds.width, $bounds.height, 0x0015)) { throw 'Could not move the target window.' }
    Write-Json ([pscustomobject]@{ ok = $true; action = 'move'; window = (Format-Hwnd $handle); bounds = (Get-WindowBounds $handle) })
  }
  'WindowResize' {
    if ($Width -le 0 -or $Height -le 0) { throw 'Window resize requires positive width and height.' }
    $handle = Resolve-WindowHandle; $bounds = Get-WindowBounds $handle
    if (-not [EquinoxDesktopWin32]::SetWindowPos($handle, [IntPtr]::Zero, $bounds.x, $bounds.y, $Width, $Height, 0x0014)) { throw 'Could not resize the target window.' }
    Write-Json ([pscustomobject]@{ ok = $true; action = 'resize'; window = (Format-Hwnd $handle); bounds = (Get-WindowBounds $handle) })
  }
  'WindowSetBounds' {
    if ($Width -le 0 -or $Height -le 0) { throw 'Window set-bounds requires positive width and height.' }
    $handle = Resolve-WindowHandle
    if (-not [EquinoxDesktopWin32]::SetWindowPos($handle, [IntPtr]::Zero, $X, $Y, $Width, $Height, 0x0014)) { throw 'Could not set the target window bounds.' }
    Write-Json ([pscustomobject]@{ ok = $true; action = 'set-bounds'; window = (Format-Hwnd $handle); bounds = (Get-WindowBounds $handle) })
  }
}
