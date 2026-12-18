/* X-GAME — animated (ambient) backgrounds and motion preferences. */
(function () {
  const XB = window.XB = window.XB || {};
  const App = () => XB.App;

  const AMBIENTS = [
  { id: 'off', label: T("Выкл.") },
  { id: 'aurora', label: T("Северное сияние") },
  { id: 'waves', label: T("Волны") },
  { id: 'particles', label: T("Частицы") },
  { id: 'nebula', label: T("Туманность") }];


  const PARTICLE_COUNT = 34;

  function iface() {
    const cfg = App() && App().S && App().S.config;
    return cfg && cfg.settings && cfg.settings.interface || {};
  }

  function buildInner(id) {
    switch (id) {
      case 'aurora':
        return '<i class="amb-a1"></i><i class="amb-a2"></i><i class="amb-a3"></i>';
      case 'waves':
        return [1, 2, 3].map((n) => `<svg class="amb-wave amb-wave-${n}" viewBox="0 0 1440 320" preserveAspectRatio="none" aria-hidden="true"><path d="M0,192L60,186.7C120,181,240,171,360,176C480,181,600,203,720,197.3C840,192,960,160,1080,149.3C1200,139,1320,149,1380,154.7L1440,160L1440,320L0,320Z" fill="currentColor"/></svg>`).join('');
      case 'particles':{
          let s = '';
          for (let i = 0; i < PARTICLE_COUNT; i += 1) {
            const x = (Math.random() * 100).toFixed(2);
            const size = (2 + Math.random() * 4).toFixed(1);
            const dur = (14 + Math.random() * 18).toFixed(1);
            const delay = (-Math.random() * 30).toFixed(1);
            const drift = ((Math.random() - 0.5) * 12).toFixed(1);
            s += `<i class="amb-p" style="--x:${x}%;--s:${size}px;--d:${dur}s;--dl:${delay}s;--dx:${drift}vw"></i>`;
          }
          return s;
        }
      case 'nebula':
        return '<i class="amb-n1"></i><i class="amb-n2"></i><i class="amb-n3"></i><i class="amb-stars"></i>';
      default:
        return '';
    }
  }

  const Ambient = {
    LIST: AMBIENTS,
    _current: null,
    _el: null,

    ensureEl() {
      if (this._el && this._el.isConnected) return this._el;
      const host = document.getElementById('bg-root') || document.getElementById('app') || document.body;
      let el = document.getElementById('ambient-bg');
      if (!el) {
        el = document.createElement('div');
        el.id = 'ambient-bg';
        el.setAttribute('aria-hidden', 'true');
      }
      const scrim = host.querySelector('.bg-scrim');
      if (el.parentElement !== host || scrim && el.nextElementSibling !== scrim) {
        host.insertBefore(el, scrim || null);
      }
      this._el = el;
      return el;
    },

    /** Animated background of the active profile (falls back to the old global setting). */
    currentId() {
      const A0 = App();
      const p = A0 && typeof A0.activeProfile === 'function' ? A0.activeProfile() : null;
      let id = String(p && p.animatedBackground || iface().animatedBackground || 'off');
      if (!AMBIENTS.some((a) => a.id === id)) id = 'off';
      return id;
    },

    apply() {
      const s = iface();
      const reduce = Boolean(s.reduceMotion);
      document.documentElement.classList.toggle('reduce-motion', reduce);

      let id = this.currentId();
      if (reduce) id = 'off';

      document.documentElement.classList.toggle('has-ambient', id !== 'off');
      if (id === this._current) return;
      this._current = id;

      const el = this.ensureEl();
      el.classList.add('amb-fading');
      setTimeout(() => {
        el.className = id === 'off' ? '' : `amb amb-${id}`;
        el.innerHTML = buildInner(id);
        requestAnimationFrame(() => el.classList.remove('amb-fading'));
      }, id === 'off' ? 0 : 260);
    },

    /** Pause CSS animations while a game runs or the window is hidden. */
    setPaused(paused) {
      document.documentElement.classList.toggle('ambient-paused', Boolean(paused));
    },

    init() {
      const A0 = App();
      if (A0 && typeof A0.applyConfigUI === 'function' && !A0.__ambientHooked) {
        const orig = A0.applyConfigUI;
        A0.applyConfigUI = function (...args) {
          const r = orig.apply(this, args);
          try {Ambient.apply();} catch (err) {console.error('[ambient]', err);}
          return r;
        };
        A0.__ambientHooked = true;
      }
      this.apply();
      document.addEventListener('visibilitychange', () => this.setPaused(document.hidden));
      try {
        window.xbox.on('config:changed', () => setTimeout(() => this.apply(), 0));
      } catch {/* ignore */}
      try {
        window.xbox.on('window:blur', () => this.setPaused(true));
        window.xbox.on('window:focus', () => this.setPaused(false));
      } catch {/* optional events */}
    }
  };

  XB.Ambient = Ambient;

  function boot() {
    if (App() && App().S && App().S.config) Ambient.init();else
    setTimeout(boot, 120);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);else
  boot();
})();