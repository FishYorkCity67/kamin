'use strict';
// Maus, Tastatur und Fenster über einen dauerhaft laufenden PowerShell-Helfer.
// Der Helfer arbeitet in echten Bildschirmpixeln; umgerechnet wird in agent.js.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { DIR } = require('./store');

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text; using System.Collections.Generic;
public static class KD {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int data, UIntPtr extra);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTU { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTU u; }
  static INPUT Key(ushort vk, ushort scan, uint flags) { var i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i; }
  public static void TypeText(string t) {
    var list = new List<INPUT>();
    foreach (char c in t) {
      if (c == '\r') continue;
      if (c == '\n') { list.Add(Key(0x0D, 0, 0)); list.Add(Key(0x0D, 0, 2)); continue; }
      list.Add(Key(0, c, 4)); list.Add(Key(0, c, 6));
    }
    if (list.Count > 0) SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }
  public static List<object[]> Windows() {
    var o = new List<object[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int n = GetWindowTextLength(h); if (n == 0) return true;
      if (GetWindow(h, 4) != IntPtr.Zero) return true;
      int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4); if (cloaked != 0) return true;
      var sb = new StringBuilder(n + 1); GetWindowText(h, sb, n + 1);
      uint pid; GetWindowThreadProcessId(h, out pid);
      RECT r; GetWindowRect(h, out r);
      o.Add(new object[] { h.ToInt64(), sb.ToString(), (int)pid, r.L, r.T, r.R, r.B, IsIconic(h) });
      return true; }, IntPtr.Zero);
    return o;
  }
}
'@
[void][KD]::SetProcessDpiAwarenessContext([IntPtr](-4))

$VK = @{ ctrl=0x11; strg=0x11; control=0x11; shift=0x10; umschalt=0x10; alt=0x12; win=0x5B; windows=0x5B; enter=0x0D; eingabe=0x0D; return=0x0D; tab=0x09; esc=0x1B; escape=0x1B; backspace=0x08; ruecktaste=0x08; delete=0x2E; del=0x2E; entf=0x2E; insert=0x2D; einfg=0x2D; home=0x24; pos1=0x24; end=0x23; ende=0x23; pageup=0x21; bildauf=0x21; pagedown=0x22; bildab=0x22; left=0x25; links=0x25; up=0x26; hoch=0x26; oben=0x26; right=0x27; rechts=0x27; down=0x28; runter=0x28; unten=0x28; space=0x20; leertaste=0x20; leer=0x20; printscreen=0x2C; menu=0x5D }
$EXT = @(0x2E,0x2D,0x24,0x23,0x21,0x22,0x25,0x26,0x27,0x28,0x5B,0x5D)
function Get-Vk([string]$k) {
  $k = $k.Trim().ToLower()
  if ($VK.ContainsKey($k)) { return $VK[$k] }
  if ($k -match '^f([1-9]|1[0-2])$') { return 0x6F + [int]$Matches[1] }
  if ($k.Length -eq 1) {
    $c = [char]$k.ToUpper()
    if (($c -ge 'A' -and $c -le 'Z') -or ($c -ge '0' -and $c -le '9')) { return [int]$c }
  }
  throw "Unbekannte Taste: $k"
}
function Send-Keys([string]$combo) {
  foreach ($part in ($combo -split '\s+' | Where-Object { $_ })) {
    $keys = @($part -split '\+' | Where-Object { $_ } | ForEach-Object { Get-Vk $_ })
    foreach ($v in $keys) { $f = 0; if ($EXT -contains $v) { $f = 1 }; [KD]::keybd_event([byte]$v, 0, $f, [UIntPtr]::Zero); Start-Sleep -Milliseconds 15 }
    [array]::Reverse($keys)
    foreach ($v in $keys) { $f = 2; if ($EXT -contains $v) { $f = 3 }; [KD]::keybd_event([byte]$v, 0, $f, [UIntPtr]::Zero); Start-Sleep -Milliseconds 15 }
    Start-Sleep -Milliseconds 60
  }
}
function Get-WindowList {
  $procs = @{}
  Get-Process | ForEach-Object { $procs[$_.Id] = $_.ProcessName }
  foreach ($w in [KD]::Windows()) {
    [pscustomobject]@{ h = $w[0]; titel = $w[1]; programm = $procs[[int]$w[2]]; x = $w[3]; y = $w[4]; r = $w[5]; b = $w[6]; klein = $w[7] }
  }
}
function Find-Window([string]$titel) {
  $list = @(Get-WindowList)
  if (-not $titel) { $fg = [KD]::GetForegroundWindow().ToInt64(); return $list | Where-Object { $_.h -eq $fg } | Select-Object -First 1 }
  $t = $titel.ToLower()
  $hit = $list | Where-Object { $_.titel.ToLower() -eq $t } | Select-Object -First 1
  if (-not $hit) { $hit = $list | Where-Object { $_.titel.ToLower().Contains($t) -or ($_.programm -and $_.programm.ToLower() -eq $t) } | Select-Object -First 1 }
  return $hit
}
function Focus-Window($w) {
  $h = [IntPtr]$w.h
  if ([KD]::IsIconic($h)) { [void][KD]::ShowWindow($h, 9) }
  [KD]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [KD]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][KD]::SetForegroundWindow($h)
  Start-Sleep -Milliseconds 250
  return ([KD]::GetForegroundWindow().ToInt64() -eq $w.h)
}
$TYPES = @{ 'button'='Knopf'; 'edit'='Feld'; 'document'='Dokument'; 'hyperlink'='Link'; 'menuitem'='Menüpunkt'; 'menu bar'='Menüleiste'; 'tab item'='Reiter'; 'list item'='Listeneintrag'; 'tree item'='Baumeintrag'; 'check box'='Haken'; 'radio button'='Option'; 'combo box'='Auswahl'; 'split button'='Knopf'; 'data item'='Zelle'; 'slider'='Regler'; 'spinner'='Zahlfeld'; 'text'='Text' }
function Get-Elements($w) {
  $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$w.h)
  $walker = [Windows.Automation.TreeWalker]::ControlViewWalker
  $queue = New-Object System.Collections.Queue
  $queue.Enqueue($root)
  $out = New-Object System.Collections.ArrayList
  $seen = 0
  $until = (Get-Date).AddSeconds(5)
  while ($queue.Count -gt 0 -and $seen -lt 1500 -and $out.Count -lt 160 -and (Get-Date) -lt $until) {
    $e = $queue.Dequeue(); $seen++
    try {
      $c = $e.Current
      $type = $c.LocalizedControlType
      $key = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
      $kind = $TYPES[($key -creplace '([a-z])([A-Z])', '$1 $2').ToLower()]
      $r = $c.BoundingRectangle
      if (-not $kind) {
        # Manche Programme melden Felder und Knöpfe nur als Fläche. Was sich auslösen oder beschreiben lässt, zählt trotzdem.
        $p = $null
        if ($c.Name -and $e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $kind = 'Knopf' }
        elseif ($e.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$p) -and -not $p.Current.IsReadOnly) { $kind = 'Feld' }
      }
      if ($kind -eq 'Text' -and -not ([string]$c.Name).Trim()) { $kind = $null }
      if ($kind -and -not $c.IsOffscreen -and $r.Width -gt 2 -and $r.Height -gt 2 -and -not [double]::IsInfinity($r.X)) {
        $name = $c.Name
        $val = ''
        try { $vp = $e.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern); $val = $vp.Current.Value } catch {}
        [void]$out.Add([pscustomobject]@{ art = $kind; name = ([string]$name).Trim(); wert = ([string]$val); x = [int]($r.X + $r.Width / 2); y = [int]($r.Y + $r.Height / 2); an = $c.IsEnabled })
      }
      $child = $walker.GetFirstChild($e)
      while ($child -ne $null) { $queue.Enqueue($child); $child = $walker.GetNextSibling($child) }
    } catch {}
  }
  return $out
}
function Invoke-Cmd($q) {
  switch ($q.cmd) {
    'ping' { return 'ok' }
    'foreground' { return (Find-Window '') }
    'windows' { return @(Get-WindowList | Where-Object { -not $_.klein -or $true }) }
    'focus' {
      $w = Find-Window $q.titel
      if (-not $w) { throw ("Kein Fenster mit '" + $q.titel + "' gefunden.") }
      $ok = Focus-Window $w
      return [pscustomobject]@{ titel = $w.titel; programm = $w.programm; vorne = $ok }
    }
    'elements' {
      $w = Find-Window $q.titel
      if (-not $w) { throw ("Kein Fenster mit '" + $q.titel + "' gefunden.") }
      return [pscustomobject]@{ titel = $w.titel; programm = $w.programm; x = $w.x; y = $w.y; r = $w.r; b = $w.b; liste = @(Get-Elements $w) }
    }
    'mouse' {
      [void][KD]::SetCursorPos([int]$q.x, [int]$q.y)
      Start-Sleep -Milliseconds 40
      switch ($q.what) {
        'move' {}
        'left' { [KD]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [KD]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
        'double' { foreach ($i in 1..2) { [KD]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [KD]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 } }
        'right' { [KD]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [KD]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero) }
        'wheel' { [KD]::mouse_event(0x800, 0, 0, [int]$q.delta, [UIntPtr]::Zero) }
      }
      return 'ok'
    }
    'type' { [KD]::TypeText([string]$q.text); return 'ok' }
    'keys' { Send-Keys ([string]$q.keys); return 'ok' }
    default { throw "Unbekannter Befehl $($q.cmd)" }
  }
}
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = 0
  try { $q = $line | ConvertFrom-Json; $id = $q.id; $out = @{ id = $id; ok = $true; r = (Invoke-Cmd $q) } }
  catch { $out = @{ id = $id; ok = $false; e = $_.Exception.Message } }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $out -Compress -Depth 6))
  [Console]::Out.Flush()
}
`;

class Desktop {
  constructor() { this.child = null; this.waiting = new Map(); this.seq = 0; }

  start() {
    if (this.child) return;
    fs.mkdirSync(DIR.tmp, { recursive: true });
    const file = path.join(DIR.tmp, 'kamin-desktop.ps1');
    // Mit BOM, sonst liest Windows PowerShell 5 die Umlaute falsch.
    fs.writeFileSync(file, `\ufeff${SCRIPT}`);
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line.replace(/^\ufeff/, '')); } catch { return; }
      const w = this.waiting.get(msg.id);
      if (!w) return;
      this.waiting.delete(msg.id);
      if (msg.ok) w.resolve(msg.r); else w.reject(new Error(msg.e || 'Der Helfer hat einen Fehler gemeldet.'));
    });
    child.on('exit', () => {
      if (this.child === child) this.child = null;
      for (const w of this.waiting.values()) w.reject(new Error(`Der Steuer-Helfer ist beendet.${err ? ` ${err.trim().split('\n').pop()}` : ''}`));
      this.waiting.clear();
    });
  }

  call(cmd, args = {}, timeout = 15000) {
    this.start();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error('Der Steuer-Helfer hat zu lange gebraucht.'));
        this.stop(); // hängt er, wird er beim nächsten Mal neu gestartet
      }, timeout);
      this.waiting.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.child.stdin.write(`${JSON.stringify({ id, cmd, ...args })}\n`);
    });
  }

  stop() {
    const c = this.child;
    this.child = null;
    try { c?.kill(); } catch { /* schon weg */ }
  }
}

module.exports = { Desktop, SCRIPT };
