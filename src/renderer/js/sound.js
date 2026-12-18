/* Soft console-style UI sounds (WebAudio, no audio files needed).
 *
 * The palette follows a console guide: short, rounded sine "bells" with warm upper
 * partials, a gentle attack, a low-passed master and a tiny room tail - pleasant
 * at low volume, never piercing, even when navigation clicks repeat quickly. */
(function () {
  const Sound = {
    enabled: true,
    ctx: null,
    master: null,
    masterLevel: 0.3,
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
        // Round off the highs: console UI sounds are soft, never hissy.
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 6200;
        lp.Q.value = 0.2;
        this.master.connect(lp);
        lp.connect(ctx.destination);
        // Small room so blips get a short tail instead of a hard click.
        const delay = ctx.createDelay(0.5);
        delay.delayTime.value = 0.085;
        const damp = ctx.createBiquadFilter();
        damp.type = 'lowpass';
        damp.frequency.value = 2800;
        const fb = ctx.createGain();
        fb.gain.value = 0.2;
        const wet = ctx.createGain();
        wet.gain.value = 0.12;
        lp.connect(delay);
        delay.connect(damp);
        damp.connect(fb);
        fb.connect(delay);
        delay.connect(wet);
        wet.connect(ctx.destination);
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
        case 'move': // focus tick: barely there, repeats often
          this.tone(1174.66, 0, 0.035, 'sine', 0.12);
          this.tone(587.33, 0, 0.03, 'sine', 0.06);
          break;
        case 'select': // A: soft rising fifth
          this.tone(329.63, 0, 0.12, 'triangle', 0.08);
          this.tone(659.25, 0, 0.09, 'sine', 0.22);
          this.bell(987.77, 0.05, 0.32, 0.15);
          break;
        case 'back': // B: gentle fall
          this.tone(493.88, 0, 0.08, 'sine', 0.2, 392);
          this.bell(329.63, 0.06, 0.22, 0.09);
          break;
        case 'open': // menu/dialog opens
          this.tone(523.25, 0, 0.14, 'sine', 0.2, 783.99);
          this.bell(783.99, 0.07, 0.34, 0.13);
          break;
        case 'close':
          this.tone(783.99, 0, 0.12, 'sine', 0.18, 523.25);
          this.bell(523.25, 0.06, 0.28, 0.1);
          break;
        case 'toggle':
          this.tone(1046.5, 0, 0.05, 'sine', 0.16);
          this.tone(1568, 0.015, 0.1, 'sine', 0.07);
          break;
        case 'error': // low, soft "bonk" - no harsh sawtooth
          this.tone(207.65, 0, 0.16, 'triangle', 0.16, 185);
          this.tone(155.56, 0.09, 0.22, 'sine', 0.12, 146.83);
          break;
        case 'notify': // toast: two-note bell
          this.bell(880, 0, 0.55, 0.15);
          this.bell(1174.66, 0.13, 0.8, 0.12);
          break;
        case 'launch': // game starts: rising sparkle over a warm pad
          this.tone(146.83, 0, 0.9, 'triangle', 0.07, 220, 0.15);
          this.bell(293.66, 0.02, 0.35, 0.12);
          this.bell(440, 0.14, 0.45, 0.1);
          this.bell(587.33, 0.28, 0.8, 0.09);
          break;
        case 'startup': // console wake-up: sub swell, low impact, airy riser, dark warm chord
          // Sub-bass floor: an open D/A fifth that swells slowly.
          this.tone(36.71, 0, 8, 'sine', 0.16, null, 1.4);
          this.tone(55, 0.3, 7.5, 'sine', 0.09, null, 1.6);
          // Airy riser into the emblem reveal.
          this.noise(0.2, 4.4, 0.045, 'bandpass', 180, 3200, 0.9, 2.4);
          // Low impact as the emblem locks in.
          this.tone(110, 2.2, 1.6, 'sine', 0.18, 36.71, 0.01);
          this.tone(55, 2.2, 2.6, 'triangle', 0.1, 27.5, 0.02);
          this.noise(2.2, 1.5, 0.07, 'lowpass', 900, 120, 0.7, 0.005);
          // Sparse metallic shimmer with a long tail (quiet, not a jingle).
          this.bell(293.66, 2.7, 3.6, 0.045);
          this.bell(587.33, 3.1, 3.4, 0.03);
          this.bell(880, 3.5, 3.2, 0.02);
          // Dark D-minor bloom over the pedal.
          this.bell(146.83, 3.2, 4.4, 0.09);
          this.bell(174.61, 3.6, 4.1, 0.06);
          this.bell(220, 3.9, 3.9, 0.065);
          this.bell(293.66, 4.3, 3.5, 0.045);
          // Soft high seal, then the tail dies under the UI.
          this.tone(1174.66, 5.2, 2.4, 'sine', 0.012, null, 0.8);
          break;
        case 'boot': // setup finished: slow D-major bloom
          this.tone(73.42, 0, 2.2, 'sine', 0.1, null, 0.4);
          this.tone(110, 0, 2, 'triangle', 0.06, null, 0.35);
          this.tone(146.83, 0, 1.8, 'sine', 0.05, null, 0.3);
          this.bell(369.99, 0.35, 1.4, 0.08);
          this.bell(440, 0.5, 1.5, 0.07);
          this.bell(587.33, 0.7, 1.6, 0.06);
          this.tone(1318.5, 1, 1, 'sine', 0.02);
          break;
        default:
          this.tone(880, 0, 0.05, 'sine', 0.18);
      }
    },
  };

  window.XB = window.XB || {};
  window.XB.sound = Sound;
})();
