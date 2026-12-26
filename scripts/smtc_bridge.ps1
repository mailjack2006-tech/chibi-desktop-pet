# Persistent low-overhead Windows SMTC + Fullscreen Detector bridge
# - Reads active media session (title, artist, album, cover art, timeline, repeat, seek)
# - Handles instant stdin commands: prev | next | toggle | repeat | seek:<seconds> | smtc:on | smtc:off | quit
# - Detects fullscreen games / fullscreen video (YouTube/Netflix/D3D) with zero extra processes
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;

public static class SmtcStdinHost {
    [DllImport("user32.dll")]
    private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint dwFlags);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

    [DllImport("shell32.dll")]
    private static extern int SHQueryUserNotificationState(out int pquns);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("shcore.dll")]
    private static extern int SetProcessDpiAwareness(int value);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    public static void EnableDpiAwareness() {
        try {
            if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; // PerMonitorV2
        } catch {}
        try {
            if (SetProcessDpiAwarenessContext(new IntPtr(-3))) return; // PerMonitor
        } catch {}
        try {
            if (SetProcessDpiAwareness(2) == 0) return; // PROCESS_PER_MONITOR_DPI_AWARE
        } catch {}
        try {
            SetProcessDPIAware();
        } catch {}
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    public struct MONITORINFO {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    public static void SendMediaKey(byte vk) {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    private static bool IsMonitorMatchingTarget(RECT mr, int tL, int tT, int tR, int tB) {
        if (tR <= tL || tB <= tT) return true; // No target filter set -> apply globally
        int cx = (mr.Left + mr.Right) / 2;
        int cy = (mr.Top + mr.Bottom) / 2;
        return cx >= tL - 4 && cx <= tR + 4 && cy >= tT - 4 && cy <= tB + 4;
    }

    public static bool IsFullscreenActive(uint ignorePid, int tL, int tT, int tR, int tB) {
        try {
            IntPtr fg = GetForegroundWindow();
            uint pid = 0;
            if (fg != IntPtr.Zero) {
                GetWindowThreadProcessId(fg, out pid);
                if (ignorePid != 0 && pid == ignorePid) return false;
            }

            // Check foreground window's monitor so multi-monitor fullscreen on another display never hides pet!
            MONITORINFO mi = new MONITORINFO();
            mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
            bool hasMon = false;
            if (fg != IntPtr.Zero) {
                IntPtr mon = MonitorFromWindow(fg, 2);
                if (mon != IntPtr.Zero && GetMonitorInfo(mon, ref mi)) {
                    hasMon = true;
                    if (!IsMonitorMatchingTarget(mi.rcMonitor, tL, tT, tR, tB)) {
                        return false;
                    }
                }
            }

            // 1) Native Windows Shell notification state: QUNS_BUSY(2) or QUNS_RUNNING_D3D_FULL_SCREEN(3)
            int quns = 0;
            if (SHQueryUserNotificationState(out quns) == 0) {
                if (quns == 2 || quns == 3) return true;
            }
            // 2) Borderless fullscreen game or browser fullscreen video fallback
            if (fg == IntPtr.Zero || !hasMon) return false;

            StringBuilder cls = new StringBuilder(64);
            GetClassName(fg, cls, 64);
            string c = cls.ToString();
            if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" || c == "Windows.UI.Core.CoreWindow") {
                return false;
            }

            RECT wr;
            if (!GetWindowRect(fg, out wr)) return false;

            int mw = mi.rcMonitor.Right - mi.rcMonitor.Left;
            int mh = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
            bool coversMonitor = wr.Left <= mi.rcMonitor.Left + 1 &&
                                 wr.Top <= mi.rcMonitor.Top + 1 &&
                                 wr.Right >= mi.rcMonitor.Right - 1 &&
                                 wr.Bottom >= mi.rcMonitor.Bottom - 1 &&
                                 mw >= 640 && mh >= 480;
            if (!coversMonitor) return false;

            int style = GetWindowLong(fg, -16);
            // Borderless fullscreen or exclusive fullscreen lacks WS_CAPTION
            bool hasCaption = (style & 0x00C00000) == 0x00C00000;
            return !hasCaption;
        } catch {
            return false;
        }
    }

    public static readonly ConcurrentQueue<string> Queue = new ConcurrentQueue<string>();
    public static volatile bool Eof = false;
    public static void Start() {
        var t = new Thread(() => {
            try {
                using (var sr = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8)) {
                    string line;
                    while ((line = sr.ReadLine()) != null) {
                        Queue.Enqueue(line);
                    }
                }
            } catch {}
            Eof = true;
        });
        t.IsBackground = true;
        t.Start();
    }
}
"@ -Language CSharp

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
$null = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
$asStreamForRead = ([System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1
})[0]

function Await-WinRT($op, $resultType, $timeoutMs = 2000) {
    if ($null -eq $op) { return $null }
    try {
        $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
        if ($task.Wait($timeoutMs)) {
            return $task.Result
        }
    } catch {}
    return $null
}

function Get-MediaSourceInfo([string]$appId) {
    if ([string]::IsNullOrWhiteSpace($appId)) { return @{ id = 'music'; label = 'Music' } }
    $low = $appId.ToLowerInvariant()
    if ($low -match 'spotify') { return @{ id = 'spotify'; label = 'Spotify' } }
    if ($low -match 'cloudmusic|netease') { return @{ id = 'netease'; label = 'NetEase Cloud Music' } }
    if ($low -match 'qqmusic') { return @{ id = 'qqmusic'; label = 'QQ Music' } }
    if ($low -match 'kugou') { return @{ id = 'kugou'; label = 'KuGou Music' } }
    if ($low -match 'kuwo') { return @{ id = 'kuwo'; label = 'KuWo Music' } }
    if ($low -match 'bilibili') { return @{ id = 'bilibili'; label = 'Bilibili' } }
    if ($low -match 'applemusic|itunes') { return @{ id = 'applemusic'; label = 'Apple Music' } }
    if ($low -match 'ytmusic|youtube') { return @{ id = 'ytmusic'; label = 'YouTube Music' } }
    if ($low -match 'chrome') { return @{ id = 'chrome'; label = 'Chrome' } }
    if ($low -match 'msedge|edge') { return @{ id = 'edge'; label = 'Edge' } }
    if ($low -match 'firefox') { return @{ id = 'firefox'; label = 'Firefox' } }
    if ($low -match 'brave') { return @{ id = 'brave'; label = 'Brave' } }
    if ($low -match 'potplayer') { return @{ id = 'potplayer'; label = 'PotPlayer' } }
    if ($low -match 'vlc') { return @{ id = 'vlc'; label = 'VLC' } }
    if ($low -match 'foobar') { return @{ id = 'foobar2000'; label = 'foobar2000' } }
    if ($low -match 'zunemusic|mediaplayer') { return @{ id = 'mediaplayer'; label = 'Media Player' } }
    $clean = ($appId -replace '!.*$', '' -replace '\.exe$', '')
    if ($clean.Length -gt 16) { $clean = $clean.Substring(0, 16) }
    return @{ id = ''; label = $clean }
}

function Get-ThumbnailDataUrl($thumbRef) {
    if ($null -eq $thumbRef -or $null -eq $asStreamForRead) { return '' }
    $stream = $null
    $netStream = $null
    $ms = $null
    try {
        $stream = Await-WinRT ($thumbRef.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType]) 1800
        if ($null -eq $stream) { return '' }
        $netStream = $asStreamForRead.Invoke($null, @($stream))
        if ($null -eq $netStream) { return '' }
        if ($netStream.CanSeek) {
            try {
                $declaredSize = [int64]$netStream.Length
                if ($declaredSize -gt 2097152 -or ($declaredSize -gt 0 -and $declaredSize -lt 16)) {
                    return ''
                }
            } catch {}
        }
        $ms = New-Object System.IO.MemoryStream
        $buf = New-Object byte[] 16384
        $total = 0
        while (($read = $netStream.Read($buf, 0, $buf.Length)) -gt 0) {
            $total += $read
            if ($total -gt 2097152) {
                return ''
            }
            $ms.Write($buf, 0, $read)
        }
        $bytes = $ms.ToArray()
        if ($null -eq $bytes -or $bytes.Length -lt 16 -or $bytes.Length -gt 2097152) {
            return ''
        }
        $ctype = 'image/jpeg'
        if ($bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50 -and $bytes[2] -eq 0x4E -and $bytes[3] -eq 0x47) {
            $ctype = 'image/png'
        } elseif ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8 -and $bytes[2] -eq 0xFF) {
            $ctype = 'image/jpeg'
        } elseif ($bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46 -and $bytes[3] -eq 0x46) {
            $ctype = 'image/webp'
        } elseif ($bytes[0] -eq 0x47 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46 -and $bytes[3] -eq 0x38) {
            $ctype = 'image/gif'
        } elseif ($bytes[0] -eq 0x42 -and $bytes[1] -eq 0x4D) {
            $ctype = 'image/bmp'
        }
        return ('data:' + $ctype + ';base64,' + [Convert]::ToBase64String($bytes))
    } catch {
        return ''
    } finally {
        if ($null -ne $ms) { try { $ms.Dispose() } catch {} }
        if ($null -ne $netStream) { try { $netStream.Dispose() } catch {} }
        if ($null -ne $stream) {
            try {
                if ($stream -is [System.IDisposable]) {
                    [void][System.IDisposable].GetMethod('Dispose').Invoke($stream, $null)
                }
            } catch {}
        }
    }
}

function Get-BrowserLocalizedTitle([string]$sourceId, [string]$rawTitle) {
    $procName = switch ($sourceId) {
        'edge' { 'msedge' }
        'chrome' { 'chrome' }
        'firefox' { 'firefox' }
        'brave' { 'brave' }
        default { '' }
    }
    if (-not $procName) { return $null }
    try {
        $wins = @(Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object { -not [string]::IsNullOrWhiteSpace($_.MainWindowTitle) })
        if ($wins.Count -eq 0) { return $null }

        $ytMusicCand = ''
        $matchedRawTitle = $false
        $matchedYtMusic = $false
        foreach ($w in $wins) {
            $wt = $w.MainWindowTitle.Trim()
            if ($rawTitle -and $wt.IndexOf($rawTitle, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                $matchedRawTitle = $true
                if ($wt -match 'YouTube Music') { $matchedYtMusic = $true }
            }
            if (-not $ytMusicCand -and $wt -match '^(.+?)\s*[\|\-\u2013\u2014]\s*YouTube Music(?:\s|$)') {
                $cand = $Matches[1].Trim()
                if ($cand.Length -gt 0 -and $cand.Length -le 120 -and $cand -match '[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]') {
                    $ytMusicCand = $cand
                }
            }
        }
        if ($matchedRawTitle) {
            return @{ title = $rawTitle; isYtMusic = $matchedYtMusic; matched = $true }
        }
        if ($ytMusicCand) {
            return @{ title = $ytMusicCand; isYtMusic = $true; matched = $true }
        }
    } catch {}
    return $null
}

function Reset-SmtcManager {
    $script:mgr = $null
    $script:mgrRetryAfter = [DateTime]::MinValue
    $script:mgrRetryDelaySec = 3
}

function Get-SessionStatusSafe($s) {
    try {
        $pb = $s.GetPlaybackInfo()
        if ($null -ne $pb) { return [string]$pb.PlaybackStatus }
    } catch {}
    return ''
}

function Get-BestSession($mgr) {
    if ($null -eq $mgr) { return $null }
    try {
        $sessions = @($mgr.GetSessions())
        $cur = $null
        try { $cur = $mgr.GetCurrentSession() } catch {}
        $curStatus = if ($null -ne $cur) { Get-SessionStatusSafe $cur } else { '' }
        $curAppId = ''
        if ($null -ne $cur) {
            try { $curAppId = [string]$cur.SourceAppUserModelId } catch {}
        }

        if ($sessions.Count -gt 0) {
            $playingMatch = $null
            $firstPlaying = $null
            $pausedMatch = $null
            $firstPaused = $null
            $firstOpen = $null
            foreach ($s in $sessions) {
                if ($null -eq $s) { continue }
                $st = Get-SessionStatusSafe $s
                if ([string]::IsNullOrEmpty($st) -or $st -eq 'Closed') { continue }
                $aid = ''
                try { $aid = [string]$s.SourceAppUserModelId } catch { continue }
                if ($null -eq $firstOpen) { $firstOpen = $s }
                if ($st -eq 'Playing') {
                    if ($null -eq $firstPlaying) { $firstPlaying = $s }
                    if ($script:lastSessionAppId -and $aid -eq $script:lastSessionAppId -and $null -eq $playingMatch) {
                        $playingMatch = $s
                    }
                } elseif ($st -eq 'Paused') {
                    if ($null -eq $firstPaused) { $firstPaused = $s }
                    if ($script:lastSessionAppId -and $aid -eq $script:lastSessionAppId -and $null -eq $pausedMatch) {
                        $pausedMatch = $s
                    }
                }
            }
            # Prefer OS current session when it is Playing (avoids picking a stale same-browser tab)
            if ($curStatus -eq 'Playing' -and ($null -eq $playingMatch -or ($script:lastSessionAppId -and $curAppId -eq $script:lastSessionAppId))) {
                return $cur
            }
            if ($null -ne $playingMatch) { return $playingMatch }
            if ($null -ne $firstPlaying) { return $firstPlaying }
            # Prefer OS current session when Paused over an arbitrary stopped/zombie session
            if ($curStatus -eq 'Paused') { return $cur }
            if ($null -ne $pausedMatch) { return $pausedMatch }
            if ($null -ne $firstPaused) { return $firstPaused }
            if ($null -ne $cur -and $curStatus -ne 'Closed') { return $cur }
            if ($null -ne $firstOpen) { return $firstOpen }
        }
        if ($null -ne $cur -and $curStatus -ne 'Closed') { return $cur }
        if ($sessions.Count -gt 0) { return $sessions[0] }
    } catch {
        # WinRT SessionManager COM proxy went stale (e.g. sleep/wake or Explorer/AudioSvc restart) -> force re-acquire
        Reset-SmtcManager
    }
    return $null
}

function Get-LegacyDesktopPlayerFallback() {
    foreach ($pair in @(
        @('cloudmusic', 'netease', 'NetEase Cloud Music'),
        @('QQMusic', 'qqmusic', 'QQ Music')
    )) {
        $proc = Get-Process -Name $pair[0] -ErrorAction SilentlyContinue | Where-Object { -not [string]::IsNullOrWhiteSpace($_.MainWindowTitle) } | Select-Object -First 1
        if ($null -ne $proc) {
            $wt = $proc.MainWindowTitle.Trim()
            if ($wt -and $wt -ne '網易雲音樂' -and $wt -ne '网易云音乐' -and $wt -ne 'QQ音乐' -and $wt -ne 'QQ音樂' -and $wt.Contains(' - ')) {
                $parts = $wt.Split(@(' - '), 2, [StringSplitOptions]::None)
                return @{
                    active = $true
                    status = 'Playing'
                    sourceId = $pair[1]
                    source = $pair[2]
                    appId = $pair[0]
                    title = $parts[0].Trim()
                    artist = $parts[1].Trim()
                    album = ''
                    position = 0
                    duration = 0
                    hasTimeline = $false
                    canSeek = $false
                    repeatMode = 'None'
                    canRepeat = $false
                    canPrev = $true
                    canNext = $true
                    canToggle = $true
                    legacyFallback = $true
                }
            }
        }
    }
    return $null
}

[SmtcStdinHost]::EnableDpiAwareness()

$script:mgr = $null
$script:mgrRetryAfter = [DateTime]::MinValue
$script:mgrRetryDelaySec = 3

function Ensure-SmtcManager($force = $false) {
    if ($null -ne $script:mgr) { return $script:mgr }
    $now = [DateTime]::UtcNow
    if (-not $force -and $now -lt $script:mgrRetryAfter) { return $null }
    $script:mgr = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]) 3000
    if ($null -ne $script:mgr) {
        $script:mgrRetryDelaySec = 3
        $script:mgrRetryAfter = [DateTime]::MinValue
    } else {
        $script:mgrRetryAfter = $now.AddSeconds($script:mgrRetryDelaySec)
        $script:mgrRetryDelaySec = [math]::Min(60, $script:mgrRetryDelaySec * 2)
    }
    return $script:mgr
}

$null = Ensure-SmtcManager $true

$parentPid = 0
if ($args.Count -ge 1) {
    [void][uint32]::TryParse([string]$args[0], [ref]$parentPid)
}

$script:lastTrackKey = ''
$script:lastSessionAppId = ''
$script:cachedCover = ''
$script:coverRetries = 0
$script:lastSignature = ''
$script:localizedTitleCache = @{}
$script:lastTitleProbeKey = ''
$script:lastTitleProbeAt = [DateTime]::MinValue
$script:lastFullscreen = $false
$script:smtcEnabled = $true
$script:isPlayingNow = $false
$script:fsTargetL = 0
$script:fsTargetT = 0
$script:fsTargetR = 0
$script:fsTargetB = 0

[SmtcStdinHost]::Start()
$lastMediaPoll = [DateTime]::MinValue
$lastFsPoll = [DateTime]::MinValue

function Emit-FullscreenIfChanged($force = $false) {
    $fs = [SmtcStdinHost]::IsFullscreenActive($parentPid, $script:fsTargetL, $script:fsTargetT, $script:fsTargetR, $script:fsTargetB)
    if ($force -or $fs -ne $script:lastFullscreen) {
        $script:lastFullscreen = $fs
        $obj = @{ kind = 'fullscreen'; fullscreen = $fs }
        [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
        [Console]::Out.Flush()
    }
}

function Emit-State($forceEmit = $false) {
    if (-not $script:smtcEnabled) { return }
    $mgrNow = Ensure-SmtcManager $false
    $session = Get-BestSession $mgrNow
    if ($null -eq $session) {
        $fb = Get-LegacyDesktopPlayerFallback
        if ($null -ne $fb) {
            $script:isPlayingNow = $true
            $fb['kind'] = 'media'
            $fb['cover'] = ''
            $sig = "fb|$($fb.source)|$($fb.title)|$($fb.artist)"
            if ($forceEmit -or $sig -ne $script:lastSignature) {
                $script:lastSignature = $sig
                [Console]::Out.WriteLine(($fb | ConvertTo-Json -Compress))
                [Console]::Out.Flush()
            }
            return
        }
        $script:isPlayingNow = $false
        $sig = 'stopped'
        if ($forceEmit -or $sig -ne $script:lastSignature) {
            $script:lastSignature = $sig
            $empty = @{ kind = 'media'; active = $false; status = 'Stopped'; title = ''; artist = ''; source = ''; cover = '' }
            [Console]::Out.WriteLine(($empty | ConvertTo-Json -Compress))
            [Console]::Out.Flush()
        }
        return
    }

    try {
        $pb = $session.GetPlaybackInfo()
        $status = if ($null -ne $pb) { [string]$pb.PlaybackStatus } else { 'Stopped' }
        $script:isPlayingNow = ($status -eq 'Playing')
        $appId = [string]$session.SourceAppUserModelId
        $srcInfo = Get-MediaSourceInfo $appId
        $sourceId = [string]$srcInfo.id
        $source = [string]$srcInfo.label
        $props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]) 1500
        $rawTitle = if ($null -ne $props -and $null -ne $props.Title) { $props.Title.Trim() } else { '' }
        $title = $rawTitle
        $artist = if ($null -ne $props -and $null -ne $props.Artist) { $props.Artist.Trim() } else { '' }
        $album = if ($null -ne $props -and $null -ne $props.AlbumTitle) { $props.AlbumTitle.Trim() } else { '' }
        $trackKey = $appId + '|' + $rawTitle + '|' + $artist

        if ($sourceId -eq 'chrome' -or $sourceId -eq 'edge' -or $sourceId -eq 'firefox' -or $sourceId -eq 'brave') {
            $combined = ($rawTitle + ' ' + $artist + ' ' + $album).ToLowerInvariant()
            if ($combined -match 'bilibili|哔哩哔哩') { $sourceId = 'bilibili'; $source = 'Bilibili' }
            elseif ($combined -match 'youtube music') { $sourceId = 'ytmusic'; $source = 'YouTube Music' }
            elseif ($rawTitle.Length -gt 0 -and $rawTitle -notmatch '[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]') {
                if ($script:localizedTitleCache.ContainsKey($trackKey)) {
                    $cachedLoc = $script:localizedTitleCache[$trackKey]
                    $title = [string]$cachedLoc.title
                    if ($cachedLoc.isYtMusic) { $sourceId = 'ytmusic'; $source = 'YouTube Music' }
                } else {
                    $nowProbe = [DateTime]::UtcNow
                    if ($trackKey -ne $script:lastTitleProbeKey -or ($nowProbe - $script:lastTitleProbeAt).TotalSeconds -ge 3) {
                        $script:lastTitleProbeKey = $trackKey
                        $script:lastTitleProbeAt = $nowProbe
                        $locRes = Get-BrowserLocalizedTitle $sourceId $rawTitle
                        if ($null -ne $locRes -and $locRes.matched) {
                            if ($script:localizedTitleCache.Count -ge 32) { $script:localizedTitleCache.Clear() }
                            $script:localizedTitleCache[$trackKey] = $locRes
                            $title = [string]$locRes.title
                            if ($locRes.isYtMusic) { $sourceId = 'ytmusic'; $source = 'YouTube Music' }
                        }
                    }
                }
            }
        }

        $tl = $session.GetTimelineProperties()
        $pos = 0.0
        $dur = 0.0
        $hasTl = $false
        $tlTick = [int64]0
        if ($null -ne $tl) {
            $dur = [math]::Max(0.0, ($tl.EndTime - $tl.StartTime).TotalSeconds)
            $pos = [math]::Max(0.0, ($tl.Position - $tl.StartTime).TotalSeconds)
            if ($tl.LastUpdatedTime.Year -gt 2000) {
                $tlTick = [int64]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
                if ($status -eq 'Playing') {
                    # Browsers (Edge/Chrome) rarely refresh LastUpdatedTime during steady playback,
                    # so extrapolate smoothly across the entire track length (up to 12h) with zero 15s snapback!
                    $delta = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
                    if ($delta -gt 0 -and $delta -lt 43200) {
                        $pos = [math]::Min($dur, $pos + $delta)
                    }
                }
            }
            if ($dur -gt 1.0) { $hasTl = $true }
        }

        $controls = if ($null -ne $pb) { $pb.Controls } else { $null }
        $repeatMode = if ($null -ne $pb -and $null -ne $pb.AutoRepeatMode) { [string]$pb.AutoRepeatMode } else { 'None' }
        $canRepeat = if ($null -ne $controls) { [bool]$controls.IsRepeatEnabled } else { $false }
        $canPrev = if ($null -ne $controls) { [bool]$controls.IsPreviousEnabled } else { $true }
        $canNext = if ($null -ne $controls) { [bool]$controls.IsNextEnabled } else { $true }
        $canToggle = if ($null -ne $controls) {
            ([bool]$controls.IsPlayPauseToggleEnabled -or [bool]$controls.IsPauseEnabled -or [bool]$controls.IsPlayEnabled -or ($status -eq 'Playing' -and [bool]$controls.IsStopEnabled))
        } else { $true }
        $canSeek = if ($null -ne $controls) { ([bool]$controls.IsPlaybackPositionEnabled -and $hasTl) } else { $hasTl }

        $coverOut = $null
        if ($trackKey -ne $script:lastTrackKey) {
            $script:lastTrackKey = $trackKey
            $script:coverRetries = 0
            $script:cachedCover = if ($null -ne $props) { Get-ThumbnailDataUrl $props.Thumbnail } else { '' }
            $coverOut = $script:cachedCover
        } elseif ([string]::IsNullOrEmpty($script:cachedCover) -and $script:coverRetries -lt 5 -and $null -ne $props -and $null -ne $props.Thumbnail) {
            $script:coverRetries++
            $tryCover = Get-ThumbnailDataUrl $props.Thumbnail
            if (-not [string]::IsNullOrEmpty($tryCover)) {
                $script:cachedCover = $tryCover
                $coverOut = $tryCover
            }
        }

        $activeFlag = ($title.Length -gt 0 -and ($status -eq 'Playing' -or $status -eq 'Paused'))
        if ($activeFlag -and -not [string]::IsNullOrEmpty($appId)) {
            $script:lastSessionAppId = $appId
        }
        $sig = "$activeFlag|$status|$trackKey|$title|$repeatMode|$([math]::Round($dur))"
        # While Playing, emit regularly so seek/timeline stay synced; while Paused/Stopped, deduplicate!
        if (-not $forceEmit -and $null -eq $coverOut -and $status -ne 'Playing' -and $sig -eq $script:lastSignature) {
            return
        }
        $script:lastSignature = $sig

        $payload = @{
            kind = 'media'
            active = $activeFlag
            status = $status
            sourceId = $sourceId
            source = $source
            appId = $appId
            title = $title
            artist = $artist
            album = $album
            position = [math]::Round($pos, 2)
            duration = [math]::Round($dur, 2)
            tlTick = $tlTick
            hasTimeline = $hasTl
            canSeek = $canSeek
            repeatMode = $repeatMode
            canRepeat = $canRepeat
            canPrev = $canPrev
            canNext = $canNext
            canToggle = $canToggle
            trackKey = $trackKey
        }
        if ($null -ne $coverOut) {
            $payload['cover'] = $coverOut
        }
        [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
        [Console]::Out.Flush()
    } catch {
        $script:isPlayingNow = $false
        if ($forceEmit -or $script:lastSignature -ne 'stopped') {
            $script:lastSignature = 'stopped'
            $empty = @{ kind = 'media'; active = $false; status = 'Stopped'; title = ''; artist = ''; source = '' }
            [Console]::Out.WriteLine(($empty | ConvertTo-Json -Compress))
            [Console]::Out.Flush()
        }
    }
}

function Test-SessionAtTarget($session, [bool]$wantPause) {
    try {
        $pbNow = $session.GetPlaybackInfo()
        $stNow = if ($null -ne $pbNow) { [string]$pbNow.PlaybackStatus } else { '' }
        if ($wantPause) { return ($stNow -ne 'Playing') }
        return ($stNow -eq 'Playing')
    } catch {
        return $false
    }
}

function Wait-SessionStatusTarget($session, [bool]$wantPause, [int]$maxChecks = 12) {
    for ($w = 0; $w -lt $maxChecks; $w++) {
        Start-Sleep -Milliseconds 45
        if (Test-SessionAtTarget $session $wantPause) { return $true }
    }
    return $false
}

function Invoke-PlayPauseCommand([string]$cmd, $session) {
    if ($null -eq $session) {
        [SmtcStdinHost]::SendMediaKey(0xB3)
        Start-Sleep -Milliseconds 120
        return
    }
    $pbBefore = $null
    try {
        $pbBefore = $session.GetPlaybackInfo()
    } catch {
        # Disposed/stale session proxy: fall back to hardware media key instead of silently aborting
        [SmtcStdinHost]::SendMediaKey(0xB3)
        Start-Sleep -Milliseconds 120
        return
    }
    $beforeStatus = if ($null -ne $pbBefore) { [string]$pbBefore.PlaybackStatus } else { '' }
    $controls = if ($null -ne $pbBefore) { $pbBefore.Controls } else { $null }

    # Explicit pause/play commands are idempotent: never invert an already-satisfied state
    if ($cmd -eq 'pause' -and $beforeStatus -ne 'Playing') { return }
    if ($cmd -eq 'play' -and $beforeStatus -eq 'Playing') { return }

    $wantPause = ($cmd -eq 'pause') -or ($cmd -eq 'toggle' -and $beforeStatus -eq 'Playing')

    # 1) Prefer explicit TryPauseAsync / TryPlayAsync when enabled (most reliable for Chromium/Edge & modern apps)
    $triedExplicit = $false
    if ($wantPause) {
        if ($null -eq $controls -or [bool]$controls.IsPauseEnabled) {
            $triedExplicit = $true
            try {
                $ret = Await-WinRT ($session.TryPauseAsync()) ([bool]) 1200
                if ($ret -eq $true -and (Wait-SessionStatusTarget $session $true 12)) { return }
            } catch {}
        }
    } else {
        if ($null -eq $controls -or [bool]$controls.IsPlayEnabled) {
            $triedExplicit = $true
            try {
                $ret = Await-WinRT ($session.TryPlayAsync()) ([bool]) 1200
                if ($ret -eq $true -and (Wait-SessionStatusTarget $session $false 12)) { return }
            } catch {}
        }
    }

    # Re-check before fallback to prevent double-toggling slow web players
    if (Test-SessionAtTarget $session $wantPause) { return }

    # 2) Fallback to TryTogglePlayPauseAsync (also attempted when explicit play/pause was disabled by a sleeping tab)
    if ($null -eq $controls -or [bool]$controls.IsPlayPauseToggleEnabled -or (-not $triedExplicit)) {
        try {
            $ret2 = Await-WinRT ($session.TryTogglePlayPauseAsync()) ([bool]) 1200
            if ($ret2 -eq $true -and (Wait-SessionStatusTarget $session $wantPause 10)) { return }
        } catch {}
    }

    if (Test-SessionAtTarget $session $wantPause) { return }

    # 3) Live-stream stop fallback (only when pause & toggle are both unsupported)
    if ($wantPause -and $null -ne $controls -and [bool]$controls.IsStopEnabled -and (-not [bool]$controls.IsPauseEnabled) -and (-not [bool]$controls.IsPlayPauseToggleEnabled)) {
        try {
            $retStop = Await-WinRT ($session.TryStopAsync()) ([bool]) 1200
            if ($retStop -eq $true -and (Wait-SessionStatusTarget $session $true 8)) { return }
        } catch {}
    }

    if (Test-SessionAtTarget $session $wantPause) { return }

    # 4) Final OS hardware media key fallback (VK_MEDIA_PLAY_PAUSE)
    [SmtcStdinHost]::SendMediaKey(0xB3)
    $null = Wait-SessionStatusTarget $session $wantPause 8
}

function Handle-Command([string]$cmd) {
    if ([string]::IsNullOrWhiteSpace($cmd)) { return $true }
    $c = $cmd.Trim().ToLowerInvariant()
    if ($c -eq 'quit' -or $c -eq 'exit') { return $false }
    if ($c -eq 'smtc:on') {
        $script:smtcEnabled = $true
        $script:lastSignature = ''
        Emit-State $true
        return $true
    }
    if ($c -eq 'smtc:off') {
        $script:smtcEnabled = $false
        return $true
    }
    if ($c -eq 'smtc:refresh') {
        Reset-SmtcManager
        $script:lastSignature = ''
        $null = Ensure-SmtcManager $true
        Emit-State $true
        return $true
    }
    if ($c -eq 'vol:up') {
        for ($i = 0; $i -lt 3; $i++) { [SmtcStdinHost]::SendMediaKey(0xAF); Start-Sleep -Milliseconds 25 }
        return $true
    }
    if ($c -eq 'vol:down') {
        for ($i = 0; $i -lt 3; $i++) { [SmtcStdinHost]::SendMediaKey(0xAE); Start-Sleep -Milliseconds 25 }
        return $true
    }
    if ($c -eq 'vol:mute') {
        [SmtcStdinHost]::SendMediaKey(0xAD)
        return $true
    }
    if ($c.StartsWith('fsbounds:')) {
        $parts = $c.Substring(9).Split(',')
        if ($parts.Count -eq 4) {
            [int]$l = 0; [int]$t = 0; [int]$r = 0; [int]$b = 0
            if ([int]::TryParse($parts[0], [ref]$l) -and [int]::TryParse($parts[1], [ref]$t) -and [int]::TryParse($parts[2], [ref]$r) -and [int]::TryParse($parts[3], [ref]$b)) {
                $script:fsTargetL = $l
                $script:fsTargetT = $t
                $script:fsTargetR = $r
                $script:fsTargetB = $b
                Emit-FullscreenIfChanged $true
            }
        }
        return $true
    }

    $mgrNow = Ensure-SmtcManager $true
    $session = Get-BestSession $mgrNow
    if ($null -eq $session -and $null -eq $script:mgr) {
        # Manager was just invalidated due to a stale COM error; immediately re-acquire once
        $mgrNow = Ensure-SmtcManager $true
        $session = Get-BestSession $mgrNow
    }
    if ($null -eq $session) {
        if ($c -eq 'toggle' -or $c -eq 'pause' -or $c -eq 'play') { [SmtcStdinHost]::SendMediaKey(0xB3) }
        elseif ($c -eq 'next') { [SmtcStdinHost]::SendMediaKey(0xB0) }
        elseif ($c -eq 'prev') { [SmtcStdinHost]::SendMediaKey(0xB1) }
        Start-Sleep -Milliseconds 120
        Emit-State $true
        return $true
    }
    try {
        if ($c -eq 'toggle' -or $c -eq 'pause' -or $c -eq 'play') {
            Invoke-PlayPauseCommand $c $session
        } elseif ($c -eq 'next') {
            $okNext = Await-WinRT ($session.TrySkipNextAsync()) ([bool]) 1200
            if ($okNext -ne $true) { [SmtcStdinHost]::SendMediaKey(0xB0) }
        } elseif ($c -eq 'prev') {
            $okPrev = Await-WinRT ($session.TrySkipPreviousAsync()) ([bool]) 1200
            if ($okPrev -ne $true) { [SmtcStdinHost]::SendMediaKey(0xB1) }
        } elseif ($c -eq 'repeat') {
            $pb = $session.GetPlaybackInfo()
            $curMode = if ($null -ne $pb -and $null -ne $pb.AutoRepeatMode) { [string]$pb.AutoRepeatMode } else { 'None' }
            $nextMode = if ($curMode -eq 'None') {
                [Windows.Media.MediaPlaybackAutoRepeatMode]::Track
            } elseif ($curMode -eq 'Track') {
                [Windows.Media.MediaPlaybackAutoRepeatMode]::List
            } else {
                [Windows.Media.MediaPlaybackAutoRepeatMode]::None
            }
            $null = Await-WinRT ($session.TryChangeAutoRepeatModeAsync($nextMode)) ([bool]) 1200
        } elseif ($c.StartsWith('seek:')) {
            $secStr = $c.Substring(5)
            $secVal = 0.0
            if ([double]::TryParse($secStr, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$secVal)) {
                $tl = $session.GetTimelineProperties()
                $baseTicks = if ($null -ne $tl) { $tl.StartTime.Ticks } else { [int64]0 }
                $targetTicks = $baseTicks + [int64]([math]::Max(0.0, $secVal) * 10000000.0)
                $null = Await-WinRT ($session.TryChangePlaybackPositionAsync($targetTicks)) ([bool]) 1200
            }
        }
        Start-Sleep -Milliseconds 120
    } catch {
        if ($c -eq 'toggle' -or $c -eq 'pause' -or $c -eq 'play') {
            [SmtcStdinHost]::SendMediaKey(0xB3)
        }
    } finally {
        Emit-State $true
    }
    return $true
}

# Initial immediate fullscreen & media emit
Emit-FullscreenIfChanged $true
Emit-State $true

$running = $true
$cmdLine = $null
$lastGcTime = [DateTime]::UtcNow
while ($running) {
    $pendingCmds = New-Object System.Collections.Generic.List[string]
    while ([SmtcStdinHost]::Queue.TryDequeue([ref]$cmdLine)) {
        $pendingCmds.Add($cmdLine)
    }
    if ($pendingCmds.Count -gt 0) {
        $latestSeek = $null
        $latestFsBounds = $null
        $filteredCmds = New-Object System.Collections.Generic.List[string]
        foreach ($rawItem in $pendingCmds) {
            if ([string]::IsNullOrWhiteSpace($rawItem)) { continue }
            $trimLow = $rawItem.Trim().ToLowerInvariant()
            if ($trimLow -eq 'quit' -or $trimLow -eq 'exit') {
                $running = $false
                break
            }
            if ($trimLow.StartsWith('seek:')) {
                $latestSeek = $rawItem
            } elseif ($trimLow.StartsWith('fsbounds:')) {
                $latestFsBounds = $rawItem
            } else {
                if ($trimLow -eq 'next' -or $trimLow -eq 'prev') {
                    # Track switch invalidates any earlier pending seek in the same batch
                    $latestSeek = $null
                }
                if (($trimLow -eq 'pause' -or $trimLow -eq 'play') -and $filteredCmds.Count -gt 0 -and $filteredCmds[$filteredCmds.Count - 1].Trim().ToLowerInvariant() -eq $trimLow) {
                    continue
                }
                $filteredCmds.Add($rawItem)
            }
        }
        if ($running) {
            if ($null -ne $latestFsBounds) {
                $running = Handle-Command $latestFsBounds
            }
            if ($running) {
                foreach ($cItem in $filteredCmds) {
                    $running = Handle-Command $cItem
                    if (-not $running) { break }
                }
            }
            if ($running -and $null -ne $latestSeek) {
                $running = Handle-Command $latestSeek
            }
        }
    }
    if (-not $running -or [SmtcStdinHost]::Eof) {
        break
    }
    $now = [DateTime]::UtcNow
    if (($now - $lastFsPoll).TotalMilliseconds -ge 900) {
        $lastFsPoll = $now
        Emit-FullscreenIfChanged $false
    }
    $pollInterval = if ($script:isPlayingNow) { 950 } else { 2200 }
    if (($now - $lastMediaPoll).TotalMilliseconds -ge $pollInterval) {
        $lastMediaPoll = $now
        Emit-State $false
    }
    # Periodic gentle GC keeps overnight PowerShell WinRT working set flat (~65-90 MB instead of drifting!)
    if (($now - $lastGcTime).TotalSeconds -ge 300) {
        $lastGcTime = $now
        [System.GC]::Collect()
    }
    Start-Sleep -Milliseconds 60
}
