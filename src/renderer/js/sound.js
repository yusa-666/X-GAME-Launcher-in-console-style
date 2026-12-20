/* X-GAME — original console sound identity (WebAudio, no audio files needed).
 *
 * Short, rounded sine/triangle ticks with a muted low end, a soft air layer on section
 * changes and a tiny room tail: crisp enough for console navigation, calm at low volume
 * and never piercing when the D-pad repeats quickly. */
(function () {
  const Sound = {
    enabled: true,
    ctx: null,
    master: null,
    masterLevel: 0.17,
    gameMuted: false, // while a game is in the foreground the launcher is silent

    /** Mute/unmute the whole launcher instantly (used while a game is running). */
    setGameMuted(muted) {
      const next = Boolean(muted);
      this.gameMuted = next;
      if (!this.master || !this.ctx) return;
      try {
        const t = this.ctx.currentTime;
        const g = this.master.gain;
        g.cancelScheduledValues(t);
        g.setTargetAtTime(next ? 0 : this.masterLevel, t, 0.015);
      } catch {/* ignore */}
    },

    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      }
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      try {
        this.ctx = new Ctor();
        const ctx = this.ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.gameMuted ? 0 : this.masterLevel;
        this.master.connect(ctx.destination);
      } catch {
        this.ctx = null;
      }
      return Boolean(this.ctx);
    },

    tone(freq, start, dur, type = 'sine', gain = 0.5, endFreq = null, attack = 0.012) {
      if (!this.ctx) return;
      const t0 = this.ctx.currentTime + start;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    },

    /** Filtered noise sweep: air/riser/impact textures for the startup sequence. */
    noise(start, dur, gain = 0.06, filterType = 'bandpass', freqStart = 200, freqEnd = 3200, q = 0.8, attack = 0.5) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const t0 = ctx.currentTime + start;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(Math.max(20, freqStart), t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.8));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    },

    /** Warm bell: fundamental plus quiet upper partials that decay faster. */
    bell(freq, start, dur = 0.4, gain = 0.3) {
      this.tone(freq, start, dur, 'sine', gain);
      this.tone(freq * 2, start, dur * 0.5, 'sine', gain * 0.22);
      this.tone(freq * 3, start, dur * 0.3, 'sine', gain * 0.07);
    },

    play(name) {
      if (!this.enabled || this.gameMuted) return;
      if (!this.ensure()) return;
      switch (name) {
        case 'move': // focus tick
          this.tone(1480, 0, 0.045, 'triangle', 0.16, 1240);
          this.noise(0, 0.018, 0.035, 'bandpass', 5200, 5200, 1.2, 0.004);
          break;
        case 'select': // confirm
          this.tone(587.33, 0, 0.09, 'sine', 0.3);
          this.tone(880, 0.045, 0.16, 'sine', 0.22);
          break;
        case 'back':
          this.tone(440, 0, 0.16, 'triangle', 0.2, 293.66);
          break;
        case 'open': // dialog / overlay opens
          this.tone(330, 0, 0.22, 'sine', 0.18, 660);
          this.noise(0, 0.09, 0.04, 'bandpass', 2400, 4200, 1.2, 0.01);
          break;
        case 'tab': // section change: same airy sweep as open
          this.tone(330, 0, 0.22, 'sine', 0.15, 660);
          this.noise(0, 0.09, 0.032, 'bandpass', 2400, 4200, 1.2, 0.01);
          break;
        case 'close':
          this.tone(560, 0, 0.2, 'sine', 0.16, 300);
          break;
        case 'toggle':
          this.tone(740, 0, 0.06, 'sine', 0.22);
          this.tone(1110, 0.04, 0.09, 'sine', 0.18);
          break;
        case 'error':
          this.tone(196, 0, 0.14, 'square', 0.09);
          break;
        case 'notify': // toast: soft two-note chime
          this.tone(392, 0, 0.5, 'sine', 0.12);
          this.tone(523.25, 0.13, 0.5, 'sine', 0.09);
          break;
        case 'launch': // game starts
          this.tone(164.8, 0, 0.7, 'sawtooth', 0.07, 659.25);
          this.tone(329.6, 0.06, 0.8, 'sine', 0.06, 1318.5);
          this.tone(82.4, 0.02, 1.0, 'sine', 0.22);
          this.noise(0, 0.5, 0.05, 'bandpass', 500, 5000, 0.7, 0.05);
          break;
        case 'startup': // boot emblem: low warm drone under the logo reveal
          this.tone(73.42, 0, 1.6, 'sine', 0.3, null, 0.25);
          this.tone(146.83, 0.05, 1.4, 'sine', 0.12, null, 0.3);
          this.tone(220, 0.1, 1.2, 'sine', 0.06, null, 0.35);
          break;
        case 'boot': // particles phase / setup finished: slow major bloom with air
          [261.63, 329.63, 392, 523.25].forEach((f, i) => this.tone(f, i * 0.09, 2.2, 'sine', 0.1 - i * 0.012, null, 0.4));
          this.noise(0.2, 1.8, 0.05, 'bandpass', 900, 6500, 0.5, 0.4);
          break;
        default:
          this.tone(880, 0, 0.05, 'sine', 0.18);
      }
    },
  };

  window.XB = window.XB || {};
  window.XB.sound = Sound;
})();
