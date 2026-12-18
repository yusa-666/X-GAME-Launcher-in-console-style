/* Unified input: DualShock 4 via native bridge (or Chromium gamepad fallback) + keyboard + mouse hover. */
(function () {
  const XB = window.XB = window.XB || {};

  const REPEAT_DELAY = 380;
  const REPEAT_RATE = 115;
  const STICK_DEADZONE = 0.55;

  const BTN_NAMES = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2', 'share', 'options', 'l3', 'r3', 'ps', 'touchpad', 'up', 'down', 'left', 'right'];
  const DIRS = { up: 'up', down: 'down', left: 'left', right: 'right' };

  const Input = {
    handlers: {},
    enabled: true,
    mode: 'gamepad', // active input device: 'gamepad' | 'keyboard'
    padType: 'playstation', // active gamepad layout: 'playstation' | 'xbox'
    bridgeReady: false,
    bridgeAvailable: false,
    bridgeConnected: false,
    bridgeVpadActive: false,
    bridgeSuspended: false,
    bridgeState: null, // { b:{}, lx, ly, l2, r2 }
    bridgePrev: {},
    bridgeDirHeld: null,
    bridgeDirStart: 0,
    bridgeDirLast: 0,
    bridgeDirStale: false,
    bridgeTransport: '',
    battery: -1,
    charging: false,
    fallbackPad: null,
    fallbackPrev: {},
    fallbackDirHeld: null,
    fallbackDirStart: 0,
    fallbackDirLast: 0,
    fallbackDirStale: false,
    fallbackId: '',
    fallbackPadType: 'playstation',
    fallbackConnected: false,
    statusConnected: false,
    gameLocked: false, // a game is in the foreground: the launcher ignores all input
    pollTimer: null,
    repeatTimer: null,

    init(handlers) {
      this.handlers = handlers || {};
      window.addEventListener('keydown', (e) => this.onKeyDown(e));
      // While the startup splash is up or a game is in the foreground the launcher must ignore input
      // completely: swallowing keys in the capture phase also keeps other listeners from reacting.
      window.addEventListener('keydown', (e) => {
        if (!this.isBlocked()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      }, true);
      document.addEventListener('mousemove', (e) => this.onMouseMove(e), { passive: true });
      window.addEventListener('gamepadconnected', () => {/* picked up by polling */});

      // Bridge events arrive from the main process.
      if (window.xbox && window.xbox.on) {
        window.xbox.on('ds4:event', (msg) => this.onBridgeEvent(msg));
      }

      // Gamepad API fallback polling + repeat engine, ~60 Hz.
      this.pollTimer = setInterval(() => {
        this.pollGamepads();
        this.tickRepeat();
      }, 16);
    },

    setInitialDs4(info) {
      if (!info) return;
      this.bridgeAvailable = Boolean(info.available);
      this.bridgeConnected = Boolean(info.connected);
      this.battery = typeof info.battery === 'number' ? info.battery : -1;
      this.charging = Boolean(info.charging);
      this.bridgeTransport = info.transport || '';
      if (this.bridgeConnected) this.padType = 'playstation';
      this.emitStatus();
    },

    emitStatus() {
      if (!this.handlers.onStatus) return;
      const fb = this.fallbackConnected;
      const connected = this.bridgeConnected || fb;
      const transport = this.bridgeConnected ? this.bridgeTransport : fb ? 'gamepad' : '';
      const battery = this.bridgeConnected ? this.battery : -1;
      const charging = this.bridgeConnected ? this.charging : false;
      const name = this.bridgeConnected ? 'DualShock 4' : fb ? this.fallbackId || T("Геймпад") : '';
      const status = { connected, transport, battery, charging, name, bridgeAvailable: this.bridgeAvailable, bridgeConnected: this.bridgeConnected };
      const sig = `${connected}|${transport}|${battery}|${charging}|${name}|${this.bridgeAvailable}`;
      if (sig === this._lastSig) return;
      this._lastSig = sig;
      this.handlers.onStatus(status);
    },

    onBridgeEvent(msg) {
      if (!msg || !msg.t) return;
      if (msg.t === 'vpad') {
        this.bridgeVpadActive = Boolean(msg.active);
        return;
      }
      if (msg.t === 'bridge') {
        this.bridgeAvailable = msg.available !== false;
        this.bridgeReady = Boolean(msg.ready);
        if (!this.bridgeAvailable) {
          this.bridgeConnected = false;
          this.bridgeState = null;
        }
        this.emitStatus();
        return;
      }
      if (msg.t === 'device') {
        this.bridgeConnected = Boolean(msg.connected);
        this.bridgeTransport = msg.connected ? msg.transport || '' : '';
        if (this.bridgeConnected && !this.bridgeSuspended) this.setPadType('playstation');
        if (!this.bridgeConnected) {
          this.bridgeState = null;
          this.bridgePrev = {};
          this.bridgeDirHeld = null;
          this.battery = -1;
          this.charging = false;
          this.bridgeSuspended = false;
        }
        this.emitStatus();
        return;
      }
      if (msg.t === 'state') {
        this.bridgeConnected = true;
        this.bridgeTransport = msg.transport || this.bridgeTransport;
        if (typeof msg.battery === 'number') this.battery = msg.battery;
        this.charging = Boolean(msg.charging);
        if (this.bridgeSuspended) {
          this.emitStatus();
          return;
        }
        if (this.padType !== 'playstation') this.setPadType('playstation');
        this.bridgeState = { b: msg.b || {}, lx: Number(msg.lx) || 0, ly: Number(msg.ly) || 0, l2: Number(msg.l2) || 0, r2: Number(msg.r2) || 0 };
        this.processBridgeState();
        this.emitStatus();
      }
    },

    processBridgeState() {
      const st = this.bridgeState;
      if (!st) return;
      const prev = this.bridgePrev;
      const cur = {};
      for (const name of BTN_NAMES) {
        if (name === 'up' || name === 'down' || name === 'left' || name === 'right') continue;
        let v = Boolean(st.b[name]);
        // Analog triggers: use the analog value with a 50% threshold to avoid accidental tab switches.
        if (name === 'l2') v = (st.l2 || 0) > 0.5;
        if (name === 'r2') v = (st.r2 || 0) > 0.5;
        cur[name] = v;
        if (v && !prev[name]) this.press(name, 'ds4');
      }
      this.bridgePrev = cur;

      // Direction from D-pad or left stick (dominant axis, hysteresis through deadzone).
      const b = st.b;
      let dir = null;
      if (b.left) dir = 'left';else
      if (b.right) dir = 'right';else
      if (b.up) dir = 'up';else
      if (b.down) dir = 'down';else
      {
        const ax = st.lx;
        const ay = st.ly;
        if (Math.abs(ax) > STICK_DEADZONE || Math.abs(ay) > STICK_DEADZONE) {
          if (Math.abs(ax) >= Math.abs(ay)) dir = ax > 0 ? 'right' : 'left';else
          dir = ay > 0 ? 'down' : 'up';
        }
      }
      this.updateDirection('bridge', dir, REPEAT_DELAY);
    },

    clearFallback() {
      if (!this.fallbackConnected) return;
      this.fallbackConnected = false;
      this.fallbackPad = null;
      this.fallbackId = '';
      this.fallbackPrev = {};
      this.fallbackDirHeld = null;
      this.emitStatus();
    },

    pollGamepads() {
      if (!navigator.getGamepads) return;
      let pads = [];
      try {pads = Array.from(navigator.getGamepads() || []);} catch {return;}
      const active = pads.filter((p) => p && p.connected);
      // The built-in Ds4Bridge reads a DualShock 4 directly (raw HID). Chromium may also expose that
      // same pad as "Wireless Controller"; ignore it there to avoid double input. DualSense is not
      // handled by the bridge and comes through the Gamepad API as a PlayStation pad.
      const isDs4 = (p) => {
        const id = `${p.id || ''}`;
        if (/dualsense|0ce6|ps5/i.test(id)) return false;
        return /054c|dualshock|wireless controller|ps4/i.test(id);
      };
      // The bridge's own virtual XInput pad is only plugged in for a game; never read it here.
      const isBridgeVpad = (p) => this.bridgeVpadActive && /045e|xbox 360|xinput/i.test(`${p.id || ''}`);
      const usable = active.filter((p) => {
        if (isBridgeVpad(p)) return false;
        if (isDs4(p)) {
          if (this.bridgeAvailable && (this.bridgeReady || this.bridgeConnected)) return false;
          return true;
        }
        return true;
      });
      // If another tool (for example DS4Windows) turns the DualShock into an XInput controller,
      // Chromium sees that XInput pad while our bridge also reads the raw DS4: let that pad own
      // input so buttons and glyphs match what Windows actually sees.
      const externalXbox = this.bridgeConnected ? usable.find((p) => this.classifyPad(p) === 'xbox') : null;
      this.bridgeSuspended = Boolean(externalXbox);
      if (externalXbox && this.padType !== 'xbox') this.setPadType('xbox');
      if (this.bridgeConnected && !externalXbox) {
        this.clearFallback();
        return;
      }
      const pad = externalXbox || usable.find((p) => !isDs4(p)) || usable[0] || null;
      if (!pad) {
        this.clearFallback();
        this.bridgeSuspended = false;
        return;
      }
      const padType = this.classifyPad(pad);
      const label = (pad.id || T("Геймпад")).split('(')[0].trim() || T("Геймпад");
      const transport = /bluetooth|wireless/i.test(pad.id || '') && isDs4(pad) ? 'bt' : 'usb';
      if (!this.fallbackConnected || this.fallbackId !== label) {
        this.fallbackConnected = true;
        this.fallbackId = label;
        this.fallbackTransport = transport;
        this.fallbackPrev = {};
        this.fallbackPadType = padType;
        this.setPadType(padType);
        this.emitStatus();
      } else if (this.fallbackPadType !== padType) {
        this.fallbackPadType = padType;
        this.setPadType(padType);
      }
      const btn = (i) => Boolean(pad.buttons[i] && pad.buttons[i].pressed);
      const btns = {
        cross: btn(0), circle: btn(1), square: btn(2), triangle: btn(3),
        l1: btn(4), r1: btn(5), l2: btn(6), r2: btn(7),
        share: btn(8), options: btn(9), l3: btn(10), r3: btn(11),
        ps: btn(16), touchpad: btn(17)
      };
      const prev = this.fallbackPrev;
      for (const name of Object.keys(btns)) {
        if (btns[name] && !prev[name]) this.press(name, 'pad');
      }
      this.fallbackPrev = btns;
      const ax = pad.axes[0] || 0;
      const ay = pad.axes[1] || 0;
      let dir = null;
      if (btn(14)) dir = 'left';else
      if (btn(15)) dir = 'right';else
      if (btn(12)) dir = 'up';else
      if (btn(13)) dir = 'down';else
      if (Math.abs(ax) > STICK_DEADZONE || Math.abs(ay) > STICK_DEADZONE) {
        if (Math.abs(ax) >= Math.abs(ay)) dir = ax > 0 ? 'right' : 'left';else
        dir = ay > 0 ? 'down' : 'up';
      }
      this.updateDirection('fallback', dir, REPEAT_DELAY);
    },

    updateDirection(kind, dir, delay) {
      const heldKey = kind === 'bridge' ? 'bridgeDirHeld' : 'fallbackDirHeld';
      const startKey = kind === 'bridge' ? 'bridgeDirStart' : 'fallbackDirStart';
      const lastKey = kind === 'bridge' ? 'bridgeDirLast' : 'fallbackDirLast';
      const staleKey = kind === 'bridge' ? 'bridgeDirStale' : 'fallbackDirStale';
      const now = performance.now();
      if (dir !== this[heldKey]) {
        this[heldKey] = dir;
        this[startKey] = now;
        this[lastKey] = now;
        if (!dir) {
          this[staleKey] = false;
        } else if (this.isBlocked()) {
          this[staleKey] = true;
        } else {
          this[staleKey] = false;
          this.press(dir, kind === 'bridge' ? 'ds4' : 'pad');
        }
      } else if (!dir) {
        this[staleKey] = false;
      }
    },

    tickRepeat() {
      if (this.isBlocked()) return;
      const now = performance.now();
      const handle = (kind, source) => {
        const heldKey = kind === 'bridge' ? 'bridgeDirHeld' : 'fallbackDirHeld';
        const startKey = kind === 'bridge' ? 'bridgeDirStart' : 'fallbackDirStart';
        const lastKey = kind === 'bridge' ? 'bridgeDirLast' : 'fallbackDirLast';
        const staleKey = kind === 'bridge' ? 'bridgeDirStale' : 'fallbackDirStale';
        const dir = this[heldKey];
        if (!dir || this[staleKey]) return;
        const elapsed = now - this[startKey];
        if (elapsed < REPEAT_DELAY) return;
        if (now - this[lastKey] < REPEAT_RATE) return;
        this[lastKey] = now;
        this.press(dir, source);
      };
      handle('bridge', 'ds4');
      handle('fallback', 'pad');
    },

    classifyPad(pad) {
      const id = `${pad.id || ''} ${pad.vendor || ''} ${pad.product || ''}`;
      if (/054c|dualshock|dualsense|wireless controller|playstation|ps4|ps5/i.test(id)) return 'playstation';
      if (/045e|xbox|xinput|microsoft/i.test(id)) return 'xbox';
      // Unknown standard-mapping gamepad: use the common XInput (A/B/X/Y) layout.
      return 'xbox';
    },

    setMode(mode, padType) {
      const next = mode === 'keyboard' ? 'keyboard' : 'gamepad';
      if (padType === 'xbox' || padType === 'playstation') this.padType = padType;
      if (next === this.mode) {this.applyModeToDOM();return;}
      this.mode = next;
      this.applyModeToDOM();
      if (this.handlers.onModeChange) {
        try {this.handlers.onModeChange(next);} catch (err) {console.error('[input mode]', err);}
      }
    },

    setPadType(type) {
      const next = type === 'xbox' ? 'xbox' : 'playstation';
      if (this.padType === next) {this.applyModeToDOM();return;}
      this.padType = next;
      this.applyModeToDOM();
      if (this.handlers.onModeChange) {
        try {this.handlers.onModeChange(this.mode);} catch (err) {console.error('[input pad]', err);}
      }
    },

    applyModeToDOM() {
      if (typeof document === 'undefined' || !document.body) return;
      const keyboard = this.mode === 'keyboard';
      const xbox = this.padType === 'xbox';
      document.body.classList.toggle('input-keyboard', keyboard);
      document.body.classList.toggle('pad-xbox', !keyboard && xbox);
      document.body.classList.toggle('pad-playstation', !keyboard && !xbox);
      // Fixed badges on the profile picker and setup wizard (who.js / setup.js).
      const map = keyboard ?
      { cross: 'Enter', circle: 'Esc', square: 'F', triangle: 'T' } :
      xbox ?
      { cross: 'A', circle: 'B', square: 'X', triangle: 'Y' } :
      { cross: '✕', circle: '○', square: '□', triangle: '△' };
      const bySymbol = { '✕': 'cross', '○': 'circle', '□': 'square', '△': 'triangle', 'A': 'cross', 'B': 'circle', 'X': 'square', 'Y': 'triangle', 'Enter': 'cross', 'Esc': 'circle', 'F': 'square', 'T': 'triangle' };
      document.querySelectorAll('.who-key').forEach((el) => {
        let id = el.getAttribute('data-glyph');
        if (!id) {
          id = bySymbol[el.textContent.trim()] || '';
          if (id) el.setAttribute('data-glyph', id);
        }
        if (!id || !map[id]) return;
        const label = map[id];
        if (el.textContent !== label) el.textContent = label;
        el.classList.toggle('wide', label.length > 1);
      });
    },

    setGameLocked(locked) {
      const next = Boolean(locked);
      if (next === this.gameLocked) return;
      this.gameLocked = next;
      if (!next) return;
      // Directions held when the game takes over stay "stale" until the stick is released,
      // so minimizing the game later never replays a held direction.
      if (this.bridgeDirHeld) this.bridgeDirStale = true;
      if (this.fallbackDirHeld) this.fallbackDirStale = true;
      this._lastMouse = null;
    },

    isBooting() {
      const app = typeof document !== 'undefined' ? document.getElementById('app') : null;
      return Boolean(app && app.classList.contains('booting'));
    },

    isBlocked() {
      return this.isBooting() || this.gameLocked;
    },

    press(name, source) {
      if (!this.enabled || this.isBlocked()) return;
      const padType = source === 'ds4' ? 'playstation' : source === 'pad' ? this.fallbackPadType : undefined;
      this.setMode(source === 'key' ? 'keyboard' : 'gamepad', padType);
      if (this.handlers.onAction) this.handlers.onAction(name, source);
    },

    onKeyDown(e) {
      if (this.isBlocked()) return;
      this.setMode('keyboard');
      // Let the app consume text input (search field, virtual keyboard) before mapping controller actions.
      if (this.handlers.onRawKey) {
        try {
          if (this.handlers.onRawKey(e) === true) return;
        } catch (err) {
          console.error('[input raw key]', err);
        }
      }
      if (e.repeat) {
        // Only allow held arrow keys to navigate with the system repeat rate.
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      }
      const k = e.key;
      const lower = k.length === 1 ? k.toLowerCase() : k;
      let handled = true;
      if (k === 'ArrowUp' || lower === 'w') this.press('up', 'key');else
      if (k === 'ArrowDown' || lower === 's') this.press('down', 'key');else
      if (k === 'ArrowLeft' || lower === 'a') this.press('left', 'key');else
      if (k === 'ArrowRight' || lower === 'd') this.press('right', 'key');else
      if (k === 'Enter' || k === ' ') this.press('cross', 'key');else
      if (k === 'Backspace' || k === 'Escape') this.press('circle', 'key');else
      if (lower === 'q' || k === 'PageUp') this.press('l1', 'key');else
      if (lower === 'e' || k === 'PageDown') this.press('r1', 'key');else
      if (lower === 'f') this.press('square', 'key');else
      if (lower === 't') this.press('triangle', 'key');else
      if (lower === 'g') this.press('ps', 'key');else
      if (lower === 'c') this.press('share', 'key');else
      if (k === 'F10' || k === 'ContextMenu') this.press('options', 'key');else
      handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    },

    onMouseMove(e) {
      if (this.isBlocked()) return;
      // Chromium re-dispatches synthetic mousemove events when layout changes under a stationary cursor.
      // Only react to real mouse motion so overlays opening/closing do not steal controller focus.
      const last = this._lastMouse;
      this._lastMouse = { x: e.clientX, y: e.clientY };
      if (last && Math.abs(last.x - e.clientX) <= 1 && Math.abs(last.y - e.clientY) <= 1) return;
      this.setMode('keyboard');
      const target = e.target && e.target.closest ? e.target.closest('[data-focus]') : null;
      if (!target) return;
      const Focus = XB.Focus;
      if (!Focus || !Focus.isTop(target)) return;
      if (Focus.currentEl === target) return;
      if (this._hoverSoundAt && performance.now() - this._hoverSoundAt < 60) {/* throttle */}
      Focus.focusEl(target, { sound: false, scroll: false });
    }
  };

  XB.Input = Input;
})();