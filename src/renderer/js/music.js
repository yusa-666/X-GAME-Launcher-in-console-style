/* Per-game Home background music (PS5-style): when a game with assigned music is selected on the
 * Home screen its theme loops softly, crossfading between games. Silent while booting, on other
 * tabs, in the profile/setup screens and while a game is in the foreground. */
(function () {
  const XB = window.XB = window.XB || {};

  const VOLUME = 0.55;
  const FADE_MS = 700;

  const Music = {
    current: null,
    draining: [],
    targetId: null,
    targetFile: '',
    token: 0,
    _loading: false,

    /** True only when the Home screen is showing and no game/foreground gate blocks it. */
    canPlay() {
      const App = XB.App;
      if (!App || !App.S) return false;
      const appEl = document.getElementById('app');
      if (appEl && appEl.classList.contains('booting')) return false;
      if (XB.Overlays && (XB.Overlays.has('who') || XB.Overlays.has('setup'))) return false;
      if (App.S.tab !== 'home') return false;
      if (App.gameGateLocked && App.gameGateLocked()) return false;
      const s = App.S.session || {};
      const phase = s.phase || 'idle';
      const ig = App.S.ingame || {};
      const active = phase !== 'idle' && phase !== 'exited';
      if (active && !(phase === 'running' && ig.mode === 'home')) return false;
      return true;
    },

    trackFor(id) {
      const App = XB.App;
      const g = App && App.game ? App.game(id) : null;
      if (!g || !g.musicFile) return null;
      return { id: g.id, file: g.musicFile };
    },

    /** Re-evaluates the current App state and fades to the right track (or silence). */
    sync() {
      let target = null;
      if (this.canPlay()) target = this.trackFor(XB.App.S.heroId);
      const id = target ? target.id : null;
      const file = target ? target.file : '';
      if (id === this.targetId && file === this.targetFile) {
        if (id && !this.current && !this._loading) this.load(id, file);
        return;
      }
      this.targetId = id;
      this.targetFile = file;
      this.token++;
      this._loading = false;
      if (!id) {this.fadeOut();return;}
      if (this.current && this.current.id === id && this.current.file === file) {
        this.fadeIn(this.current);
        return;
      }
      this.fadeOut();
      this.load(id, file);
    },

    load(id, file) {
      const token = this.token;
      const api = window.xbox && window.xbox.library;
      if (!api || typeof api.musicUrl !== 'function') return;
      this._loading = true;
      api.musicUrl(id).then((res) => {
        if (token !== this.token) return;
        this._loading = false;
        if (!res || !res.ok || !res.url) {
          if (this.targetId === id) {this.targetId = null;this.targetFile = '';}
          return;
        }
        this.start(id, file, res.url);
      }).catch(() => {
        if (token !== this.token) return;
        this._loading = false;
        if (this.targetId === id) {this.targetId = null;this.targetFile = '';}
      });
    },

    start(id, file, url) {
      const audio = new Audio();
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      const entry = { id, file, url, audio, timer: null, leaving: false };
      this.current = entry;
      audio.addEventListener('error', () => {
        if (this.current === entry) {this.current = null;this.targetId = null;this.targetFile = '';}
        this.dispose(entry);
      });
      audio.src = url;
      try {
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {/* ignore */}
      this._fade(entry, VOLUME, FADE_MS);
    },

    _fade(entry, to, duration, done) {
      if (entry.timer) {clearInterval(entry.timer);entry.timer = null;}
      const apply = (v) => {
        try {entry.audio.volume = Math.max(0, Math.min(1, v));} catch {/* ignore */}
      };
      const from = Number(entry.audio.volume) || 0;
      if (!duration || duration <= 0) {
        apply(to);
        if (done) done();
        return;
      }
      const started = performance.now();
      entry.timer = setInterval(() => {
        const t = Math.min(1, (performance.now() - started) / duration);
        apply(from + (to - from) * t);
        if (t >= 1) {
          clearInterval(entry.timer);
          entry.timer = null;
          if (done) done();
        }
      }, 30);
    },

    fadeIn(entry) {
      if (!entry || entry.leaving) return;
      this._fade(entry, VOLUME, FADE_MS);
    },

    fadeOut() {
      const cur = this.current;
      if (!cur) return;
      this.current = null;
      cur.leaving = true;
      this.draining.push(cur);
      this._fade(cur, 0, FADE_MS, () => this.dispose(cur));
    },

    dispose(entry) {
      if (!entry) return;
      if (entry.timer) {clearInterval(entry.timer);entry.timer = null;}
      try {
        entry.audio.pause();
        entry.audio.removeAttribute('src');
        entry.audio.load();
      } catch {/* ignore */}
      const i = this.draining.indexOf(entry);
      if (i >= 0) this.draining.splice(i, 1);
    },

    stop() {
      this.token++;
      this._loading = false;
      this.targetId = null;
      this.targetFile = '';
      this.fadeOut();
    }
  };

  window.addEventListener('beforeunload', () => {
    Music.token++;
    if (Music.current) Music.dispose(Music.current);
    Music.current = null;
    for (const entry of Music.draining.slice()) Music.dispose(entry);
  });

  XB.Music = Music;
})();
