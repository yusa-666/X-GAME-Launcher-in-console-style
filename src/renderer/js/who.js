/* X-GAME — "Who's playing?" sign-in screen shown at startup (console style). */
(function () {
  const XB = window.XB = window.XB || {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const App = () => XB.App;
  const Sound = () => XB.Sound || XB.sound;
  const api = () => window.xbox;

  const PLUS_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 16v32M16 32h32" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>';
  const GUEST_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="24" r="10" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M14 52c2-10 9-16 18-16s16 6 18 16" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/></svg>';

  function profiles() {
    const cfg = App().S.config;
    return cfg && Array.isArray(cfg.profiles) ? cfg.profiles : [];
  }

  function greeting() {return App().greeting();}

  function clockText() {
    const d = new Date();
    return d.toLocaleTimeString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), { hour: '2-digit', minute: '2-digit' });
  }

  function dateText() {
    const d = new Date();
    return d.toLocaleDateString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function cardHTML(p, i, activeId) {
    const avatars = XB.avatars;
    const isLast = p.id === activeId;
    const pic = avatars ? avatars.render(p.avatar, p.accent, 'who-pic-av') : '';
    return `<button type="button" class="who-card${isLast ? ' who-last' : ''}" style="--accent:${esc(p.accent)};--i:${i}"
        data-focus="who-${esc(p.id)}" data-action="whoPick" data-arg="${esc(p.id)}" ${isLast ? 'data-autofocus' : ''}>
        <span class="who-pic"><span class="who-ring"></span>${pic}</span>
        <span class="who-name">${esc(p.name)}</span>
        <span class="who-sub">${isLast ? T("<i></i>Последний вход") : esc(p.tag)}</span>
      </button>`;
  }

  function tileHTML(key, action, svg, name, sub, i) {
    return `<button type="button" class="who-card who-extra" style="--i:${i}" data-focus="${key}" data-action="${action}">
        <span class="who-pic who-pic-extra"><span class="who-ring"></span>${svg}</span>
        <span class="who-name">${esc(name)}</span>
        <span class="who-sub">${esc(sub)}</span>
      </button>`;
  }

  function renderWho(root, params) {
    const list = profiles();
    const cfg = App().S.config || {};
    const activeId = cfg.activeProfileId;
    const cards = list.map((p, i) => cardHTML(p, i, activeId)).join('');
    const n = list.length;
    const extras = tileHTML('who-add', 'whoAdd', PLUS_SVG, T("Добавить"), T("Новый профиль"), n) + (
    list.some((p) => /guest/i.test(p.tag || '')) ? '' : tileHTML('who-guest', 'whoGuest', GUEST_SVG, T("Гость"), T("Без сохранения настроек"), n + 1));
    const version = String(App().S.app && App().S.app.version || '').replace('-', ' ');
    return T`<div class="who-screen${params && params.dismissable ? ' who-dismissable' : ''}">
        <div class="who-bg" aria-hidden="true"></div>
        <header class="who-top">
          <div class="who-brand"><span class="who-logo"></span><span class="brand-word">X-GAME</span></div>
          <div class="who-clock"><div class="who-time" id="who-time">${esc(clockText())}</div><div class="who-date" id="who-date">${esc(dateText())}</div></div>
        </header>
        <section class="who-main">
          <h1 class="who-title">Кто играет?</h1>
          <div class="who-row" data-nav-scope="who">${cards}${extras}</div>
        </section>
        <footer class="who-hints">
          <span class="who-hint"><b class="who-key">✕</b><span>Выбрать</span></span>
          <span class="who-hint"><b class="who-key">□</b><span>Настроить профиль</span></span>
          ${params && params.dismissable ? T("<span class=\"who-hint\"><b class=\"who-key\">○</b><span>Назад</span></span>") : ''}
          <span class="who-ver">v${esc(version)}</span>
        </footer>
      </div>`;
  }

  const Who = {
    _timer: null,
    _done: null,

    isOpen() {return Boolean(XB.Overlays && XB.Overlays.has('who'));},

    /** Show the picker. Resolves once a profile has been chosen. */
    open(opts = {}) {
      const O = XB.Overlays;
      if (!O) return Promise.resolve(null);
      if (this.isOpen()) return Promise.resolve(null);
      const activeId = App().S.config && App().S.config.activeProfileId;
      O.open('who', { dismissable: Boolean(opts.dismissable) }, activeId ? `who-${activeId}` : null);
      XB.Focus.currentEl?.scrollIntoView({ block: 'nearest', inline: 'center' });
      document.getElementById('app')?.classList.add('who-active');
      this._startClock();
      this._hook();
      return new Promise((resolve) => {this._done = resolve;});
    },

    _dirty: false,
    _hooked: false,

    /** Re-render the picker after the profile editor (or any config change) while it stays open. */
    _hook() {
      if (this._hooked) return;
      this._hooked = true;
      const A0 = App();
      const orig = A0.afterLayerChange;
      A0.afterLayerChange = function (kind, id) {
        if (typeof orig === 'function') orig.call(this, kind, id);
        const top = XB.Focus.top();
        if (kind === 'close' && Who._dirty && top && top.id === 'who') {
          Who._dirty = false;
          Who.refresh();
        }
      };
      try {
        api().on('config:changed', () => {
          if (!Who.isOpen()) return;
          const top = XB.Focus.top();
          if (top && top.id === 'who') setTimeout(() => Who.refresh(), 0);else
          Who._dirty = true;
        });
      } catch {/* ignore */}
    },

    refresh() {
      if (this.isOpen()) XB.Overlays.rerender('who');
    },

    _startClock() {
      clearInterval(this._timer);
      this._timer = setInterval(() => {
        if (!this.isOpen()) {clearInterval(this._timer);return;}
        const t = document.getElementById('who-time');
        const d = document.getElementById('who-date');
        if (t) t.textContent = clockText();
        if (d) d.textContent = dateText();
      }, 5000);
    },

    async _finish(profileId) {
      const O = XB.Overlays;
      const layer = O.instance('who');
      const appEl = document.getElementById('app');
      if (layer) layer.root.classList.add('who-leaving');
      if (appEl) appEl.classList.add('who-entering');
      await new Promise((r) => setTimeout(r, 420));
      clearInterval(this._timer);
      if (O.has('who')) O.close('who');
      if (XB.Music) XB.Music.sync();
      if (appEl) {
        appEl.classList.remove('who-active');
        setTimeout(() => appEl.classList.remove('who-entering'), 700);
      }
      const done = this._done;
      this._done = null;
      if (done) done(profileId);
    },

    async pick(profileId) {
      const A0 = App();
      const p = profiles().find((x) => x.id === profileId);
      if (!p) return;
      const card = document.querySelector(`.who-card[data-arg="${CSS.escape(profileId)}"]`);
      if (card) card.classList.add('who-chosen');
      try {Sound().play('select');} catch {/* ignore */}
      let res = null;
      try {res = await api().profile.switch(profileId);}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!res || !res.ok) {
        if (card) card.classList.remove('who-chosen');
        try {Sound().play('error');} catch {/* ignore */}
        A0.toast(res && res.error || T("Не удалось войти в профиль"), 'error');
        return;
      }
      if (res.config) A0.setConfig(res.config, { force: true });
      if (res.library) A0.setLibrary(res.library, { force: true });
      if (XB.Media) XB.Media.refresh();
      await this._finish(profileId);
      A0.toast(`${greeting()}, ${p.name}!`, 'success');
    },

    async add() {
      const A0 = App();
      let res = null;
      try {res = await api().profile.create(T("Новый игрок"));}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!res || !res.ok) {
        try {Sound().play('error');} catch {/* ignore */}
        A0.toast(res && res.error || T("Не удалось создать профиль"), 'error');
        return;
      }
      if (res.config) A0.setConfig(res.config, { force: true });
      try {Sound().play('select');} catch {/* ignore */}
      this.refresh();
      const pid = res.profileId;
      if (pid) XB.Focus.rebind('who', `who-${pid}`);
      const editor = XB.Actions && XB.Actions.openEditor;
      if (pid && typeof editor === 'function') editor.call(XB.Actions, pid);else
      A0.toast(T("Профиль создан"), 'success', T("Имя, аватар и цвет можно изменить в редакторе профиля"));
    },

    async guest() {
      const A0 = App();
      let res = null;
      try {res = await api().profile.create(T("Гость"));}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!res || !res.ok || !res.profileId) {
        try {Sound().play('error');} catch {/* ignore */}
        A0.toast(res && res.error || T("Не удалось войти как гость"), 'error');
        return;
      }
      try {await api().profile.update(res.profileId, { tag: 'GUEST', avatar: 'ghost', accent: '#c77dff' });} catch {/* ignore */}
      await this.pick(res.profileId);
    },

    customize() {
      const el = XB.Focus.currentEl;
      const pid = el && el.dataset ? el.dataset.arg : null;
      if (!pid || !profiles().some((p) => p.id === pid)) return false;
      const editor = XB.Actions && XB.Actions.openEditor;
      if (typeof editor !== 'function') return false;
      try {Sound().play('select');} catch {/* ignore */}
      editor.call(XB.Actions, pid);
      return true;
    }
  };

  function register() {
    const O = XB.Overlays;
    if (!O || !O.specs) return;
    O.specs.who = {
      className: 'layer-fullscreen',
      initial: null,
      render(root, params) {return renderWho(root, params);},
      onBack(params) {
        if (params && params.dismissable) {
          try {Sound().play('back');} catch {/* ignore */}
          Who._finish(null);
        }
        return true;
      }
    };
  }

  register();
  XB.Who = Who;
  XB.Actions = XB.Actions || {};
  Object.assign(XB.Actions, {
    whoPick(id) {return Who.pick(id);},
    whoAdd() {return Who.add();},
    whoGuest() {return Who.guest();},
    whoOpen() {return Who.open({ dismissable: true });}
  });
})();