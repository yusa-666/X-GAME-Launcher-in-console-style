/* X-GAME — app core: state, helpers, theme, top bar, hints, input routing, game sessions. */
(function () {
  const XB = window.XB = window.XB || {};
  XB.Sound = XB.Sound || XB.sound;
  const { icon, glyph, Focus, Input, Overlays, Sound, avatars } = XB;

  const TABS = [
  { id: 'home', label: T("Главная"), icon: 'home' },
  { id: 'library', label: T("Библиотека"), icon: 'library' },
  { id: 'search', label: T("Поиск"), icon: 'search' },
  { id: 'media', label: T("Мультимедиа"), icon: 'image' },
  { id: 'settings', label: T("Настройки"), icon: 'settings' }];

  const BACKGROUNDS = [
  { id: 'emerald', label: T("NOVA") },
  { id: 'midnight', label: T("Полночь") },
  { id: 'violet', label: T("Неон") },
  { id: 'ember', label: T("Закат") },
  { id: 'arctic', label: T("Арктика") },
  { id: 'aurora', label: T("Сияние") },
  { id: 'dunes', label: T("Дюны") },
  { id: 'orbit', label: T("Орбита") },
  { id: 'city', label: T("Мегаполис") }];

  const SETTINGS_CATS = [
  { id: 'game', title: T("Игровой режим"), sub: T("Очистка, лаунчеры, фон"), icon: 'bolt' },
  { id: 'ds4', title: T("Геймпад DS4"), sub: T("DualShock 4 и встроенный DS4"), icon: 'gamepad' },
  { id: 'interface', title: T("Интерфейс"), sub: T("Звуки, фон, экран"), icon: 'palette' },
  { id: 'system', title: T("Система"), sub: T("Автозапуск, оболочка, питание"), icon: 'monitor' },
  { id: 'about', title: T("О программе"), sub: T("Версия, справка, клавиши"), icon: 'info' }];

  const LIB_FILTERS = [
  ['all', T("Все")], ['favorites', T("Избранное")],
  ['epic', 'Epic Games'], ['steam', 'Steam'], ['local', T("Локальные")], ['hidden', T("Скрытые")]];

  const EMPTY_SYSTEM = {
    network: { type: 'offline', connected: false, label: T("Нет сети"), ssid: '', signal: 0 },
    bluetooth: { available: false, name: '' },
    audio: { available: false, name: '' }
  };
  const FALLBACK_PROFILE = {
    id: 'p1', name: T("Игрок"), tag: 'XGAME', gamerscore: 0, avatar: 'orb', accent: '#9bf00b',
    background: 'emerald', pinned: [], favorites: [], recent: []
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const cssEsc = (s) => window.CSS && CSS.escape ? CSS.escape(String(s)) : String(s).replace(/["\\]/g, '\\$&');
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const App = {
    TABS, BACKGROUNDS, SETTINGS_CATS, LIB_FILTERS, esc,
    launching: false,
    handledSummaryAt: 0,
    _clockTimer: null,
    _gameBgLayers: null,
    _gameBgFront: 0,
    _gameBgTimer: null,
    _gameBgUrl: '',
    _gameBgGeneration: 0,

    S: {
      app: {}, config: null,
      library: { games: [], counts: { total: 0, installed: 0, epic: 0, steam: 0, local: 0 } },
      system: clone(EMPTY_SYSTEM), ds4: {}, shell: {}, autostart: false, ds4Windows: {},
      wifi: null, bt: null,
      settingsTab: 'game', settingsView: 'root', settingsSub: 0, tab: 'home', session: { phase: 'idle' }, heroId: null,
      libraryFilter: 'all', searchQuery: ''
    },

    // ---------- Formatting & lookups ----------

    fmtNum(n) {
      const v = Math.round(Number(n) || 0);
      return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    },

    formatDuration(ms) {
      const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
      if (total < 60) return T`${total} с`;
      const m = Math.floor(total / 60);
      const s = total % 60;
      if (m < 60) return s ? T`${m} мин ${s} с` : T`${m} мин`;
      const h = Math.floor(m / 60);
      const mm = m % 60;
      return mm ? T`${h} ч ${mm} мин` : T`${h} ч`;
    },

    formatDate(ts) {
      const d = new Date(Number(ts));
      if (!Number.isFinite(d.getTime())) return '—';
      const now = new Date();
      const time = d.toLocaleTimeString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), { hour: '2-digit', minute: '2-digit' });
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      if (sameDay) return T`сегодня, ${time}`;
      const opts = { day: 'numeric', month: 'short' };
      if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
      return `${d.toLocaleDateString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), opts)}, ${time}`;
    },

    initials(title) {
      // Only letters/digits: "Блокнот (тест)" → "БТ", "(demo)" → "D".
      const words = String(title || '?').replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
      if (!words.length) return '?';
      const letters = (words.length > 1 ? words.slice(0, 2) : [Array.from(words[0]).slice(0, 2).join('')]).
      map((w) => Array.from(w)[0] || '').join('');
      return letters.toUpperCase() || '?';
    },


    activeProfile() {
      const cfg = this.S.config;
      if (!cfg || !Array.isArray(cfg.profiles) || !cfg.profiles.length) return FALLBACK_PROFILE;
      return cfg.profiles.find((p) => p.id === cfg.activeProfileId) || cfg.profiles[0] || FALLBACK_PROFILE;
    },

    game(id) {
      const lib = this.S.library || {};
      return (lib.games || []).find((g) => g.id === id) || (lib.hidden || []).find((g) => g.id === id) || null;
    },

    /** A game (Quick Resume, launch screen) is running: the active player cannot change. */
    gameRunning() {
      const s = this.S.session || {};
      return Boolean(s.phase && s.phase !== 'idle' && s.phase !== 'exited');
    },

    heroUrl(g) {
      if (!g) return '';
      if (g.heroDataUrl) return g.heroDataUrl;
      if (g.hero) return `../../${g.hero}`;
      return this.coverUrl(g);
    },

    backgroundUrl(p) {
      const prof = p || this.activeProfile();
      if (prof && typeof prof.backgroundDataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(prof.backgroundDataUrl)) return prof.backgroundDataUrl;
      const id = BACKGROUNDS.some((b) => b.id === (prof && prof.background)) ? prof.background : 'emerald';
      return `../../assets/backgrounds/${id}.svg`;
    },

    coverUrl(g) {
      if (!g) return '';
      if (g.coverDataUrl) return g.coverDataUrl;
      if (g.cover) return `../../${g.cover}`;
      return '';
    },

    logoUrl(g) {
      return g && g.logo ? `../../${g.logo}` : '';
    },

    sourceLabel(g) {
      if (!g) return '';
      if (g.source === 'epic') return 'Epic Games';
      if (g.source === 'steam') return 'Steam';
      if (g.source === 'local') return T("Локальная игра");
      return T("Библиотека");
    },

    /** Search hints are built from the real library (installed + manually added games), not a static catalog. */
    searchSuggestions() {
      const games = this.S.library && this.S.library.games || [];
      const out = [];
      const add = (v) => {
        const s = String(v || '').trim();
        if (s && !out.includes(s)) out.push(s);
      };
      for (const g of games) add(g.title);
      for (const g of games) add(this.sourceLabel(g));
      return out.slice(0, 8);
    },

    // ---------- Toasts & image fallbacks ----------

    greeting() {
      const h = new Date().getHours();
      if (h < 5) return T("Доброй ночи");
      if (h < 12) return T("Доброе утро");
      if (h < 18) return T("Добрый день");
      return T("Добрый вечер");
    },

    toast(msg, type = 'info', sub = '') {
      const root = document.getElementById('toasts');
      if (!root) return;
      const node = document.createElement('div');
      node.className = `toast ${type}`;
      const ic = type === 'error' || type === 'warn' ? 'alert' : type === 'success' ? 'trophy' : 'info';
      node.innerHTML = `<span class="toast-badge">${icon(ic)}</span><div class="toast-text"><div class="toast-title">${esc(msg)}</div>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
      root.appendChild(node);
      while (root.children.length > 4) root.firstElementChild.remove();
      setTimeout(() => {
        node.classList.add('out');
        setTimeout(() => node.remove(), 340);
      }, type === 'error' ? 6500 : 4400);
    },

    actionError(err, fallback = T("Не удалось выполнить действие")) {
      console.error('[xbox action]', err);
      const msg = err && err.message ? err.message : fallback;
      Sound.play('error');
      this.toast(msg || fallback, 'error');
    },

    wireFallbacks(root) {
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll('img[data-fallback]').forEach((img) => {
        if (img.dataset.fbWired === '1') return;
        img.dataset.fbWired = '1';
        const fail = () => {
          if (!img.isConnected) return;
          const kind = img.dataset.fallback;
          if (kind === 'art') {
            const host = img.closest('.tile, .gcard-art, .det-cover, .launch-cover, .al-cover-preview');
            if (host) {
              const span = document.createElement('span');
              span.className = host.classList.contains('tile') ? 'tile-noart' : 'gcard-noart';
              span.textContent = img.dataset.initials || '?';
              img.replaceWith(span);
            } else {
              img.style.display = 'none';
            }
          } else {
            const host = img.closest('.hero-brand, .det-brand');
            if (host) host.classList.add('fallback');else
            img.style.display = 'none';
          }
        };
        img.addEventListener('error', fail, { once: true });
        if (img.complete && img.naturalWidth === 0) setTimeout(fail, 0);
      });
    },

    // ---------- Theme & top bar ----------

    /** The game launched last: running session, then profile recents, then library play stats. */
    lastLaunched(games) {
      const list = games || this.S.library && this.S.library.games || [];
      if (!list.length) return null;
      const s = this.S.session || {};
      if (s.gameId) {
        const running = list.find((g) => g.id === s.gameId);
        if (running) return running;
      }
      const p = this.activeProfile();
      for (const id of p.recent || []) {
        const g = list.find((x) => x.id === id);
        if (g) return g;
      }
      let best = null;
      for (const g of list) {
        if ((Number(g.lastPlayedAt) || 0) > (best ? Number(best.lastPlayedAt) || 0 : 0)) best = g;
      }
      return best && Number(best.lastPlayedAt) ? best : null;
    },

    ensureHero() {
      const p = this.activeProfile();
      const games = this.S.library && this.S.library.games || [];
      let pins = (p.pinned || []).map((id) => games.find((g) => g.id === id)).filter(Boolean);
      if (!pins.length) pins = games.filter((g) => g.installed).slice(0, 8);
      if (!pins.length) pins = games.slice(0, 8);
      const last = this.lastLaunched(games);
      const lastId = last ? last.id : null;
      if (!this.S.heroId || !games.some((g) => g.id === this.S.heroId)) {
        this.S.heroId = lastId || (pins.length ? pins[0].id : null);
      } else if (lastId && lastId !== this._lastLaunchedId && this.S.heroId !== lastId) {
        // A game was just launched or finished: the big Home tile follows it until the user picks another.
        this.S.heroId = lastId;
      }
      this._lastLaunchedId = lastId;
    },

    mixHex(hex, target, amount) {
      const parse = (h) => {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
        if (!m) return [155, 240, 11];
        const n = parseInt(m[1], 16);
        return [n >> 16 & 255, n >> 8 & 255, n & 255];
      };
      const a = parse(hex);
      const b = parse(target);
      const mix = a.map((v, i) => Math.round(v + (b[i] - v) * amount));
      return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    },

    applyTheme() {
      const p = this.activeProfile();
      const accent = /^#[0-9a-f]{6}$/i.test(p.accent || '') ? p.accent : '#9bf00b';
      const root = document.documentElement;
      root.style.setProperty('--accent', accent);
      root.style.setProperty('--accent-bright', this.mixHex(accent, '#ffffff', 0.28));
      const bg = document.getElementById('bg-theme');
      if (bg) {
        bg.style.backgroundImage = `url("${String(this.backgroundUrl(p)).replace(/"/g, '%22')}")`;
      }
    },

    updateGameBg(g, { instant = false } = {}) {
      const root = document.getElementById('bg-root');
      const layers = this._gameBgLayers || [document.getElementById('bg-game'), document.getElementById('bg-game-next')];
      if (!root || layers.some((layer) => !layer)) return;
      this._gameBgLayers = layers;
      const game = g === undefined ? this.game(this.S.heroId) : g;
      const url = game ? this.heroUrl(game) : '';
      const generation = ++this._gameBgGeneration;
      if (this._gameBgTimer) {clearTimeout(this._gameBgTimer);this._gameBgTimer = null;}
      if (!url) {
        layers.forEach((layer) => layer.classList.remove('on', 'is-incoming', 'is-outgoing'));
        this._gameBgUrl = '';
        root.classList.remove('game-active');
        return;
      }
      root.classList.add('game-active');
      if (url === this._gameBgUrl && !instant) return;
      const setImage = (layer) => {layer.style.backgroundImage = `url("${String(url).replace(/"/g, '%22')}")`;};
      const reveal = () => {
        if (generation !== this._gameBgGeneration) return;
        const outgoing = layers[this._gameBgFront];
        const incomingIndex = 1 - this._gameBgFront;
        const incoming = layers[incomingIndex];
        if (instant || !this._gameBgUrl) {
          setImage(outgoing);
          outgoing.classList.add('is-instant');
          outgoing.classList.add('on');
          incoming.classList.remove('on', 'is-incoming', 'is-outgoing');
          void outgoing.offsetWidth;
          requestAnimationFrame(() => outgoing.classList.remove('is-instant'));
        } else {
          setImage(incoming);
          incoming.classList.remove('is-outgoing', 'is-instant');
          incoming.classList.add('is-incoming');
          void incoming.offsetWidth;
          requestAnimationFrame(() => {
            if (generation !== this._gameBgGeneration) return;
            incoming.classList.add('on');
            incoming.classList.remove('is-incoming');
            outgoing.classList.remove('on', 'is-incoming');
            outgoing.classList.add('is-outgoing');
            this._gameBgFront = incomingIndex;
            this._gameBgTimer = setTimeout(() => {
              if (generation === this._gameBgGeneration) outgoing.classList.remove('is-outgoing');
              this._gameBgTimer = null;
            }, 1250);
          });
        }
        this._gameBgUrl = url;
      };
      if (instant || !this._gameBgUrl) {reveal();return;}
      const image = new Image();
      image.onload = reveal;
      image.onerror = reveal;
      image.src = url;
    },

    selectHero(id, opts = {}) {
      const g = this.game(id);
      if (!g) return;
      if (this.S.heroId === id && !opts.force) return;
      this.S.heroId = id;
      if (XB.Music) XB.Music.sync();
      const hero = document.getElementById('hero');
      if (!hero) return;
      hero.innerHTML = XB.Views.heroHTML(g);
      this.wireFallbacks(hero);
      hero.classList.remove('swap');
      void hero.offsetWidth;
      hero.classList.add('swap');
      this.updateGameBg(g);
    },

    renderTopbar() {
      const top = document.getElementById('topbar');
      if (top) {
        top.innerHTML = XB.Views.topbarHTML();
        this.updateClock();
      }
    },

    renderTopbarStatus() {
      const el = document.getElementById('topbar-status');
      if (el) {
        el.innerHTML = XB.Views.statusClusterHTML();
        this.updateClock();
      }
    },

    focusBase(key) {
      const layer = Focus.layer('base');
      if (!layer) return;
      const wanted = key || layer.key || layer.initial;
      layer.initial = wanted;
      Focus.rebind('base', wanted);
    },

    cancelAddLocal() {
      if (Overlays.has('add-local')) {
        Sound.play('back');
        Overlays.close('add-local');
      }
    },

    applyConfigUI() {
      const cfg = this.S.config;
      if (!cfg) return;
      Sound.enabled = cfg.settings.interface.sounds !== false;
      this.ensureHero();
      this.applyTheme();
      this.renderTopbar();
      this.updateClock();
      this.refreshBase();
      this.renderHints();
      this.rerenderDependents();
      if (XB.Music) XB.Music.sync();
    },

    setConfig(cfg, { force = false } = {}) {
      if (!cfg) return false;
      if (!force && this.S.config && cfg.updatedAt && this.S.config.updatedAt === cfg.updatedAt) return false;
      this.S.config = cfg;
      this.applyConfigUI();
      return true;
    },

    setLibrary(lib, { force = false } = {}) {
      if (!lib || !Array.isArray(lib.games)) return false;
      if (!force && this.S.library && lib.generatedAt && this.S.library.generatedAt === lib.generatedAt) return false;
      this.S.library = lib;
      this.applyConfigUI();
      return true;
    },

    setSystem(st) {
      if (!st) return false;
      if (this.S.system && st.updatedAt && this.S.system.updatedAt === st.updatedAt) return false;
      this.S.system = st;
      this.renderTopbarStatus();
      if (Overlays.has('cc')) Overlays.rerender('cc');
      return true;
    },

    setDs4Base(info) {
      if (!info) return;
      this.S.ds4 = Object.assign({}, this.S.ds4 || {}, info);
      this.renderTopbarStatus();
      if (Overlays.has('cc')) Overlays.rerender('cc');
    },

    refreshSystem() {
      if (!window.xbox || !window.xbox.system) return;
      window.xbox.system.refresh().then((res) => {
        if (res && res.ok && res.status) this.setSystem(res.status);
      }).catch(() => {});
    },

    onShellChanged(info) {
      if (!info || typeof info !== 'object') return;
      this.S.shell = info;
      if (Overlays.has('guide')) Overlays.rerender('guide');
      if (Overlays.has('cc')) Overlays.rerender('cc');
      if (this.S.tab === 'settings') this.refreshBase();
      this.renderHints();
      this.refreshSystem();
    },

    startClock() {
      this.updateClock();
      if (this._clockTimer) clearInterval(this._clockTimer);
      this._clockTimer = setInterval(() => this.updateClock(), 1000);
    },

    updateClock() {
      const c = document.getElementById('clock');
      const d = document.getElementById('date');
      if (!c && !d) return;
      const now = new Date();
      const secs = this.S.config && this.S.config.settings.interface.showClockSeconds;
      if (c) c.textContent = now.toLocaleTimeString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), { hour: '2-digit', minute: '2-digit', ...(secs ? { second: '2-digit' } : {}) });
      if (d) d.textContent = now.toLocaleDateString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), { weekday: 'short', day: 'numeric', month: 'short' });
    },

    // ---------- Base view orchestration ----------

    renderView() {
      const view = document.getElementById('view');
      if (!view) return;
      const tab = this.S.tab;
      const appEl = document.getElementById('app');
      if (appEl) appEl.dataset.screen = tab === 'home' ? 'home' : tab === 'settings' ? 'settings' : 'app';
      view.className = 'view ' + (tab === 'home' ? 'view-home' : 'view-scroll');
      view.innerHTML = XB.Views.renderTab(tab);
      this.wireFallbacks(view);
      if (tab === 'home') this.updateGameBg();
    },

    refreshBase() {
      const view = document.getElementById('view');
      if (!view) return;
      const layer = Focus.layer('base');
      const prevKey = layer ? Focus.keyOf(Focus.currentEl) || layer.key : null;
      const scrollTop = view.scrollTop;
      this.renderView();
      view.scrollTop = scrollTop;
      if (!layer) return;
      const has = (k) => Boolean(k && layer.root.querySelector(`[data-focus="${cssEsc(k)}"]`));
      let target = has(prevKey) ? prevKey : XB.Views.initialKey();
      if (!has(target)) target = null;
      layer.initial = target;
      if (target) {
        Focus.rebind('base', target);
      } else {
        layer.key = null;
        Focus.focusInitial(layer, { sound: false, scroll: true });
      }
    },

    setTab(tab) {
      if (!TABS.some((t) => t.id === tab)) return;
      const changed = this.S.tab !== tab;
      this.S.tab = tab;
      if (tab === 'settings' && changed) {this.S.settingsView = 'root';this.S.settingsSub = 0;}
      const appEl = document.getElementById('app');
      if (appEl) {
        appEl.classList.toggle('tab-settings', tab === 'settings');
        appEl.dataset.screen = tab === 'home' ? 'home' : tab === 'settings' ? 'settings' : 'app';
      }
      Sound.play(changed ? 'tab' : 'select');
      const layer = Focus.layer('base');
      this.renderTopbar();
      this.renderView();
      const view = document.getElementById('view');
      if (view) view.scrollTop = 0;
      if (tab !== 'home') {
        const g = document.getElementById('bg-game');
        if (g) g.classList.remove('on');
        const r = document.getElementById('bg-root');
        if (r) r.classList.remove('game-active');
      }
      // «Мультимедиа» always shows a fresh list of screenshots and clips.
      if (tab === 'media' && XB.Media) XB.Media.refresh();
      if (XB.Music) XB.Music.sync();
      if (!layer) return;
      layer.key = null;
      const initial = XB.Views.initialKey(tab);
      layer.initial = initial;
      Focus.rebind('base', initial);
    },

    cycleTab(dir) {
      const idx = TABS.findIndex((t) => t.id === this.S.tab);
      const next = TABS[(idx + dir + TABS.length) % TABS.length];
      if (next) this.setTab(next.id);
    },

    renderHints() {
      const el = document.getElementById('hints');
      if (!el) return;
      if (XB.Input && XB.Input.applyModeToDOM) XB.Input.applyModeToDOM();
      const html = XB.Views.hintsHTML();
      el.innerHTML = html;
      el.classList.toggle('hidden', !html);
    },

    rerenderDependents() {
      ['guide', 'cc', 'profiles', 'profile-edit', 'details'].forEach((id) => {
        if (Overlays.has(id)) {
          try {Overlays.rerender(id);} catch (err) {console.error('[rerender]', id, err);}
        }
      });
    },

    afterLayerChange(action, id) {
      this.renderHints();
      if (id === 'cc') {
        const appEl = document.getElementById('app');
        if (appEl) appEl.classList.toggle('nv-cc-open', action === 'open');
      }
      if (action === 'open' && (id === 'cc' || id === 'guide')) this.refreshSystem();
    },

    renderSearchLive() {
      const view = document.getElementById('view');
      if (!view || this.S.tab !== 'search') return;
      XB.Views.updateSearchLive(view);
      this.wireFallbacks(view);
      const field = view.querySelector('[data-focus="search-field"]');
      const top = Focus.top();
      if (field && top && top.id === 'base' && Focus.currentEl !== field) {
        Focus.focusEl(field, { sound: false, scroll: false });
      }
    },

    onFocus(el, layerId) {
      if (layerId === 'cc') {
        if (XB.Overlays && XB.Overlays.ccOnFocus) XB.Overlays.ccOnFocus(el);
        return;
      }
      if (layerId === 'who') {
        if (XB.Who && XB.Who.onFocus) XB.Who.onFocus(el);
        return;
      }
      if (layerId === 'base' && el) {
        const f = el.dataset.focus || '';
        // NOVA's Settings root list selects the category as the cursor moves over it.
        if (this.S.tab === 'settings' && f.startsWith('set-cat-') && !this._catSwitch) {
          const cat = f.slice('set-cat-'.length);
          if (this.S.settingsTab !== cat) {
            this._catSwitch = true;
            this.S.settingsTab = cat;
            this.refreshBase();
            this._catSwitch = false;
            return;
          }
        }
        if (Focus.scopeOf(el) === 'content' && f) this._lastContentKey = f;
        if (this.S.tab === 'settings' && this.S.settingsView === 'detail' && f.startsWith('set-sub-') && !this._subSwitch) {
          const idx = Math.max(0, parseInt(f.slice('set-sub-'.length), 10) || 0);
          if (this.S.settingsSub !== idx) {
            this._subSwitch = true;
            this.S.settingsSub = idx;
            this.refreshBase();
            this._subSwitch = false;
            return;
          }
        }
        if (f.startsWith('tile-') && el.dataset.arg) this.selectHero(el.dataset.arg);
      }
    },

    /** Visible focusable elements inside a DOM container (same filtering as Focus.focusables). */
    navVisible(root) {
      if (!root) return [];
      return Array.from(root.querySelectorAll('[data-focus]')).filter((e) => Focus.isVisible(e));
    },

    resolver(cur, dir, els, layer) {
      if (!layer || !cur) return null;
      if (layer.id === 'cc') return Overlays.ccResolve(cur, dir);
      if (layer.id === 'who') return XB.Who && XB.Who.resolve ? XB.Who.resolve(cur, dir) : null;
      if (layer.id !== 'base') return null;
      const f = cur.dataset.focus || '';
      const tab = this.S.tab;
      const scope = Focus.scopeOf(cur);
      const view = document.getElementById('view');
      const horizontal = dir === 'left' || dir === 'right';

      // ----- Top bar: horizontal only inside the bar; down returns to the content, up stops -----
      if (scope === 'topbar') {
        if (dir === 'up') return false;
        if (dir === 'down' && tab === 'home') {
          const row = this.navVisible(view ? view.querySelector('#tiles-row') : null);
          const sel = this.S.heroId ? row.find((e) => Focus.keyOf(e) === `tile-${this.S.heroId}`) : null;
          return sel || row[0] || false;
        }
        if (dir === 'down') {
          const content = this.navVisible(view);
          const last = this._lastContentKey ? content.find((e) => Focus.keyOf(e) === this._lastContentKey) : null;
          const initial = content.find((e) => Focus.keyOf(e) === XB.Views.initialKey(tab));
          return last || initial || content[0] || false;
        }
        return null; // left/right: generic row navigation inside the bar (stays at the edges)
      }

      if (scope !== 'content' || !view) return null;

      // ----- Settings: NOVA's two levels (category list -> subcategories + rows) -----
      if (tab === 'settings') {
        const mode = this.S.settingsView === 'detail' ? 'detail' : 'root';
        const navEl = cur.closest('.set-nav');
        const panelEl = cur.closest('#set-panel');
        if (mode === 'root') {
          if (dir === 'left' || dir === 'right') return false;
          if (navEl) {
            const cats = this.navVisible(navEl);
            const idx = cats.indexOf(cur);
            if (dir === 'up') {
              if (idx <= 0) return layer.root.querySelector('[data-focus="tab-settings"]') || false;
              return cats[idx - 1] || false;
            }
            if (dir === 'down') return idx >= 0 && idx < cats.length - 1 ? cats[idx + 1] : false;
          }
          return null;
        }
        if (navEl) {
          const subs = this.navVisible(navEl);
          const idx = subs.indexOf(cur);
          if (dir === 'up') return idx > 0 ? subs[idx - 1] : false;
          if (dir === 'down') return idx >= 0 && idx < subs.length - 1 ? subs[idx + 1] : false;
          if (dir === 'left') return false;
          if (dir === 'right') {
            const panel = document.getElementById('set-panel') || panelEl;
            return this.navVisible(panel)[0] || false;
          }
          return null;
        }
        if (panelEl) {
          const pels = this.navVisible(panelEl);
          const activeSub = document.querySelector(`[data-focus="set-sub-${this.S.settingsSub || 0}"]`);
          if (dir === 'left') {
            const left = Focus.findNext(cur, 'left', pels, { sameScope: false });
            return left || activeSub || false;
          }
          if (dir === 'up') {
            const up = Focus.findNext(cur, 'up', pels, { sameScope: false });
            return up || activeSub || false;
          }
          if (dir === 'down') return Focus.findNext(cur, 'down', pels, { sameScope: false, fallback: true }) || false;
          if (dir === 'right') return Focus.findNext(cur, 'right', pels, { sameScope: false }) || false;
        }
      }

      // ----- Home: top bar <-> tile row <-> hero actions (NOVA zones) -----
      if (tab === 'home') {
        const heroKeys = ['hero-primary', 'hero-details', 'hero-appearance'];
        const heroEls = heroKeys.map((k) => view.querySelector(`[data-focus="${k}"]`)).filter(Boolean);
        const rowEls = this.navVisible(view.querySelector('#tiles-row'));
        const selectedKey = this.S.heroId ? `tile-${this.S.heroId}` : null;
        const selectedTile = selectedKey ? view.querySelector(`#tiles-row [data-focus="${cssEsc(selectedKey)}"]`) : null;
        const firstTile = rowEls[0] || null;
        if (heroKeys.includes(f)) {
          if (dir === 'up') return selectedTile || firstTile || false;
          if (dir === 'down') return false;
          if (horizontal) {
            const idx = heroEls.indexOf(cur);
            const ni = idx + (dir === 'left' ? -1 : 1);
            return ni >= 0 && ni < heroEls.length ? heroEls[ni] : false;
          }
          return false;
        }
        if (f.startsWith('tile-') || f.startsWith('promo-')) {
          if (dir === 'up') return layer.root.querySelector(`[data-focus="tab-${tab}"]`) || false;
          if (dir === 'down') return heroEls[0] || false;
          if (horizontal) {
            const idx = rowEls.indexOf(cur);
            if (dir === 'left' && idx <= 0) return false;
            if (dir === 'right' && idx >= rowEls.length - 1) return false;
            return null; // neighbouring tile in the same row
          }
        }
      }

      // ----- Library: filter chips up to page actions; card grid keeps columns strict downward -----
      if (tab === 'library') {
        if (f.startsWith('lib-filter-') && dir === 'up') {
          const add = view.querySelector('[data-focus="lib-add"]');
          const refresh = view.querySelector('[data-focus="lib-refresh"]');
          const target = add && Focus.isVisible(add) ? add : refresh && Focus.isVisible(refresh) ? refresh : null;
          if (target) return target;
        }
      }

      // ----- Library / Search / Media: card grid keeps columns strict downward -----
      const gridSel = tab === 'media' ? '.media-grid' : tab === 'library' || tab === 'search' ? '.game-grid' : null;
      if (gridSel) {
        const grid = cur.closest(gridSel);
        if (grid && (dir === 'up' || dir === 'down')) {
          const gels = this.navVisible(grid);
          const inGrid = Focus.findNext(cur, dir, gels, { sameScope: false, fallback: false });
          if (inGrid) return inGrid;
          // Moving down never jumps to another column: the cursor stays in its column.
          // Moving up from the first row leaves the grid to the controls above it.
          if (dir === 'down') {
            if (tab === 'search') {
              const web = view.querySelector('[data-focus="search-web"]');
              if (web && Focus.isVisible(web)) return web;
            }
            return false;
          }
        }
        if (grid && dir === 'up' && tab === 'search') {
          // In search results, going up from the first row returns to the search field;
          // otherwise columns without a suggestion directly above would have no way up.
          const field = view.querySelector('[data-focus="search-field"]');
          if (field && Focus.isVisible(field)) return field;
        }
      }

      // ----- Search: field down opens the suggestions row; search-web button below the grid -----
      if (tab === 'search' && f === 'search-field' && dir === 'down') {
        const first = view.querySelector('.suggest-row [data-focus]');
        return first && Focus.isVisible(first) ? first : null;
      }
      if (tab === 'search' && f === 'search-web') {
        if (dir === 'up') {
          // Return to the results grid above (nearest aligned column, or the last card), never into the top bar.
          const grid = view.querySelector('.game-grid');
          const gels = grid ? this.navVisible(grid) : [];
          if (gels.length) {
            const above = Focus.findNext(cur, 'up', gels, { fallback: true });
            if (above) return above;
            return gels[gels.length - 1];
          }
          const field = view.querySelector('[data-focus="search-field"]');
          if (field && Focus.isVisible(field)) return field;
          const lastSug = this.navVisible(view.querySelector('.suggest-row'));
          if (lastSug.length) return lastSug[lastSug.length - 1];
          return false;
        }
        return false;
      }

      // ----- Content: pressing up from the top row moves to the active tab in the top bar -----
      if (dir === 'up') {
        const next = Focus.findNext(cur, 'up', els, { fallback: true });
        if (next) return next;
        return layer.root.querySelector(`[data-focus="tab-${cssEsc(tab)}"]`) || false;
      }

      return null;
    },

    // ---------- Controller & keyboard routing ----------

    onAction(name, source) {
      if (!name) return;
      if (name === 'up' || name === 'down' || name === 'left' || name === 'right') {
        Focus.move(name);
        return;
      }
      const ig = this.S.ingame;
      if (source === 'ds4' && ig && ig.mode && ig.mode !== 'idle') {
        // A game is running: pad PS / Share belong to the in-game controller in the main process
        // (Home / Quick Resume). Keyboard G / C keep their usual launcher meaning.
        if (name === 'ps' || name === 'share' || name === 'touchpad') return;
        // The launcher is behind the game or Quick Resume is open: the pad drives the game/overlay.
        if (ig.mode === 'game' || ig.overlayOpen) return;
      }
      const top = Focus.top();
      const layerId = top ? top.id : null;
      if (name === 'ps') {this.handlePs();return;}
      if (name === 'share' || name === 'touchpad') {this.handleShare();return;}
      if (name === 'l1' || name === 'l2') {if (layerId === 'base') this.cycleTab(-1);return;}
      if (name === 'r1' || name === 'r2') {if (layerId === 'base') this.cycleTab(1);return;}
      if (name === 'circle') {this.goBack();return;}
      if (name === 'triangle') {
        if (layerId === 'base') {
          const el = Focus.currentEl;
          if (this.S.tab === 'search' && el && el.dataset.focus === 'search-field') return;
          this.openSearch();
        }
        return;
      }
      if (name === 'square' || name === 'options') {
        if (layerId === 'who') {if (XB.Who) XB.Who.customize();return;}
        this.openFocusedDetails();
        return;
      }
      if (name === 'cross') {
        const el = Focus.currentEl;
        if (el && top && top.root.contains(el)) this.activate(el, source);
      }
    },

    handlePs() {
      const top = Focus.top();
      if (!top) return;
      const id = top.id;
      if (id === 'guide') {Sound.play('back');Overlays.close('guide');return;}
      if (id === 'base') {Sound.play('open');Overlays.open('guide', {}, 'guide-home');return;}
      if (id === 'cc') {Sound.play('open');Overlays.close('cc');Overlays.open('guide', {}, 'guide-home');}
    },

    handleShare() {
      const top = Focus.top();
      const id = top ? top.id : null;
      if (id === 'cc') {Sound.play('back');Overlays.close('cc');return;}
      if (id === 'base') {Sound.play('open');Overlays.open('cc', {}, 'cc-cleanup');return;}
      if (id === 'guide') {Sound.play('open');Overlays.close('guide');Overlays.open('cc', {}, 'cc-cleanup');}
    },

    goBack() {
      const top = Focus.top();
      if (!top) return;
      if (top.id === 'base') {
        if (this.S.tab === 'settings' && this.settingsBack()) return;
        if (this.S.tab !== 'home') {Sound.play('back');this.setTab('home');}
        return;
      }
      let silent = false;
      if (top.id === 'launch') {
        const inst = Overlays.instance('launch');
        if (inst && (inst.params.phase === 'running' || inst.params.phase === 'restoring' || inst.params.cancelling)) silent = true;
      }
      if (!silent) Sound.play('back');
      Overlays.back(top.id);
    },

    /** NOVA's Settings back stack: rows -> subcategories -> category list -> Home. */
    settingsBack() {
      const S = this.S;
      if (S.settingsView !== 'detail') return false;
      const el = Focus.currentEl;
      const inRows = Boolean(el && el.closest && el.closest('#set-panel'));
      Sound.play('back');
      if (inRows) {
        const sub = document.querySelector(`[data-focus="set-sub-${S.settingsSub || 0}"]`);
        if (sub) Focus.focusEl(sub, { sound: false, scroll: false });
        return true;
      }
      S.settingsView = 'root';
      S.settingsSub = 0;
      this.refreshBase();
      this.focusBase(`set-cat-${S.settingsTab || 'game'}`);
      return true;
    },

    openSearch() {
      const top = Focus.top();
      if (top && top.id === 'base' && this.S.tab === 'search') {
        const field = document.querySelector('#view [data-focus="search-field"]');
        if (field) Focus.focusEl(field, { sound: false });
        return;
      }
      this.setTab('search');
    },

    openFocusedDetails() {
      const top = Focus.top();
      if (!top || top.id !== 'base') return;
      const el = Focus.currentEl;
      let gid = el && el.dataset ? el.dataset.gameId : null;
      if (!gid && el && el.dataset && el.dataset.arg && this.game(el.dataset.arg)) gid = el.dataset.arg;
      if (gid && XB.Actions && XB.Actions.openDetails) {
        Sound.play('select');
        XB.Actions.openDetails(gid);
      }
    },

    activate(el, source) {
      if (!el) return;
      if (el.getAttribute('aria-disabled') === 'true') {Sound.play('error');return;}
      const action = el.dataset.action;
      if (!action) return;
      const fn = XB.Actions && XB.Actions[action];
      if (!fn) {console.warn('[xbox] unknown action:', action);return;}
      try {
        const res = fn.call(XB.Actions, el.dataset.arg, el, source || 'ui');
        if (res && typeof res.catch === 'function') res.catch((err) => this.actionError(err));
      } catch (err) {
        this.actionError(err);
      }
    },

    onRawKey(e) {
      const top = Focus.top();
      if (!top) return false;
      const key = e.key;
      if (top.id === 'keyboard') {
        const inst = Overlays.instance('keyboard');
        if (!inst) return false;
        if (e.ctrlKey || e.altKey || e.metaKey) return false;
        if (key === 'Enter') {e.preventDefault();Sound.play('select');Overlays.vkDone(inst);return true;}
        if (key === 'Tab') {e.preventDefault();Sound.play('toggle');Overlays.vkToggleLang(inst);return true;}
        if (key === 'Backspace') {e.preventDefault();Sound.play('back');Overlays.vkBack(inst);return true;}
        if (key === 'Delete') {e.preventDefault();Sound.play('back');Overlays.vkClear(inst);return true;}
        if (key === 'Escape') return false;
        if (key.length === 1) {e.preventDefault();Sound.play('move');Overlays.vkInsert(inst, key);return true;}
        return false;
      }
      if (top.id === 'base' && this.S.tab === 'search') {
        const onField = Boolean(Focus.currentEl && Focus.currentEl.dataset.focus === 'search-field');
        if (e.ctrlKey || e.altKey || e.metaKey) return false;
        if (key === 'Backspace') {
          e.preventDefault();
          if (!this.S.searchQuery) {Sound.play('error');return true;}
          const chars = Array.from(this.S.searchQuery);
          chars.pop();
          this.S.searchQuery = chars.join('');
          Sound.play('back');
          this.renderSearchLive();
          return true;
        }
        if (key.length === 1) {
          if (key === ' ' && !onField) return false;
          e.preventDefault();
          this.S.searchQuery += key;
          Sound.play('move');
          this.renderSearchLive();
          return true;
        }
        if (key === 'Escape') {
          if (this.S.searchQuery) {
            e.preventDefault();
            this.S.searchQuery = '';
            Sound.play('back');
            this.renderSearchLive();
            return true;
          }
          return false;
        }
        if (key === 'Tab') {e.preventDefault();return true;}
        return false;
      }
      if (key === 'Tab') {e.preventDefault();return true;}
      return false;
    },

    onInputStatus(st) {
      if (!st) return;
      const connected = Boolean(st.connected);
      const was = this._padConnected;
      this._padConnected = connected;
      // The very first status is the state at startup: only real connect/disconnect transitions notify.
      if (was !== undefined && was !== connected && !this.gameGateLocked() && performance.now() > (this._padNotifyAt || 0)) {
        if (connected) this.toast(T("Геймпад подключён"), 'success', st.name || '');
        else this.toast(T("Геймпад отключён"), 'info');
      }
      this.S.ds4 = Object.assign({}, this.S.ds4 || {}, {
        available: st.bridgeAvailable,
        connected: st.connected,
        transport: st.transport,
        battery: st.battery,
        charging: st.charging
      });
      this.renderTopbarStatus();
      if (Overlays.has('cc')) Overlays.rerender('cc');
    },

    // ---------- Mouse helpers ----------

    onDocumentClick(e) {
      const t = e.target;
      if (!t || !t.closest) return;
      const top0 = Focus.top();
      if (t.classList && (t.classList.contains('guide-backdrop') || t.classList.contains('cc-backdrop') || t.classList.contains('nv-cc-dim'))) {
        const id = t.classList.contains('guide-backdrop') ? 'guide' : 'cc';
        if (top0 && top0.id === id) {Sound.play('back');Overlays.close(id);}
        return;
      }
      const el = t.closest('[data-action]');
      if (!el) return;
      const top = Focus.top();
      if (!top || !top.root.contains(el)) return;
      if (Focus.currentEl !== el && el.hasAttribute('data-focus') && Focus.isVisible(el)) {
        Focus.focusEl(el, { sound: false, scroll: false });
      }
      this.activate(el, 'mouse');
    },

    onContextMenu(e) {
      e.preventDefault();
      const top = Focus.top();
      if (!top || top.id !== 'base') return;
      const el = e.target.closest && e.target.closest('[data-game-id]');
      if (el && top.root.contains(el) && XB.Actions && XB.Actions.openDetails) {
        Sound.play('select');
        XB.Actions.openDetails(el.dataset.gameId);
      }
    },

    // ---------- In-game controller events (PS / Quick Resume) ----------

    onIngameHome() {
      if (Overlays.has('guide')) Overlays.close('guide');
      if (Overlays.has('cc')) Overlays.close('cc');
      if (this.S.tab !== 'home') this.setTab('home');
      this.syncGameGate();
      Sound.play('open');
      this.renderHints();
    },

    /** PS transitions: 'enter' = Home fades in over the game, 'leave' = launcher fades out back to the game. */
    onUiTransition(payload) {
      const kind = payload && payload.kind;
      const b = document.body;
      if (!b || kind !== 'enter' && kind !== 'leave') return;
      clearTimeout(this.uiTransitionTimer);
      b.classList.remove('xpc-enter', 'xpc-leave');
      void b.offsetWidth;
      b.classList.add(kind === 'enter' ? 'xpc-enter' : 'xpc-leave');
      this.uiTransitionTimer = setTimeout(() => b.classList.remove('xpc-enter', 'xpc-leave'), kind === 'enter' ? 700 : 900);
    },

    waitSessionIdle(timeoutMs = 30000) {
      return new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          const s = this.S.session || {};
          if (!s.phase || s.phase === 'idle') {resolve(true);return;}
          if (Date.now() - started > timeoutMs) {resolve(false);return;}
          setTimeout(tick, 250);
        };
        tick();
      });
    },

    async onIngameQuit() {
      if (this.ingameBusy) return;
      const s = this.S.session || {};
      if (s.phase !== 'running') return;
      this.ingameBusy = true;
      try {
        this.onIngameHome();
        const title = s.game && s.game.title || this.S.ingame && this.S.ingame.title || T("игру");
        const ok = await Overlays.confirm({
          title: T("Закрыть игру?"),
          message: T`«${title}» будет закрыта. Несохранённый прогресс может быть потерян.`,
          confirmLabel: T("Закрыть игру"),
          cancelLabel: T("Отмена"),
          danger: true
        });
        if (!ok) return;
        const res = await window.xbox.game.stop().catch((err) => ({ ok: false, error: err.message }));
        if (!res || !res.ok && res.code !== 'NO_SESSION') {
          Sound.play('error');
          this.toast(res && res.error || T("Не удалось закрыть игру"), 'error');
        }
      } finally {
        this.ingameBusy = false;
      }
    },

    async onIngameSwitch(payload) {
      const gameId = payload && payload.gameId;
      if (!gameId || this.ingameBusy) return;
      const games = this.S.library && this.S.library.games || [];
      const target = games.find((g) => g.id === gameId);
      if (!target) {this.toast(T("Игра не найдена в библиотеке"), 'error');return;}
      this.ingameBusy = true;
      try {
        this.onIngameHome();
        const s = this.S.session || {};
        const running = s.phase && s.phase !== 'idle';
        if (running) {
          const curTitle = s.game && s.game.title || this.S.ingame && this.S.ingame.title || T("текущая игра");
          const ok = await Overlays.confirm({
            title: T`Переключиться на «${target.title}»?`,
            message: T`«${curTitle}» будет закрыта, затем запустится «${target.title}». Несохранённый прогресс может быть потерян.`,
            confirmLabel: T("Переключиться"),
            cancelLabel: T("Отмена"),
            danger: true
          });
          if (!ok) return;
          const res = await window.xbox.game.stop().catch((err) => ({ ok: false, error: err.message }));
          if (res && !res.ok && res.code !== 'NO_SESSION') {
            Sound.play('error');
            this.toast(res.error || T("Не удалось закрыть текущую игру"), 'error');
            return;
          }
          const idle = await this.waitSessionIdle(30000);
          if (!idle) {
            this.toast(T("Текущая игра ещё закрывается"), 'error', T("Попробуйте запустить игру позже"));
            return;
          }
        }
        await XB.Actions.launchGame(gameId);
      } finally {
        this.ingameBusy = false;
      }
    },

    // ---------- Game session events ----------

    /** While a game is in the foreground the launcher must stay silent and ignore all input. */
    gameGateLocked() {
      const ig = this.S.ingame || {};
      const s = this.S.session || {};
      const active = Boolean(s.phase && s.phase !== 'idle' && s.phase !== 'exited');
      if (ig.overlayOpen && active) return true;
      return active && ig.mode === 'game';
    },

    syncGameGate() {
      const locked = this.gameGateLocked();
      if (this._gameGateLocked !== locked) {
        this._gameGateLocked = locked;
        try {Input.setGameLocked(locked);} catch {/* ignore */}
        try {Sound.setGameMuted(locked);} catch {/* ignore */}
      }
      if (XB.Music) XB.Music.sync();
    },

    onSessionState(state) {
      if (!state) return;
      this.S.session = state.phase === 'idle' ? { phase: 'idle' } : state;
      this.syncGameGate();
      const inst = Overlays.instance('launch');

      if (state.phase === 'idle') {
        this.launching = false;
        const sum = state.summary;
        if (!sum) {this.renderHints();return;}
        if (sum.endedAt && sum.endedAt === this.handledSummaryAt) {this.renderHints();return;}
        this.handledSummaryAt = sum.endedAt || Date.now();
        const matches = Boolean(inst && inst.params.gameId === sum.gameId);

        if (sum.reason === 'failed') {
          const cancelled = sum.error && /отмен/i.test(sum.error) || matches && inst.params.cancelling;
          if (cancelled) {
            if (matches) Overlays.close('launch');
            Sound.play('back');
            this.toast(T("Запуск отменён"), 'info');
          } else if (matches) {
            inst.params.failed = sum.error || T("Не удалось запустить игру");
            inst.params.phase = 'failed';
            inst.params.steps.launch = { status: 'failed', detail: sum.error || '' };
            inst.params.warnings = sum.warnings || [];
            Sound.play('error');
            Overlays.rerender('launch', 'launch-close');
          } else {
            Sound.play('error');
            this.toast(T`Не удалось запустить «${sum.title || T("игру")}»`, 'error', sum.error || '');
          }
        } else {
          if (matches) Overlays.close('launch');
          const stopped = sum.reason === 'stopped';
          const details = [stopped ? T("Остановлено вручную") : sum.reason === 'exited' ? T("Игра закрыта") : T("Сессия завершена")];
          if (sum.durationMs) details.push(T`Длительность: ${this.formatDuration(sum.durationMs)}`);
          if (sum.suspendedCount) details.push(T`Возобновлено helper-процессов: ${sum.suspendedCount}`);
          if (sum.cleanupClosed) details.push(T`Очищено при запуске: ${sum.cleanupClosed}`);
          Sound.play(stopped ? 'back' : 'notify');
          this.toast(T`«${sum.title || T("Игра")}» — сессия завершена`, stopped ? 'info' : 'success', details.join(' · '));
        }
        this.renderHints();
        return;
      }

      if (state.phase === 'running') {
        if (inst && inst.params.gameId === state.gameId) {
          const minimize = !this.S.config || this.S.config.settings.gameMode.minimizeOnGameLaunch !== false;
          if (minimize) {
            Overlays.close('launch');
          } else {
            inst.params.phase = 'running';
            inst.params.warnings = state.warnings || inst.params.warnings || [];
            inst.params.steps.launch = { status: 'done', detail: T`${state.title || T("Игра")} запущена` };
            Overlays.rerender('launch');
          }
        }
        this.renderHints();
        return;
      }

      if (inst && inst.params.gameId === state.gameId) {
        if (state.phase === 'restoring') {
          inst.params.phase = 'restoring';
          Overlays.rerender('launch');
        } else {
          const w = state.warnings || [];
          if (w.length !== (inst.params.warnings || []).length) {
            inst.params.warnings = w;
            if (!inst.params.cancelling && !inst.params.failed) Overlays.rerender('launch');
          }
        }
      }
      this.renderHints();
    },

    onSessionProgress(p) {
      const inst = Overlays.instance('launch');
      if (!inst || !p || inst.params.gameId !== p.gameId || inst.params.failed) return;
      if (p.step) {
        if (p.step === 'launch' && p.status === 'done') {
          inst.params.steps.launch = { status: 'done', detail: p.detail || '' };
        } else if (p.step !== 'launch' || p.status === 'active' || p.status === 'warn') {
          inst.params.steps[p.step] = { status: p.status || 'active', detail: p.detail || '' };
        }
      }
      if (p.phase && ['preparing', 'launching', 'restoring'].includes(p.phase) && !inst.params.cancelling) {
        inst.params.phase = p.phase;
      }
      Overlays.rerender('launch');
    },

    // ---------- Boot ----------

    async init() {
      const bootT0 = performance.now();
      document.addEventListener('click', (e) => this.onDocumentClick(e));
      document.addEventListener('contextmenu', (e) => this.onContextMenu(e));

      let boot = null;
      try {
        boot = await window.xbox.bootstrap();
      } catch (err) {
        console.error('[xbox] bootstrap error', err);
        boot = { ok: false, error: err && err.message ? err.message : String(err) };
      }
      if (!boot || !boot.ok) {
        const b = document.querySelector('.boot-text');
        if (b) b.textContent = T("Не удалось запустить приложение");
        throw new Error(boot && boot.error || 'bootstrap failed');
      }

      const S = this.S;
      S.app = boot.app || {};
      S.config = boot.config;
      const cfgLang = (S.config && S.config.settings && S.config.settings.interface && S.config.settings.interface.language === 'ru') ? 'ru' : 'en';
      if (XB.I18n && XB.I18n.lang !== cfgLang) {
        try { localStorage.setItem('xpc.lang', cfgLang); } catch { /* ignore */ }
        location.reload();
        return;
      }
      if (boot.library) S.library = boot.library;
      S.system = Object.assign(clone(EMPTY_SYSTEM), boot.system || {});
      S.ds4 = boot.ds4 || {};
      S.shell = boot.shell || {};
      S.autostart = Boolean(boot.autostart);
      S.ds4Windows = boot.ds4Windows || {};
      S.session = boot.session && boot.session.phase ? boot.session : { phase: 'idle' };
      S.tab = 'home';
      S.heroId = null;
      Sound.enabled = S.config.settings.interface.sounds !== false;

      Overlays.init();
      Input.init({
        onAction: (name, source) => this.onAction(name, source),
        onRawKey: (e) => this.onRawKey(e),
        onStatus: (st) => this.onInputStatus(st)
      });
      Input.setInitialDs4(S.ds4);
      // Ignore connect/disconnect noise while the bridge settles right after startup.
      this._padNotifyAt = performance.now() + 2500;

      Focus.onFocus = (el, layerId) => this.onFocus(el, layerId);
      Focus.resolver = (cur, dir, els, layer) => this.resolver(cur, dir, els, layer);

      window.xbox.on('config:changed', (cfg) => this.setConfig(cfg));
      window.xbox.on('library:changed', (lib) => this.setLibrary(lib));
      window.xbox.on('system:status', (st) => this.setSystem(st));
      window.xbox.on('session:state', (st) => this.onSessionState(st));
      this.S.ingame = { mode: 'idle', overlayOpen: false, gameId: null, title: '' };
      if (window.xbox.ingame) {
        window.xbox.ingame.state().then((st) => {if (st) {this.S.ingame = st;this.syncGameGate();}}).catch(() => {});
        window.xbox.on('ingame:state', (st) => {if (st) {this.S.ingame = st;this.syncGameGate();}});
        window.xbox.on('ingame:home', (p) => this.onIngameHome(p));
        window.xbox.on('ingame:switch', (p) => {this.onIngameSwitch(p).catch(() => {});});
        window.xbox.on('ingame:quit-request', (p) => {this.onIngameQuit(p).catch(() => {});});
        window.xbox.on('ui:transition', (p) => this.onUiTransition(p));
      }
      window.xbox.on('session:progress', (p) => this.onSessionProgress(p));
      window.xbox.on('cleanup:result', (sum) => {
        if (sum && sum.reason === 'startup' && sum.closed && sum.closed.length) {
          this.toast(T`Автоочистка при запуске: закрыто процессов — ${sum.closed.length}`, 'info', T`Освобождено ≈ ${sum.freedMb || 0} МБ · системные службы и лаунчер не затронуты`);
        }
      });
      window.xbox.on('media:changed', (info) => {if (XB.Media) XB.Media.onChanged(info || {});});
      window.xbox.on('shell:changed', (info) => this.onShellChanged(info));
      window.xbox.on('shell:notice', (n) => {
        if (!n) return;
        Sound.play('error');
        this.toast(n.message || T("Режим оболочки"), n.type || 'warn', n.detail || '');
      });

      this.ensureHero();
      this.applyTheme();
      this.renderTopbar();
      this.renderView();
      this.renderHints();
      this.startClock();
      this.wireFallbacks(document);

      const initial = XB.Views.initialKey();
      const layer = Focus.pushLayer({ id: 'base', root: document.getElementById('base-root'), initial });
      layer.initial = initial;

      // First launch: the setup wizard replaces the profile picker. Automation can opt out with
      // XBOX_SKIP_ONBOARDING=1 (XBOX_SKIP_PROFILE_PICKER=1 also skips it).
      const needsSetup = Boolean(S.config.onboarding) && S.config.onboarding.done === false &&
      !(S.app && (S.app.skipOnboarding || S.app.skipProfilePicker));
      const askProfile = S.config.settings.interface.askProfileOnStart !== false && !(S.app && S.app.skipProfilePicker);
      const startScreen = () => {
        if (needsSetup && XB.Setup) XB.Setup.open();else
        if (askProfile && XB.Who && Array.isArray(S.config.profiles) && S.config.profiles.length) XB.Who.open();
      };

      // The splash is a designed ~6.9 s intro (NOVA-style boot sequence): never cut it
      // short when the backend is faster. Tests opt out with XBOX_FAST_BOOT=1 so they don't wait on it.
      const fastBoot = Boolean(S.app && S.app.fastBoot);
      if (fastBoot) {
        startScreen();
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const app = document.getElementById('app');
          if (app) app.classList.remove('booting');
          if (XB.Music) XB.Music.sync();
        }));
      } else {
        const bootWait = Math.max(0, 6900 - (performance.now() - bootT0));
        setTimeout(() => {try {Sound.play('startup');} catch {/* ignore */}}, 50);
        setTimeout(() => {
          const app = document.getElementById('app');
          if (app) app.classList.remove('booting');
          // "Who's playing?" (or the setup wizard) enters as the splash fades, not behind it.
          startScreen();
          if (XB.Music) XB.Music.sync();
        }, bootWait);
      }
      setTimeout(() => this.refreshSystem(), 900);
    }
  };

  XB.App = App;
})();