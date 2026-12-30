'use strict';

const { execFile, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function run(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error });
    });
  });
}

function runShell(command, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(process.platform === 'win32' ? 'powershell.exe' : 'bash', process.platform === 'win32' ? ['-NoProfile', '-Command', command] : ['-lc', command], { timeout }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error });
    });
  });
}

function which(cmd) {
  try {
    execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

class SystemEffects {
  constructor() {
    this.snapshot = null;
    this.active = new Set();
    this.stateFile = path.join(os.tmpdir(), 'link-our-pain-restore.json');
  }

  async captureSnapshot() {
    const snap = {
      platform: process.platform,
      capturedAt: Date.now(),
      hypr: null,
      xrandr: null,
      brightness: null,
      mouse: null
    };
    if (process.platform === 'linux') {
      if (which('hyprctl')) {
        const monitors = await run('hyprctl', ['monitors', '-j']);
        if (monitors.ok) snap.hypr = monitors.stdout;
      }
      if (which('xrandr')) {
        const xr = await run('xrandr', ['--current']);
        if (xr.ok) snap.xrandr = xr.stdout;
      }
      if (which('brightnessctl')) {
        const br = await run('brightnessctl', ['g']);
        if (br.ok) snap.brightness = br.stdout.trim();
      }
    }
    this.snapshot = snap;
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify(snap, null, 2));
    } catch {
      // ignore
    }
    return snap;
  }

  async apply(malusId) {
    this.active.add(malusId);
    try {
      if (malusId === 'rotate_180') return await this.rotate(180);
      if (malusId === 'rotate_90_right' || malusId === 'rotate_90') return await this.rotate(90);
      if (malusId === 'rotate_90_left') return await this.rotate(-90);
      if (malusId === 'grayscale') return await this.grayscale(true);
      if (malusId === 'brightness_min' || malusId === 'eco_mode') return await this.brightness(0.15);
      if (malusId === 'brightness_max') return await this.brightness(1);
      if (malusId === 'invert_mouse_axes') return await this.invertMouse('xy');
      if (malusId === 'invert_mouse_x' || malusId === 'os_invert_combo') return await this.invertMouse('x');
      if (malusId === 'invert_mouse_y') return await this.invertMouse('y');
      if (malusId === 'swap_mouse_buttons') return await this.swapButtons(true);
      if (malusId === 'snail_mouse') return await this.setSensitivity(0.35);
      if (malusId === 'hyper_mouse') return await this.setSensitivity(3);
      if (malusId === 'volume_yoyo' || malusId === 'full_mute') return { ok: true };
      return { ok: false, fallback: 'overlay' };
    } catch (error) {
      return { ok: false, fallback: 'overlay', error: String(error) };
    }
  }

  async clear(malusId) {
    this.active.delete(malusId);
    if (malusId === 'rotate_180' || malusId === 'rotate_90' || malusId === 'rotate_90_right' || malusId === 'rotate_90_left') return this.restoreRotation();
    if (malusId === 'grayscale') return this.grayscale(false);
    if (malusId === 'brightness_min' || malusId === 'brightness_max' || malusId === 'eco_mode') return this.restoreBrightness();
    if (malusId === 'invert_mouse_axes' || malusId === 'invert_mouse_x' || malusId === 'invert_mouse_y' || malusId === 'os_invert_combo') return this.invertMouse(false);
    if (malusId === 'swap_mouse_buttons') return this.swapButtons(false);
    if (malusId === 'snail_mouse' || malusId === 'hyper_mouse') return this.setSensitivity(1);
    return { ok: true };
  }

  async restoreAll() {
    const ids = [...this.active];
    for (const id of ids) {
      await this.clear(id);
    }
    await this.restoreRotation();
    await this.restoreBrightness();
    await this.invertMouse(false);
    await this.swapButtons(false);
    await this.setSensitivity(1);
    await this.grayscale(false);
    await this.setMute(false);
    this.active.clear();
    try {
      fs.unlinkSync(this.stateFile);
    } catch {
      // ignore
    }
    return { ok: true };
  }

  async rotate(degrees) {
    if (process.platform === 'win32') {
      const orientation = degrees === 180 ? 2 : degrees === -90 ? 3 : 1;
      const script = `
        Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class DisplayRot {
          [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
          public struct DEVMODE {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmDeviceName;
            public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra;
            public int dmFields; public int dmPositionX; public int dmPositionY; public int dmDisplayOrientation;
            public int dmDisplayFixedOutput; public short dmColor; public short dmDuplex; public short dmYResolution;
            public short dmTTOption; public short dmCollate;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmFormName;
            public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
            public int dmDisplayFlags; public int dmDisplayFrequency;
          }
          [DllImport("user32.dll")] public static extern bool EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);
          [DllImport("user32.dll")] public static extern int ChangeDisplaySettings(ref DEVMODE devMode, int flags);
        }
"@
        $dm = New-Object DisplayRot+DEVMODE
        $dm.dmSize = [System.Runtime.InteropServices.Marshal]::GetSizeOf($dm)
        [DisplayRot]::EnumDisplaySettings($null, -1, [ref]$dm) | Out-Null
        $dm.dmDisplayOrientation = ${orientation}
        $dm.dmFields = 0x80
        [DisplayRot]::ChangeDisplaySettings([ref]$dm, 0)
      `;
      const res = await runShell(script, 8000);
      return res.ok ? { ok: true } : { ok: false, fallback: 'overlay' };
    }

    if (which('hyprctl')) {
      const monitors = await run('hyprctl', ['monitors', '-j']);
      if (monitors.ok) {
        try {
          const list = JSON.parse(monitors.stdout);
          const transform = degrees === 180 ? 2 : degrees === -90 ? 3 : 1;
          for (const mon of list) {
            await run('hyprctl', ['keyword', 'monitor', `${mon.name},preferred,auto,1,transform,${transform}`]);
          }
          return { ok: true };
        } catch {
          // fallback
        }
      }
    }

    if (which('xrandr')) {
      const dir = degrees === 180 ? 'inverted' : degrees === -90 ? 'left' : 'right';
      const out = await run('xrandr', ['--current']);
      const names = [...out.stdout.matchAll(/^(\S+) connected/gm)].map((m) => m[1]);
      for (const name of names) {
        await run('xrandr', ['--output', name, '--rotate', dir]);
      }
      return names.length ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    return { ok: false, fallback: 'overlay' };
  }

  async restoreRotation() {
    if (process.platform === 'win32') {
      const script = `
        Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class DisplayRot2 {
          [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
          public struct DEVMODE {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmDeviceName;
            public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra;
            public int dmFields; public int dmPositionX; public int dmPositionY; public int dmDisplayOrientation;
            public int dmDisplayFixedOutput; public short dmColor; public short dmDuplex; public short dmYResolution;
            public short dmTTOption; public short dmCollate;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmFormName;
            public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
            public int dmDisplayFlags; public int dmDisplayFrequency;
          }
          [DllImport("user32.dll")] public static extern bool EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);
          [DllImport("user32.dll")] public static extern int ChangeDisplaySettings(ref DEVMODE devMode, int flags);
        }
"@
        $dm = New-Object DisplayRot2+DEVMODE
        $dm.dmSize = [System.Runtime.InteropServices.Marshal]::GetSizeOf($dm)
        [DisplayRot2]::EnumDisplaySettings($null, -1, [ref]$dm) | Out-Null
        $dm.dmDisplayOrientation = 0
        $dm.dmFields = 0x80
        [DisplayRot2]::ChangeDisplaySettings([ref]$dm, 0)
      `;
      await runShell(script, 8000);
      return { ok: true };
    }
    if (which('hyprctl') && this.snapshot?.hypr) {
      try {
        const list = JSON.parse(this.snapshot.hypr);
        for (const mon of list) {
          const transform = mon.transform || 0;
          await run('hyprctl', ['keyword', 'monitor', `${mon.name},preferred,auto,1,transform,${transform}`]);
        }
        return { ok: true };
      } catch {
        await runShell('hyprctl keyword monitor ",preferred,auto,1"');
      }
    }
    if (which('xrandr')) {
      const out = await run('xrandr', ['--current']);
      const names = [...out.stdout.matchAll(/^(\S+) connected/gm)].map((m) => m[1]);
      for (const name of names) await run('xrandr', ['--output', name, '--rotate', 'normal']);
    }
    return { ok: true };
  }

  async grayscale(enable) {
    if (process.platform === 'linux' && which('hyprctl')) {
      return { ok: false, fallback: 'overlay' };
    }
    return { ok: false, fallback: 'overlay' };
  }

  async brightness(factor) {
    if (which('brightnessctl') && this.snapshot?.brightness) {
      const target = Math.max(1, Math.round(Number(this.snapshot.brightness) * factor));
      const res = await run('brightnessctl', ['s', String(target)]);
      return res.ok ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    if (process.platform === 'win32') {
      const value = Math.round(factor * 100);
      const res = await runShell(`(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,${value})`);
      return res.ok ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    return { ok: false, fallback: 'overlay' };
  }

  async restoreBrightness() {
    if (which('brightnessctl') && this.snapshot?.brightness) {
      await run('brightnessctl', ['s', String(this.snapshot.brightness)]);
    }
    if (process.platform === 'win32') {
      await runShell('(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,80)');
    }
    return { ok: true };
  }

  async invertMouse(mode) {
    if (process.platform === 'linux' && which('xinput')) {
      const list = await run('xinput', ['list', '--short']);
      const ids = [...list.stdout.matchAll(/id=(\d+)/g)].map((m) => m[1]);
      const matrix = mode === 'xy' ? '-1 0 1 0 -1 1 0 0 1'
        : mode === 'x' ? '-1 0 1 0 1 0 0 0 1'
        : mode === 'y' ? '1 0 0 0 -1 1 0 0 1'
        : '1 0 0 0 1 0 0 0 1';
      for (const id of ids) {
        await run('xinput', ['set-prop', id, 'Coordinate Transformation Matrix', matrix]);
      }
      return ids.length ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    return { ok: false, fallback: 'overlay' };
  }

  async setSensitivity(factor) {
    if (which('hyprctl')) {
      const value = factor === 1 ? 0 : Math.max(-1, Math.min(1, (factor - 1) / 2));
      const res = await run('hyprctl', ['keyword', 'input:sensitivity', String(value)]);
      return res.ok ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    return { ok: false, fallback: 'overlay' };
  }

  async setMute(mute) {
    if (which('pactl')) return run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', mute ? '1' : '0']);
    if (process.platform === 'win32') return this.setVolume(mute ? 0 : this.baseVolume || 70);
    return { ok: false };
  }

  async swapButtons(enable) {
    if (process.platform === 'win32') {
      const res = await runShell(`Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SwapMouseButton(bool fSwap);' -Name U32 -Namespace W; [W.U32]::SwapMouseButton(${enable ? '$true' : '$false'})`);
      return res.ok ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    if (which('xmodmap')) {
      const res = await run('xmodmap', ['-e', enable ? 'pointer = 3 2 1' : 'pointer = 1 2 3']);
      return res.ok ? { ok: true } : { ok: false, fallback: 'overlay' };
    }
    return { ok: false, fallback: 'overlay' };
  }

  async setVolume(percent) {
    if (process.platform === 'win32') {
      return runShell(`$w = New-Object -ComObject WScript.Shell; 1..50 | ForEach-Object { $w.SendKeys([char]174) }; 1..${Math.round(percent / 2)} | ForEach-Object { $w.SendKeys([char]175) }`);
    }
    if (which('pactl')) {
      return run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${percent}%`]);
    }
    return { ok: false };
  }
}

module.exports = { SystemEffects };
