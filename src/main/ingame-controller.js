'use strict';const { T } = require("./i18n");

const { EventEmitter } = require('events');
const pm = require('./process-manager');

const EDGE_BUTTONS = ['share', 'ps'];
const ACTION_COOLDOWN_MS = 450;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * In-game console experience, driven by Ds4Bridge events that reach the main process
 * even while the game has focus:
 *   PS     game -> launcher Home (game minimized), Home -> back to the game
 *   Share  toggles the Quick Resume overlay (separate always-on-top process) over the game
 *
 * The game is never frozen. Modes: idle (no running game) | game (game in front) | home (launcher in front).
 */
class InGameController extends EventEmitter {
  constructor({
    sessions,
    showLauncher,
    stepAside,
    send,
    overlay = null,
    getQuickResumeData = null,
    inputGuard = null,
    log = () => {}
  }) {
    super();
    this.sessions = sessions;
    this.showLauncherHook = showLauncher;
    this.stepAsideHook = stepAside;
    this.send = send;
    this.overlay = overlay;
    this.getQuickResumeData = getQuickResumeData;
    this.inputGuard = inputGuard;
    this.log = log;
    this.mode = 'idle';
    this.prev = {};
    this.busy = false;
    this.lastActionAt = 0;
    this.sessionKey = null;

    this.onSessionState = this.onSessionState.bind(this);
    this.sessions.on('state', this.onSessionState);
    if (this.overlay && typeof this.overlay.on === 'function') {
      this.overlay.on('action', (payload) => this.onOverlayAction(payload));
      this.overlay.on('closed', () => this.emitState());
    }
  }

  /** The running session, or null while preparing/launching/restoring/idle. */
  get active() {
    const a = this.sessions && this.sessions.active;
    return a && a.phase === 'running' && !a.finishing ? a : null;
  }

  overlayOpen() {
    return Boolean(this.overlay && this.overlay.isOpen());
  }

  getState() {
    const a = this.active;
    return {
      mode: this.mode,
      overlayOpen: this.overlayOpen(),
      gameId: a ? a.gameId : null,
      title: a && a.game ? a.game.title : ''
    };
  }

  /** The game hears the pad only while it is in front and Quick Resume is closed. */
  syncInputMute() {
    if (!this.inputGuard) return;
    const mute = this.mode === 'home' || this.overlayOpen();
    try {this.inputGuard.setMute(mute);} catch {/* ignore */}
  }

  emitState() {
    this.syncInputMute();
    const state = this.getState();
    try {this.send('ingame:state', state);} catch {/* ignore */}
    this.emit('state', state);
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.emitState();
  }

  // ---------- session lifecycle ----------

  onSessionState(state) {
    const phase = state && state.phase;
    // Hide the DS4 as soon as the game is being started (after the built-in DS4 decision in "preparing"),
    // so the game enumerates only the virtual pad from the very beginning.
    if (this.inputGuard && phase && !['idle', 'preparing', 'restoring', 'finished'].includes(phase)) {
      const s = this.sessions && this.sessions.active;
      if (s) {
        Promise.resolve(this.inputGuard.engage(s)).then(() => this.syncInputMute()).catch(() => {});
      }
    }
    if (this.inputGuard && (phase === 'idle' || phase === 'restoring')) {
      // Bound to the ending session: after a Quick Resume switch it must not release the next game's guard.
      const ending = phase === 'restoring' ? this.sessions && this.sessions.active || null : null;
      Promise.resolve(this.inputGuard.release(phase, ending)).then(() => this.syncInputMute()).catch(() => {});
    }
    if (phase === 'running') {
      const key = `${state.gameId}:${state.runningSince || ''}`;
      if (this.sessionKey === key) return;
      this.sessionKey = key;
      this.prev = {};
      this.setMode('game');
      if (this.overlay) {
        // The overlay process starts together with the game so Share opens it instantly.
        Promise.resolve(this.overlay.start(this.buildContext())).catch((err) => {
          this.log({ event: 'quick-resume-start-failed', error: err && err.message ? err.message : String(err) });
        });
      }
      this.log({ event: 'ingame-start', gameId: state.gameId });
      return;
    }
    if (this.sessionKey && phase !== 'running') {
      this.sessionKey = null;
      this.prev = {};
      if (this.overlay) {
        try {this.overlay.stop();} catch {/* ignore */}
      }
      this.setMode('idle');
      this.log({ event: 'ingame-stop', phase });
    }
  }

  // ---------- controller input ----------

  onBridgeEvent(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'device' && !msg.connected) {
      this.prev = {};
      return;
    }
    if (msg.t !== 'state') return;
    const b = msg.b || {};
    const pressed = [];
    for (const name of EDGE_BUTTONS) {
      const v = Boolean(b[name]);
      if (v && !this.prev[name]) pressed.push(name);
      this.prev[name] = v;
    }
    // While Quick Resume is open it receives the whole pad state (it ignores Share/PS itself).
    if (this.overlayOpen()) {
      try {this.overlay.sendInput(msg);} catch {/* ignore */}
    }
    if (this.mode === 'idle' || !this.active) return;
    for (const name of pressed) this.handleButton(name);
  }

  handleButton(name) {
    const now = Date.now();
    if (this.busy || now - this.lastActionAt < ACTION_COOLDOWN_MS) return;
    this.lastActionAt = now;
    if (name === 'share') {
      this.run('share', () => this.toggleQuickResume());
    } else if (name === 'ps') {
      this.run('ps', async () => {
        if (this.overlayOpen()) {
          this.overlay.close();
          if (this.mode !== 'home') await this.goHome('ps');else
          this.emitState();
          return;
        }
        if (this.mode === 'home') await this.resumeGame('ps');else
        await this.goHome('ps');
      });
    }
  }

  async run(label, fn) {
    this.busy = true;
    try {
      await fn();
    } catch (err) {
      this.log({ event: 'ingame-action-failed', action: label, error: err && err.message ? err.message : String(err) });
    } finally {
      this.busy = false;
      this.lastActionAt = Date.now();
    }
  }

  // ---------- actions ----------

  /** PS: minimize the game and show the launcher Home screen. */
  async goHome(reason = 'ps') {
    const s = this.active;
    if (!s) return false;
    s.hidden = false;
    this.setMode('home');
    // The page switches to Home while the launcher is still transparent, so the fade-in shows the final screen.
    this.send('ingame:home', { gameId: s.gameId, title: s.game ? s.game.title : '', reason });
    // The launcher fades in over the game first, then the game is minimized behind the opaque launcher.
    let shown = null;
    try {shown = this.showLauncherHook({ reason });} catch {shown = null;}
    await Promise.resolve(shown).catch(() => null);
    await pm.hideGameWindows({ pids: s.gamePids, names: s.processNames }).catch(() => null);
    this.log({ event: 'ingame-home', gameId: s.gameId, reason });
    return true;
  }

  /** PS on Home / "Продолжить": the launcher steps aside and the game gets focus again. */
  async resumeGame(reason = 'ps') {
    const s = this.active;
    if (!s) return false;
    s.hidden = true;
    this.setMode('game');
    const target = { pids: s.gamePids, names: s.processNames };
    let res = null;
    // The game is restored and focused behind the still opaque launcher, then the launcher fades out over it:
    // the player sees the game appear instead of the desktop between two window animations.
    const reveal = async () => {
      res = await pm.focusGameWindow(target).catch(() => null);
      if (res && res.focused) await delay(140);
    };
    try {await this.stepAsideHook({ reason, beforeFade: reveal });} catch {/* ignore */}
    for (let i = 0; i < 3 && !(res && res.focused); i++) {
      if (i) await delay(220);
      res = await pm.focusGameWindow(target).catch(() => null);
    }
    this.send('ingame:resumed', { gameId: s.gameId, focused: Boolean(res && res.focused) });
    this.log({ event: 'ingame-resume', gameId: s.gameId, reason, focused: Boolean(res && res.focused) });
    return Boolean(res && res.focused);
  }

  async toggleQuickResume() {
    if (!this.overlay) return;
    if (this.overlayOpen()) {
      this.overlay.close();
      this.emitState();
      return;
    }
    await this.overlay.open(this.buildContext());
    this.emitState();
    this.log({ event: 'quick-resume-open', mode: this.mode });
  }

  buildContext() {
    const s = this.sessions && this.sessions.active;
    const game = s && s.game ? s.game : null;
    let extra = {};
    try {extra = this.getQuickResumeData && this.getQuickResumeData() || {};} catch {extra = {};}
    return {
      mode: this.mode,
      running: game ? {
        gameId: s.gameId,
        title: game.title || '',
        cover: game.coverDataUrl || game.cover || '',
        hero: game.heroDataUrl || game.hero || '',
        accent: game.accent || '',
        startedAt: s.startedAt || null,
        runningSince: s.runningSince || null
      } : null,
      recent: Array.isArray(extra.recent) ? extra.recent.filter((g) => !game || g.id !== s.gameId).slice(0, 8) : [],
      profile: extra.profile || null,
      capture: extra.capture || null,
      unread: Number.isFinite(extra.unread) ? extra.unread : 0,
      pad: extra.pad || null,
      language: extra.language === 'ru' ? 'ru' : 'en'
    };
  }

  /** Actions chosen in the Quick Resume overlay. */
  onOverlayAction(payload) {
    const action = payload && payload.action;
    const gameId = payload && payload.gameId;
    if (!action) return;
    this.run(`overlay:${action}`, async () => {
      if (this.overlay) this.overlay.close();
      if (!this.active) {this.emitState();return;}
      if (action === 'close') {
        this.emitState();
      } else if (action === 'resume') {
        if (this.mode === 'home') await this.resumeGame('quick-resume');else
        await pm.focusGameWindow({ pids: this.active.gamePids, names: this.active.processNames }).catch(() => null);
        this.emitState();
      } else if (action === 'home') {
        await this.goHome('quick-resume');
      } else if (action === 'switch' && gameId) {
        // Only one game can run here: the launcher asks before closing the current one.
        await this.goHome('quick-resume');
        this.send('ingame:switch', { gameId, fromGameId: this.active ? this.active.gameId : null });
      } else if (action === 'quit') {
        await this.goHome('quick-resume');
        this.send('ingame:quit-request', { gameId: this.active ? this.active.gameId : null });
      }
    });
  }

  // ---------- requests from the launcher UI (IPC) ----------

  requestResume() {
    if (!this.active) return Promise.resolve({ ok: false, error: T("Игра не запущена") });
    return this.resumeGame('ui').then((focused) => ({ ok: true, focused })).catch((err) => ({ ok: false, error: err.message }));
  }

  requestHome() {
    if (!this.active) return Promise.resolve({ ok: false, error: T("Игра не запущена") });
    return this.goHome('ui').then(() => ({ ok: true })).catch((err) => ({ ok: false, error: err.message }));
  }

  dispose() {
    try {this.sessions.off('state', this.onSessionState);} catch {/* ignore */}
    if (this.inputGuard) {
      Promise.resolve(this.inputGuard.release('dispose')).catch(() => {});
    }
    if (this.overlay) {
      try {this.overlay.stop();} catch {/* ignore */}
    }
  }
}

module.exports = { InGameController };
