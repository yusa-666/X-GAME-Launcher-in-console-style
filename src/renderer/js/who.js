/* X-GAME — "Who's playing?" sign-in screen shown at startup (console style). */
(function () {
  const XB = window.XB = window.XB || {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const App = () => XB.App;
  const Sound = () => XB.Sound || XB.sound;
  const api = () => window.xbox;

  function profiles() {
    const cfg = App().S.config;
    return cfg && Array.isArray(cfg.profiles) ? cfg.profiles : [];
  }

  function greeting() {return App().greeting();}

  const nv = (name) => XB.nvIcon ? XB.nvIcon(name) : XB.icon(name);

  function clockText() {
    const d = new Date();
    return d.toLocaleTimeString((XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU'), { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  /** Deterministic star field for the login backdrop (same seed as the NOVA design). */
  function particlesHTML() {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let html = '';
    for (let i = 0; i < 86; i++) {
      const x = rnd() * 100;
      const y = 14 + rnd() * 70;
      const s = 1.8 + rnd() * 9;
      const o = (0.14 + rnd() * 0.66).toFixed(2);
      const d = (rnd() * 7).toFixed(2);
      const dur = (4 + rnd() * 6).toFixed(2);
      const c = rnd() > 0.35 ? '#ffd9a8' : '#cfe0ff';
      html += `<i style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;width:calc(${s.toFixed(2)} * var(--u));height:calc(${s.toFixed(2)} * var(--u));color:${c};background:${c};opacity:${o};animation-delay:-${d}s;animation-duration:${dur}s"></i>`;
    }
    return html;
  }

  const WHO_SLOT = 356;

  function padHTML() {
    return `<span class="nv-who-pad"><span class="nv-pad-num">1</span><span class="nv-pad-ic">${nv('accessories')}</span></span>`;
  }

  function entryHTML(entry) {
    const tone = entry.tone ? ` nv-tone-${entry.tone}` : '';
    const opts = entry.options
      ? `<span class="nv-who-opts" data-action="whoCustomize"><span class="nv-ic-wrap">${nv('customise')}</span>${esc(T("Опции"))}</span>`
      : '<span class="nv-who-opts"></span>';
    return `<button type="button" class="nv-who-user${entry.add ? ' nv-who-add' : ''}${tone}" data-focus="${esc(entry.key)}" data-action="${entry.action}"${entry.arg ? ` data-arg="${esc(entry.arg)}"` : ''} role="option">
        ${entry.pad === false ? '<span class="nv-who-pad"></span>' : padHTML()}
        <span class="nv-who-ava-wrap"><span class="nv-who-ava"><span class="nv-who-ava-in">${entry.avatar}</span></span></span>
        <span class="nv-who-name">${esc(entry.name)}</span>
        ${opts}
      </button>`;
  }

  function renderWho(root, params) {
    const list = profiles();
    const cfg = App().S.config || {};
    const activeId = cfg.activeProfileId;
    const entries = [{ add: true, key: 'who-add', action: 'whoAdd', name: T("Добавить пользователя"), pad: false, avatar: nv('plus') }];
    list.forEach((p) => entries.push({
      key: `who-${p.id}`,
      action: 'whoPick',
      arg: p.id,
      name: p.name,
      options: true,
      avatar: XB.avatars ? XB.avatars.render(p.avatar, p.accent) : nv('face')
    }));
    if (!list.some((p) => /guest/i.test(p.tag || ''))) {
      entries.push({ key: 'who-guest', action: 'whoGuest', name: T("Гость"), tone: 'slate', avatar: nv('face') });
    }
    const active = entries.findIndex((e) => e.arg === activeId);
    const start = active >= 0 ? active : entries.length > 1 ? 1 : 0;
    return `<div class="nv-who${params && params.dismissable ? ' nv-who-dismissable' : ''}">
        <div class="nv-who-bg" aria-hidden="true"><i class="nv-who-glow"></i><i class="nv-who-beam"></i><div class="nv-who-particles">${particlesHTML()}</div><i class="nv-who-noise"></i></div>
        <div class="nv-who-clock" id="who-clock">${esc(clockText())}</div>
        <div class="nv-who-center">
          <h1 class="nv-who-title">${esc(T("С возвращением в X-GAME"))}</h1>
          <p class="nv-who-sub">${esc(T("Кто играет?"))}</p>
          <div class="nv-who-row" role="listbox" aria-label="${esc(T("Профили"))}" style="transform:translateX(calc(${-(start * WHO_SLOT + WHO_SLOT / 2)} * var(--u)))">${entries.map(entryHTML).join('')}</div>
        </div>
        <button type="button" class="nv-who-power" data-focus="who-power" data-action="whoPower" aria-label="${esc(T("Питание"))}">${nv('power')}</button>
        <div class="nv-who-hint"><span class="nv-hint-key">✕</span>${esc(T("Выбрать"))}</div>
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
        const t = document.getElementById('who-clock');
        if (t) t.textContent = clockText();
      }, 5000);
    },

    /** Keeps the NOVA carousel centred and the selected user enlarged. */
    onFocus(el) {
      const user = el && el.closest ? el.closest('.nv-who-user') : null;
      const row = user && user.parentElement;
      if (!row || !row.classList.contains('nv-who-row')) return;
      const users = Array.from(row.querySelectorAll('.nv-who-user'));
      const idx = users.indexOf(user);
      if (idx < 0) return;
      users.forEach((u, i) => u.classList.toggle('nv-sel', i === idx));
      row.style.transform = `translateX(calc(${-(idx * WHO_SLOT + WHO_SLOT / 2)} * var(--u)))`;
    },

    /** Directional navigation: the user row clamps, power sits below it. */
    resolve(cur, dir) {
      const user = cur.closest ? cur.closest('.nv-who-user') : null;
      const power = cur.closest ? cur.closest('.nv-who-power') : null;
      const users = Array.from(document.querySelectorAll('.layer-who .nv-who-user'));
      if (power) {
        if (dir === 'up' || dir === 'left' || dir === 'right') return users.find((u) => u.classList.contains('nv-sel')) || users[0] || false;
        return false;
      }
      if (!user) return null;
      if (dir === 'left' || dir === 'right') {
        const i = users.indexOf(user) + (dir === 'left' ? -1 : 1);
        return i >= 0 && i < users.length ? users[i] : false;
      }
      if (dir === 'down') return document.querySelector('.layer-who .nv-who-power') || false;
      if (dir === 'up') return false;
      return null;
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
      const card = document.querySelector(`.nv-who-user[data-arg="${CSS.escape(profileId)}"]`);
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
      afterRender(root) {
        root.querySelectorAll('.nv-who-user').forEach((el) => {
          el.addEventListener('mouseenter', () => {
            const F = XB.Focus;
            if (!F || F.top() !== F.layer('who') || F.currentEl === el) return;
            F.focusEl(el, { sound: false, scroll: false });
          });
        });
      },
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
    whoOpen() {return Who.open({ dismissable: true });},
    whoCustomize() {return Who.customize();},
    whoPower() {
      const O = XB.Overlays;
      if (!O) return;
      try {Sound().play('open');} catch {/* ignore */}
      O.open('cc', {}, 'cc-home');
    }
  });
})();