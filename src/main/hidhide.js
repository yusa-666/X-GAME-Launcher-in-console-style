'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// DualShock 4 (v1, v2, USB wireless adapter) over USB or Bluetooth.
const DS4_RE = /VID[_&](0002)?054C[_&]PID[_&](05C4|09CC|0BA0)/i;
const BACKUP_FILE = 'hidhide-backup.json';

function cliCandidates() {
  const roots = [process.env.ProgramW6432, process.env.ProgramFiles, 'C:\\Program Files'].filter(Boolean);
  const uniq = [...new Set(roots)];
  return uniq.map((r) => path.join(r, 'Nefarius Software Solutions', 'HidHide', 'x64', 'HidHideCLI.exe'));
}

function parseQuoted(output, flag) {
  const re = new RegExp(`${flag}\\s+"([^"]+)"`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(output))) out.push(m[1]);
  return out;
}

const sameText = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const includesText = (list, v) => list.some((x) => sameText(x, v));

/**
 * Hides the real DualShock 4 from games while a session runs, so they read only the virtual
 * XInput pad driven by Ds4Bridge (which never forwards Share/PS and is muted in the launcher).
 * Only what this guard added is reverted; the user's own HidHide setup is left untouched.
 * A backup file in dataDir lets the next launcher start undo a session interrupted by a crash.
 */
class HidHideGuard {
  constructor({ dataDir, allowApps = [], simulated = false, log = () => {} }) {
    this.dataDir = dataDir;
    // HidHideCLI accepts only fully qualified Windows paths (drive letter + backslashes).
    this.allowApps = allowApps.filter(Boolean).map((p) => path.win32.resolve(String(p).replace(/\//g, '\\')));
    this.simulated = simulated;
    this.log = log;
    this.engaged = null; // { devices, apps, cloakWasOn, simulated }
    this.chain = Promise.resolve();
  }

  get backupPath() {
    return path.join(this.dataDir, BACKUP_FILE);
  }

  cliPath() {
    return cliCandidates().find((p) => fs.existsSync(p)) || null;
  }

  available() {
    return this.simulated || Boolean(this.cliPath());
  }

  getInfo() {
    return {
      available: this.available(),
      simulated: this.simulated,
      engaged: Boolean(this.engaged),
      devices: this.engaged ? this.engaged.devices.length : 0,
    };
  }

  run(args, timeout = 15000) {
    const cli = this.cliPath();
    if (!cli) return Promise.resolve({ ok: false, code: 'NO_HIDHIDE', stdout: '' });
    return new Promise((resolve) => {
      const startedAt = Date.now();
      const child = execFile(cli, args, { windowsHide: true, timeout, encoding: 'utf8' }, (err, stdout, stderr) => {
        // HidHideCLI ends with a failing status (code null / signal) even when the command succeeded,
        // so only a failed start (ENOENT/EACCES…) or a real timeout counts as an error;
        // results are verified by output and by re-reading the state.
        const timedOut = Boolean(err) && Date.now() - startedAt >= timeout - 50;
        const failed = Boolean(err && (typeof err.code === 'string' || timedOut));
        resolve({
          ok: !failed,
          code: failed ? (timedOut ? 'TIMEOUT' : err.code) : 0,
          exitCode: err ? err.code : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || '').trim().slice(0, 300),
        });
      });
      // HidHideCLI keeps reading commands from stdin after the arguments: close it so the CLI exits at once.
      try { if (child && child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(); } } catch { /* ignore */ }
    });
  }

  /** Device instance paths of connected DS4 pads as HidHide sees them. */
  async listDs4() {
    const res = await this.run(['--dev-gaming']);
    if (!res.ok) return [];
    const found = [];
    const re = /"deviceInstancePath"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(res.stdout))) {
      let value;
      try { value = JSON.parse(`"${m[1]}"`); } catch { continue; }
      if (DS4_RE.test(value) && !includesText(found, value)) found.push(value);
    }
    return found;
  }

  async readState() {
    const res = await this.run(['--cloak-state', '--dev-list', '--app-list']);
    return {
      ok: res.ok && /--cloak-(on|off)/i.test(res.stdout),
      cloakOn: /--cloak-on/i.test(res.stdout),
      hidden: parseQuoted(res.stdout, '--dev-hide'),
      apps: parseQuoted(res.stdout, '--app-reg'),
    };
  }

  writeBackup(data) {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.backupPath, JSON.stringify({ at: new Date().toISOString(), ...data }, null, 2), 'utf8');
    } catch { /* ignore */ }
  }

  clearBackup() {
    try { fs.rmSync(this.backupPath, { force: true }); } catch { /* ignore */ }
  }

  serialize(fn) {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => {});
    return next;
  }

  /** Hide the DS4 from everything except the bridge. Safe to call twice. */
  engage({ reason = 'game' } = {}) {
    return this.serialize(async () => {
      if (this.engaged) return { ok: true, already: true, devices: this.engaged.devices.length };
      if (this.simulated) {
        this.engaged = { devices: ['SIMULATED'], apps: [], cloakWasOn: false, simulated: true };
        this.log({ event: 'hidhide-engage', simulated: true, reason });
        return { ok: true, simulated: true, devices: 1 };
      }
      if (!this.cliPath()) return { ok: false, code: 'NO_HIDHIDE' };
      const state = await this.readState();
      if (!state.ok) return { ok: false, code: 'HIDHIDE_STATE' };
      const pads = await this.listDs4();
      if (!pads.length) return { ok: false, code: 'NO_DS4' };

      const devices = pads.filter((p) => !includesText(state.hidden, p));
      const apps = this.allowApps.filter((a) => fs.existsSync(a) && !includesText(state.apps, a));
      const args = [];
      for (const a of apps) args.push('--app-reg', a);
      for (const d of devices) args.push('--dev-hide', d);
      if (!state.cloakOn) args.push('--cloak-on');

      const record = { devices, apps, cloakWasOn: state.cloakOn, simulated: false };
      // Backup first: if the launcher dies right after the CLI call, the next start still restores.
      this.writeBackup(record);
      if (args.length) {
        const res = await this.run(args);
        // The exit code is unreliable: confirm that the pad is really hidden and cloaking is on.
        const after = res.ok ? await this.readState() : null;
        const hiddenOk = Boolean(after && after.ok && after.cloakOn && pads.every((p) => includesText(after.hidden, p)));
        if (!hiddenOk) {
          await this.revert(record);
          this.clearBackup();
          this.log({ event: 'hidhide-engage-failed', code: res.code, exitCode: res.exitCode, stderr: res.stderr, stdout: res.stdout.slice(0, 200) });
          return { ok: false, code: 'HIDHIDE_WRITE', error: res.stderr || String(res.code || res.exitCode) };
        }
      }
      this.engaged = record;
      this.log({ event: 'hidhide-engage', reason, devices: devices.length, apps: apps.length, cloakWasOn: state.cloakOn });
      return { ok: true, devices: pads.length };
    });
  }

  async revert(record) {
    if (!record || record.simulated) return { ok: true };
    const args = [];
    for (const d of record.devices || []) args.push('--dev-unhide', d);
    if (!record.cloakWasOn) args.push('--cloak-off');
    for (const a of record.apps || []) args.push('--app-unreg', a);
    if (!args.length) return { ok: true };
    return this.run(args);
  }

  /** Undo exactly what engage() changed. */
  release({ reason = 'game-end' } = {}) {
    return this.serialize(async () => {
      const record = this.engaged;
      if (!record) return { ok: true, already: true };
      const res = await this.revert(record);
      this.engaged = null;
      if (res.ok) this.clearBackup();
      this.log({ event: 'hidhide-release', reason, ok: res.ok, simulated: Boolean(record.simulated), code: res.code || 0 });
      return { ok: res.ok, simulated: Boolean(record.simulated) };
    });
  }

  /** At startup: undo a session left hidden by a crash or forced kill. */
  recover() {
    return this.serialize(async () => {
      let record = null;
      try { record = JSON.parse(fs.readFileSync(this.backupPath, 'utf8')); } catch { return { ok: true, recovered: false }; }
      if (this.simulated) {
        this.clearBackup();
        return { ok: true, recovered: false, simulated: true };
      }
      const res = await this.revert(record);
      if (res.ok) this.clearBackup();
      this.log({ event: 'hidhide-recover', ok: res.ok, devices: (record.devices || []).length });
      return { ok: res.ok, recovered: true };
    });
  }
}

module.exports = { HidHideGuard, DS4_RE };
