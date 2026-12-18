'use strict';const { T } = require("./i18n");

const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const net = require('net');
const path = require('path');
const readline = require('readline');

const READY_TIMEOUT_MS = 6000;
const RESTART_DELAY_MS = 1500;
const MAX_RESTARTS = 5;

/**
 * Supervises the separate Quick Resume overlay process (a second X-GAME.exe started with
 * --quick-resume). It starts together with the game, stays hidden and shows a transparent
 * always-on-top panel over the game on demand, without taking focus from the game and without
 * freezing it.
 *
 * Transport: a private named pipe (\\.\pipe\xpc-qr-<pid>-<random>) served by the launcher. The
 * stdin/stdout of a GUI Electron process are not reliable on Windows, a named pipe is.
 *
 * Protocol (JSON lines):
 *   launcher -> overlay: {t:'open',context} {t:'close'} {t:'context',context} {t:'input',msg} {t:'quit'}
 *                        {t:'res',id,result} {t:'notify',item} {t:'recording',recording}
 *   overlay -> launcher: {t:'ready'} {t:'opened'} {t:'closed'} {t:'action',action,gameId} {t:'log',...}
 *                        {t:'req',id,op,args} {t:'shot',path}
 */
class QuickResumeHost extends EventEmitter {
  constructor({ appRoot, isDev, dataDir, log = () => {} }) {
    super();
    this.appRoot = appRoot;
    this.isDev = isDev;
    this.dataDir = dataDir;
    this.log = log;
    this.proc = null;
    this.sock = null;
    this.server = null;
    this.pipePath = '';
    this.ready = false;
    this.opened = false;
    this.wanted = false;
    this.context = null;
    this.restarts = 0;
    this.restartTimer = null;
    this.readyWaiters = [];
  }

  isRunning() {
    return Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null);
  }

  isOpen() {
    return this.isRunning() && this.opened;
  }

  spawnArgs() {
    const args = [];
    // Dev: electron.exe needs the app folder; packaged: X-GAME.exe already is the app.
    if (this.isDev) args.push(this.appRoot);
    args.push('--quick-resume', `--qr-data=${path.join(this.dataDir, 'quick-resume')}`);
    if (this.pipePath) args.push(`--qr-pipe=${this.pipePath}`);
    return args;
  }

  /** Named pipe server; only the first connection (our own child) is accepted. */
  ensureServer() {
    if (this.server) return Promise.resolve(true);
    const pipePath = `\\\\.\\pipe\\xpc-qr-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    return new Promise((resolve) => {
      const server = net.createServer((socket) => this.onConnection(socket));
      server.on('error', (err) => {
        this.log({ event: 'quick-resume-pipe-error', error: err.message });
        if (this.server === server) {this.server = null;this.pipePath = '';}
        resolve(false);
      });
      server.listen(pipePath, () => {
        this.server = server;
        this.pipePath = pipePath;
        resolve(true);
      });
    });
  }

  onConnection(socket) {
    if (this.sock && !this.sock.destroyed) {
      // Something else connected to our pipe: refuse it.
      socket.destroy();
      return;
    }
    this.sock = socket;
    socket.setEncoding('utf8');
    socket.on('error', (err) => {
      this.log({ event: 'quick-resume-pipe-error', error: err.message });
    });
    const rl = readline.createInterface({ input: socket });
    rl.on('error', (err) => {
      this.log({ event: 'quick-resume-readline-error', error: err.message });
    });
    rl.on('line', (line) => this.onLine(line));
    socket.on('close', () => {
      try {rl.close();} catch {/* ignore */}
      if (this.sock === socket) this.sock = null;
      const wasOpen = this.opened;
      this.ready = false;
      this.opened = false;
      if (wasOpen) this.emit('closed');
    });
  }

  /** Starts the overlay process (hidden). Safe to call repeatedly. */
  async start(context) {
    this.wanted = true;
    if (context) this.context = context;
    if (this.isRunning()) {
      if (context) this.write({ t: 'context', context });
      return this.waitReady();
    }
    if (this.restartTimer) {clearTimeout(this.restartTimer);this.restartTimer = null;}
    this.ready = false;
    this.opened = false;
    if (!(await this.ensureServer())) return false;
    if (this.isRunning()) return this.waitReady();
    let child;
    try {
      const env = { ...process.env, XPC_QUICK_RESUME: '1' };
      delete env.ELECTRON_RUN_AS_NODE;
      child = spawn(process.execPath, this.spawnArgs(), {
        cwd: this.appRoot,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
        env
      });
    } catch (err) {
      this.log({ event: 'quick-resume-spawn-failed', error: err.message });
      return false;
    }
    this.proc = child;
    this.log({ event: 'quick-resume-spawn', pid: child.pid });

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text && !/^\[\d+:\d+\//.test(text)) this.log({ event: 'quick-resume-stderr', text: text.slice(0, 300) });
    });
    child.on('error', (err) => this.log({ event: 'quick-resume-error', error: err.message }));
    child.on('exit', (code) => {
      if (this.proc === child) this.proc = null;
      const wasOpen = this.opened;
      this.ready = false;
      this.opened = false;
      if (this.sock) {try {this.sock.destroy();} catch {/* ignore */}this.sock = null;}
      this.flushWaiters(false);
      if (wasOpen) this.emit('closed');
      this.log({ event: 'quick-resume-exit', code });
      if (this.wanted && this.restarts < MAX_RESTARTS) {
        this.restarts += 1;
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (this.wanted) this.start();
        }, RESTART_DELAY_MS);
        if (this.restartTimer.unref) this.restartTimer.unref();
      }
    });
    return this.waitReady();
  }

  onLine(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed || trimmed[0] !== '{') return;
    let msg;
    try {msg = JSON.parse(trimmed);} catch {return;}
    if (msg.t === 'ready') {
      this.ready = true;
      this.restarts = 0;
      if (this.context) this.write({ t: 'context', context: this.context });
      this.flushWaiters(true);
    } else if (msg.t === 'opened') {
      this.opened = true;
      this.emit('opened');
    } else if (msg.t === 'closed') {
      const was = this.opened;
      this.opened = false;
      if (was) this.emit('closed');
    } else if (msg.t === 'action') {
      this.emit('action', { action: String(msg.action || ''), gameId: msg.gameId ? String(msg.gameId) : null });
    } else if (msg.t === 'req') {
      this.onRequest(msg);
    } else if (msg.t === 'shot') {
      this.emit('shot', { path: String(msg.path || '') });
    } else if (msg.t === 'log') {
      const { t, ...rest } = msg;
      this.log({ event: 'quick-resume', ...rest });
    }
  }

  /** Menu request from the overlay (volume, notifications, search, recording): answered via 'request' listeners. */
  onRequest(msg) {
    const id = msg.id;
    let done = false;
    const reply = (result) => {
      if (done) return;
      done = true;
      this.write({ t: 'res', id, result: result && typeof result === 'object' ? result : { ok: false, error: T("Пустой ответ") } });
    };
    if (!this.listenerCount('request')) {
      reply({ ok: false, error: T("Функция недоступна") });
      return;
    }
    try {
      this.emit('request', { op: String(msg.op || ''), args: msg.args && typeof msg.args === 'object' ? msg.args : {} }, reply);
    } catch (err) {
      reply({ ok: false, error: err && err.message ? err.message : String(err) });
    }
  }

  /** New launcher notification: shown as a toast / badge inside Quick Resume. */
  notify(item) {
    if (item) this.write({ t: 'notify', item });
  }

  setRecording(recording) {
    this.write({ t: 'recording', recording: recording || null });
  }

  waitReady() {
    if (this.ready) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w !== waiter);
        resolve(false);
      }, READY_TIMEOUT_MS);
      const waiter = (ok) => {clearTimeout(timer);resolve(ok);};
      this.readyWaiters.push(waiter);
    });
  }

  flushWaiters(ok) {
    const list = this.readyWaiters;
    this.readyWaiters = [];
    for (const w of list) {try {w(ok);} catch {/* ignore */}}
  }

  write(msg) {
    if (!this.sock || this.sock.destroyed || !this.sock.writable) return false;
    const data = `${JSON.stringify(msg)}\n`;
    try {
      // The overlay may exit between the check and the write: report EPIPE here instead of
      // letting it become an uncaught exception (which freezes the launcher with a modal error).
      this.sock.write(data, (err) => {
        if (err) this.log({ event: 'quick-resume-write-error', error: err.message });
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Shows the panel over the game. Starts the process first if it is not running yet. */
  async open(context) {
    if (context) this.context = context;
    const ok = this.isRunning() ? await this.waitReady() : await this.start(context);
    if (!ok) {
      this.log({ event: 'quick-resume-not-ready' });
      return false;
    }
    // Mark open immediately so the pad input is routed to the overlay without waiting for 'opened'.
    this.opened = true;
    this.write({ t: 'open', context: this.context });
    return true;
  }

  close() {
    if (!this.opened) return;
    this.opened = false;
    this.write({ t: 'close' });
    this.emit('closed');
  }

  sendInput(msg) {
    if (!this.opened) return;
    this.write({ t: 'input', msg: { b: msg.b || {}, lx: Number(msg.lx) || 0, ly: Number(msg.ly) || 0 } });
  }

  /** Ends the overlay process together with the game session. */
  stop() {
    this.wanted = false;
    if (this.restartTimer) {clearTimeout(this.restartTimer);this.restartTimer = null;}
    const child = this.proc;
    this.opened = false;
    this.ready = false;
    this.flushWaiters(false);
    if (!child) return;
    this.write({ t: 'quit' });
    const killTimer = setTimeout(() => {
      try {if (child.exitCode === null) child.kill();} catch {/* ignore */}
    }, 1500);
    if (killTimer.unref) killTimer.unref();
  }

  /** Launcher exit: stop the overlay and release the pipe. */
  dispose() {
    this.stop();
    if (this.server) {
      try {this.server.close();} catch {/* ignore */}
      this.server = null;
      this.pipePath = '';
    }
  }
}

module.exports = { QuickResumeHost };