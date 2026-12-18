'use strict';const { T } = require("./i18n");

const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

/**
 * Supervises Ds4Bridge.exe: a small raw-HID reader for DualShock 4 that works without DS4Windows.
 * During a game it can also drive a virtual XInput pad (ViGEmBus) that never receives Share/PS,
 * and mute it (neutral input) while the launcher or Quick Resume is in front.
 */
class Ds4Bridge extends EventEmitter {
  constructor({ resourcesPath, appRoot, enabled = true }) {
    super();
    this.candidates = [
    resourcesPath ? path.join(resourcesPath, 'bin', 'Ds4Bridge.exe') : null,
    path.join(appRoot, 'resources', 'bin', 'Ds4Bridge.exe')].
    filter(Boolean);
    this.enabled = enabled;
    this.proc = null;
    this.stopped = false;
    this.restartTimer = null;
    this.connected = false;
    this.transport = '';
    this.battery = -1;
    this.charging = false;
    this.lastError = null;
    // Desired virtual pad state, re-applied after every bridge (re)start.
    this.wantVpad = false;
    this.wantMute = false;
    this.vpadActive = false;
    this.vpadMuted = false;
    this.vpadError = null;
  }

  writeCommand(line) {
    const p = this.proc;
    if (!p || !p.stdin || p.stdin.destroyed || !p.stdin.writable) return false;
    try {
      p.stdin.write(`${line}\n`);
      return true;
    } catch {
      return false;
    }
  }

  applyDesired() {
    this.writeCommand(this.wantMute ? 'mute on' : 'mute off');
    this.writeCommand(this.wantVpad ? 'vpad on' : 'vpad off');
  }

  /** Plug/unplug the virtual XInput pad the game reads while the real DS4 is hidden. */
  setVirtualPad(on) {
    this.wantVpad = Boolean(on);
    this.writeCommand(this.wantVpad ? 'vpad on' : 'vpad off');
  }

  /** Mute: the game receives a neutral pad (no buttons, centred sticks). */
  setMute(on) {
    this.wantMute = Boolean(on);
    this.writeCommand(this.wantMute ? 'mute on' : 'mute off');
  }

  resolvePath() {
    return this.candidates.find((p) => fs.existsSync(p)) || null;
  }

  getInfo() {
    return {
      available: Boolean(this.resolvePath()),
      exePath: this.resolvePath(),
      connected: this.connected,
      transport: this.transport,
      battery: this.battery,
      charging: this.charging,
      lastError: this.lastError,
      vpad: { wanted: this.wantVpad, active: this.vpadActive, muted: this.vpadMuted, error: this.vpadError }
    };
  }

  start() {
    if (!this.enabled || this.proc) return;
    const exe = this.resolvePath();
    if (!exe) {
      this.lastError = T("Ds4Bridge.exe не найден");
      this.emit('event', { t: 'bridge', available: false, error: this.lastError });
      return;
    }
    this.stopped = false;
    try {
      // stdin carries commands; when the launcher dies stdin closes and the bridge unplugs the virtual pad.
      this.proc = spawn(exe, ['--commands'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: path.dirname(exe) });
      this.proc.stdin.on('error', () => {/* bridge exited */});
    } catch (err) {
      this.lastError = err.message;
      this.scheduleRestart();
      return;
    }
    this.emit('event', { t: 'bridge', available: true, ready: false });

    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed[0] !== '{') return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (msg.t === 'bridge') {
        this.applyDesired();
        this.emit('event', { t: 'bridge', available: true, ready: true });
      } else if (msg.t === 'vpad') {
        this.vpadActive = Boolean(msg.active);
        this.vpadMuted = Boolean(msg.muted);
        this.vpadError = msg.error || null;
        this.emit('vpad', { active: this.vpadActive, muted: this.vpadMuted, error: this.vpadError });
      } else if (msg.t === 'device') {
        this.connected = Boolean(msg.connected);
        this.transport = msg.connected ? msg.transport || '' : '';
        if (!msg.connected) {
          this.battery = -1;
          this.charging = false;
        }
        this.emit('event', msg);
      } else if (msg.t === 'state') {
        this.connected = true;
        this.transport = msg.transport || this.transport;
        this.battery = msg.battery;
        this.charging = msg.charging;
        this.emit('event', msg);
      }
    });
    this.proc.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) this.lastError = text.slice(0, 300);
    });
    this.proc.on('error', (err) => {
      this.lastError = err.message;
    });
    const child = this.proc;
    child.on('exit', () => {
      try {rl.close();} catch {/* ignore */}
      // A process replaced by restart() must not reset the state of the new one.
      if (this.proc !== child) return;
      this.proc = null;
      this.vpadActive = false;
      if (this.connected) {
        this.connected = false;
        this.transport = '';
        this.emit('event', { t: 'device', connected: false, name: 'DualShock 4' });
      }
      if (!this.stopped) this.scheduleRestart();
    });
  }

  scheduleRestart() {
    if (this.stopped || this.restartTimer) return;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, 2000);
  }

  /**
   * Built-in DS4 off: unplug the virtual pad, stop the bridge and start it again,
   * so the launcher re-opens the controller from scratch without the virtual pad.
   */
  restart({ delayMs = 700, killAfterMs = 1500 } = {}) {
    return new Promise((resolve) => {
      if (this.restartTimer) {
        clearTimeout(this.restartTimer);
        this.restartTimer = null;
      }
      this.wantVpad = false;
      this.wantMute = false;
      const old = this.proc;
      const begin = () => {
        setTimeout(() => {
          this.stopped = false;
          this.start();
          resolve({ ok: Boolean(this.proc) });
        }, delayMs);
      };
      if (!old) {
        begin();
        return;
      }
      // Keeps the exit handler from scheduling its own restart.
      this.stopped = true;
      this.writeCommand('vpad off');
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(killTimer);
        if (this.proc === old) {
          this.proc = null;
          this.vpadActive = false;
        }
        if (this.connected) {
          this.connected = false;
          this.transport = '';
          this.emit('event', { t: 'device', connected: false, name: 'DualShock 4' });
        }
        begin();
      };
      old.once('exit', finish);
      // Closing stdin makes the bridge unplug the virtual pad and exit by itself.
      try {old.stdin.end();} catch {/* ignore */}
      const killTimer = setTimeout(() => {
        try {old.kill();} catch {/* ignore */}
        setTimeout(finish, 300);
      }, killAfterMs);
    });
  }

  stop() {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      try {this.proc.kill();} catch {/* ignore */}
      this.proc = null;
    }
  }
}

module.exports = { Ds4Bridge };