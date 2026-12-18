'use strict';

/**
 * Built-in DS4 of the launcher (replaces DS4Windows; Ds4Bridge.exe + ViGEmClient.dll ship in resources\bin):
 *   - while any game runs, the real DS4 is hidden with HidHide (only Ds4Bridge may open it) and the game
 *     reads a virtual XInput pad fed by Ds4Bridge, which never forwards Share/PS;
 *   - while the launcher Home or Quick Resume is in front the virtual pad is muted (neutral input) in every game;
 *   - games that need XInput (session.useBuiltinDs4, e.g. Fortnite) keep the virtual pad even without HidHide;
 *   - after such a game ends the virtual pad is unplugged, the DS4 is unhidden and the bridge restarts,
 *     so the controller is re-opened cleanly by the launcher without the built-in DS4.
 * If a third-party DS4Windows is already running (session.externalDs4) it owns the pad and is left alone.
 *
 * engage/release are serialized through one queue and bound to the session that owns the guard:
 * switching games from Quick Resume ends one session and starts the next almost at once, and the
 * release of the old game must never undo (unhide / unplug) the protection of the new one.
 */const { T } = require("./i18n");
const BRIDGE_WAIT_MS = 6000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errText = (err) => err && err.message ? err.message : String(err);

class InputGuard {
  constructor({ bridge, hidhide, simulated = false, log = () => {} }) {
    this.bridge = bridge;
    this.hidhide = hidhide;
    this.simulated = simulated;
    this.log = log;
    this.active = false;
    this.muted = false;
    this.hidden = false;
    this.needsDs4 = false;
    this.owner = null;
    this.queue = Promise.resolve();
    this.engaging = null;
    this.engagingPromise = null;
  }

  getInfo() {
    return {
      active: this.active,
      muted: this.muted,
      hidden: this.hidden,
      builtinDs4: this.needsDs4,
      ownerGameId: this.owner ? this.owner.gameId || null : null,
      simulated: this.simulated,
      hidhide: this.hidhide ? this.hidhide.getInfo() : null
    };
  }

  shouldGuard(session) {
    if (!session || session.cancelled || session.finishing) return false;
    if (session.externalDs4) return false;
    return true;
  }

  enqueue(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  async waitForBridge(timeoutMs = BRIDGE_WAIT_MS) {
    if (this.simulated) return true;
    if (!this.bridge) return false;
    const until = Date.now() + timeoutMs;
    while (!this.bridge.connected && Date.now() < until) await delay(100);
    return Boolean(this.bridge.connected);
  }

  /** Called while the session is launching/running. Idempotent per session. */
  engage(session) {
    if (this.active && this.owner === session) return Promise.resolve({ ok: true, already: true });
    if (this.engaging === session && this.engagingPromise) return this.engagingPromise;
    if (!this.shouldGuard(session)) return Promise.resolve({ ok: false, code: 'SKIP' });
    const p = this.enqueue(() => this.doEngage(session));
    this.engaging = session;
    this.engagingPromise = p;
    p.finally(() => {
      if (this.engaging === session) {
        this.engaging = null;
        this.engagingPromise = null;
      }
    }).catch(() => {});
    return p;
  }

  async doEngage(session) {
    if (this.active && this.owner === session) return { ok: true, already: true };
    // A guard still owned by the previous game (Quick Resume switch) is fully released first.
    if (this.active) await this.doRelease('replaced');
    if (!this.shouldGuard(session)) return { ok: false, code: 'SKIP' };

    // After the previous game the bridge may be restarting: wait until it sees the DS4 again.
    if (!(await this.waitForBridge())) {
      this.log({ event: 'input-guard-skip', gameId: session.gameId, code: 'NO_DS4' });
      return { ok: false, code: 'NO_DS4' };
    }
    if (!this.shouldGuard(session)) return { ok: false, code: 'ENDED' };

    const needsDs4 = Boolean(session.useBuiltinDs4);
    try {
      if (!this.simulated) {
        this.bridge.setMute(false);
        this.bridge.setVirtualPad(true);
      }
      const res = this.hidhide ?
      await this.hidhide.engage({ reason: session.gameId || 'game' }) :
      { ok: false, code: 'NO_HIDHIDE' };

      if (session.finishing || session.cancelled) {
        // The session ended while HidHide was being configured.
        if (res.ok && this.hidhide) await this.hidhide.release({ reason: 'ended-during-engage' });
        if (!this.simulated) this.bridge.setVirtualPad(false);
        if (needsDs4 && !this.simulated) await this.restartBridge();
        return { ok: false, code: 'ENDED' };
      }

      if (!res.ok && !needsDs4) {
        // A game that reads the DS4 itself would get the DS4 and the virtual pad at once (double input).
        if (!this.simulated) this.bridge.setVirtualPad(false);
        this.log({ event: 'input-guard-skip', gameId: session.gameId, code: res.code, error: res.error || null });
        return res;
      }

      if (!res.ok && Array.isArray(session.warnings)) {
        session.warnings.push(T("HidHide недоступен: игра получает геймпад от встроенного DS4, но защита от нажатий в лаунчере может работать не полностью."));
      }
      this.active = true;
      this.owner = session;
      this.hidden = Boolean(res.ok);
      this.needsDs4 = needsDs4;
      this.muted = false;
      this.log({ event: 'input-guard-on', gameId: session.gameId, hidden: this.hidden, builtinDs4: needsDs4, simulated: this.simulated });
      return { ok: true, hidden: this.hidden, builtinDs4: needsDs4 };
    } catch (err) {
      this.log({ event: 'input-guard-failed', gameId: session.gameId, error: errText(err) });
      return { ok: false, code: 'ERROR' };
    }
  }

  /** true: the game gets neutral input (launcher Home / Quick Resume in front). */
  setMute(on) {
    const mute = Boolean(on);
    if (!this.active || this.muted === mute) return;
    this.muted = mute;
    if (!this.simulated) this.bridge.setMute(mute);
    this.log({ event: 'input-guard-mute', muted: mute });
  }

  async restartBridge() {
    if (!this.bridge || typeof this.bridge.restart !== 'function') return { ok: false };
    try {
      const res = await this.bridge.restart();
      this.log({ event: 'builtin-ds4-off', restarted: Boolean(res && res.ok) });
      return res;
    } catch (err) {
      this.log({ event: 'builtin-ds4-restart-failed', error: errText(err) });
      return { ok: false };
    }
  }

  /**
   * Releases the guard. With `session` it only releases if that session owns the guard,
   * so a late release of a finished game never touches the protection of the next one.
   */
  release(reason = 'game-end', session = null) {
    return this.enqueue(() => {
      if (session && this.owner && this.owner !== session) {
        return { ok: true, skipped: 'other-session' };
      }
      return this.doRelease(reason);
    });
  }

  async doRelease(reason) {
    if (!this.active) return { ok: true, already: true };
    const restartPad = this.needsDs4;
    const wasHidden = this.hidden;
    const gameId = this.owner ? this.owner.gameId : null;
    this.active = false;
    this.owner = null;
    this.muted = false;
    this.hidden = false;
    this.needsDs4 = false;
    this.log({ event: 'guard-release-begin', reason, wasHidden });
    if (!this.simulated) {
      this.bridge.setMute(false);
      this.bridge.setVirtualPad(false);
    }
    this.log({ event: 'guard-bridge-off' });
    let res = { ok: true };
    try {
      // Unhide first, then restart the bridge so it re-opens the now visible DS4 from scratch.
      if (wasHidden && this.hidhide) res = await this.hidhide.release({ reason });
    } catch (err) {
      res = { ok: false, error: errText(err) };
    }
    this.log({ event: 'guard-hidhide-done', ok: res.ok });
    if (restartPad && !this.simulated) await this.restartBridge();
    this.log({ event: 'input-guard-off', reason, gameId, ok: res.ok, builtinDs4: restartPad });
    return res;
  }
}

module.exports = { InputGuard };