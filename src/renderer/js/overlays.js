/* Overlay layer manager + Guide, Control Center, Profiles, Confirm, Cleanup. */
(function () {
  const XB = window.XB = window.XB || {};
  const icon = (n, c) => XB.icon(n, c);
  const glyph = (n) => XB.glyph(n);
  const Sound = XB.sound;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const Overlays = {
    stack: [],
    instances: {},
    specs: {},
    overlayRoot: null,

    init() {
      this.overlayRoot = document.getElementById('overlay-root');
    },

    topId() {return this.stack.length ? this.stack[this.stack.length - 1] : null;},
    has(id) {return this.stack.includes(id);},
    instance(id) {return this.instances[id] || null;},

    open(id, params = {}, initialKey = null) {
      if (this.has(id)) return this.instances[id];
      const spec = this.specs[id];
      if (!spec) {console.warn('Unknown layer', id);return null;}
      const root = document.createElement('div');
      root.className = `layer layer-${id} ${spec.className || ''}`;
      root.dataset.layer = id;
      const inst = { id, root, params, spec };
      this.instances[id] = inst;
      root.innerHTML = spec.render.call(this, root, params, inst);
      if (spec.afterRender) spec.afterRender.call(this, root, inst);
      if (XB.App && XB.App.wireFallbacks) XB.App.wireFallbacks(root);
      this.overlayRoot.appendChild(root);
      this.stack.push(id);
      XB.Focus.pushLayer({ id, root, initial: initialKey || spec.initial || null });
      if (XB.App && XB.App.afterLayerChange) XB.App.afterLayerChange('open', id);
      return inst;
    },

    close(id = null) {
      const target = id || this.topId();
      if (!target) return;
      const inst = this.instances[target];
      if (target === this.topId()) {
        if (inst) inst.root.remove();
        delete this.instances[target];
        // Pop from Focus first: it checks layer()/top() and restores focus on the layer below.
        XB.Focus.popLayer(target);
        this.stack = this.stack.filter((x) => x !== target);
        if (XB.App && XB.App.afterLayerChange) XB.App.afterLayerChange('close', target);
      } else {
        // Remove a non-top layer without disturbing focus.
        if (inst) inst.root.remove();
        delete this.instances[target];
        this.stack = this.stack.filter((x) => x !== target);
        XB.Focus.popLayer(target);
      }
    },

    back(id) {
      const inst = this.instances[id];
      if (!inst) {this.close(id);return;}
      if (inst.spec.onBack) {
        const handled = inst.spec.onBack.call(this, inst.params, inst, id);
        if (handled === true) return;
      }
      this.close(id);
    },

    rerender(id, preferredKey = null) {
      const inst = this.instances[id];
      if (!inst) return;
      const Focus = XB.Focus;
      const isTop = Focus.top() && Focus.top().id === id;
      const key = preferredKey || (isTop && Focus.currentEl ? Focus.keyOf(Focus.currentEl) : Focus.layer(id) ? Focus.layer(id).key : null);
      const prevEl = isTop ? Focus.currentEl : null;
      inst.root.innerHTML = inst.spec.render.call(this, inst.root, inst.params, inst);
      if (inst.spec.afterRender) inst.spec.afterRender.call(this, inst.root, inst);
      if (XB.App && XB.App.wireFallbacks) XB.App.wireFallbacks(inst.root);
      Focus.rebind(id, key);
      // If the preferred element vanished (e.g. button hidden after state change), keep focus inside the layer.
      if (isTop && !Focus.currentEl) Focus.focusInitial(Focus.layer(id), { sound: false, scroll: true });
      void prevEl;
    },

    /* ---------- Helpers used by specs ---------- */

    guideSpec() {
      const S = XB.App.S;
      const profile = XB.App.activeProfile();
      const mod = App_mod();
      const cfg = S.config;
      const apps = cfg.settings.system;
      const gm = cfg.settings.gameMode;
      const shell = S.shell || {};
      const shellOn = Boolean(shell.active);
      const items = [];
      const item = (key, iconName, title, sub, action, arg, extra = '') => {
        items.push(`<button type="button" class="guide-item ${extra}" data-focus="guide-${key}" data-action="${action}"${arg !== undefined && arg !== null ? ` data-arg="${esc(arg)}"` : ''}${extra === 'guide-home' ? ' data-autofocus' : ''}>
          <span class="gi-icon">${icon(iconName)}</span><span class="gi-title">${esc(title)}</span>${sub ? `<span class="gi-sub">${esc(sub)}</span>` : ''}
        </button>`);
      };
      const session = S.session || {};
      let activeGameItem = '';
      if (session.phase && session.phase !== 'idle' && session.gameId) {
        activeGameItem = T`<button type="button" class="guide-item danger" data-focus="guide-stop" data-action="stopGame">
          <span class="gi-icon">${icon('x')}</span><span class="gi-title">Закрыть игру «${esc(session.title || '')}»</span><span class="gi-sub">${session.phase === 'running' ? T("Игра запущена") : T("Запуск…")}</span></button><div class="guide-sep"></div>`;
      }
      const libraryCount = S.library ? S.library.games.length : 0;
      const installedCount = S.library ? S.library.counts.installed : 0;
      item('home', 'home', T("Главная"), T("Домой"), 'guideGoTab', 'home', 'guide-home');
      item('library', 'library', T("Библиотека"), T`${installedCount} устан. из ${libraryCount}`, 'guideGoTab', 'library');
      item('search', 'search', T("Поиск игр"), '', 'guideGoTab', 'search');
      item('cc', 'sliders', T("Центр управления"), T("Сеть, звук, очистка"), 'guideOpenCC');
      item('settings', 'settings', T("Настройки"), '', 'guideGoTab', 'settings');
      const stage = session.phase || 'idle';
      return T`<div class="guide-backdrop"></div>
      <aside class="guide-panel">
        <div class="guide-head">
          ${XB.avatars.render(profile.avatar, profile.accent)}
          <div class="guide-head-text">
            <div class="guide-name">${esc(profile.name)}</div>
            <div class="guide-gs"><span>${esc(profile.tag)}</span></div>
          </div>
        </div>
        <div class="guide-scroll">
          ${activeGameItem}
          <div class="guide-label">Меню</div>
          ${items.join('')}
          <div class="guide-sep"></div>
          <div class="guide-label">Питание и система</div>
          ${stage !== 'idle' && session.gameId && session.phase === 'running' ? '' : ''}
          ${shellOn ? T
      `<button type="button" class="guide-item" data-focus="guide-restore" data-action="shellRestore"><span class="gi-icon">${icon('desktop')}</span><span class="gi-title">Восстановить рабочий стол</span><span class="gi-sub">Вернуть Проводник</span></button>` : T
      `<button type="button" class="guide-item" data-focus="guide-desktop" data-action="powerDirect" data-arg="desktop"><span class="gi-icon">${icon('desktop')}</span><span class="gi-title">Рабочий стол</span><span class="gi-sub">Проводник Windows</span></button>`}
          <button type="button" class="guide-item" data-focus="guide-sleep" data-action="powerDirect" data-arg="sleep"><span class="gi-icon">${icon('moon')}</span><span class="gi-title">Спящий режим</span><span class="gi-sub">Сон ПК</span></button>
          <button type="button" class="guide-item" data-focus="guide-restart" data-action="guidePower" data-arg="restart"><span class="gi-icon">${icon('restart')}</span><span class="gi-title">Перезагрузить консоль</span></button>
          <button type="button" class="guide-item danger" data-focus="guide-shutdown" data-action="guidePower" data-arg="shutdown"><span class="gi-icon">${icon('power')}</span><span class="gi-title">Выключить консоль</span></button>
          ${shellOn ? '' : T`<div class="guide-sep"></div>
          <button type="button" class="guide-item danger" data-focus="guide-quit" data-action="guidePower" data-arg="quit"><span class="gi-icon">${icon('logOut')}</span><span class="gi-title">Выйти из лаунчера</span></button>`}
        </div>
        <div class="guide-foot">
          <span class="guide-live-badge"><i></i>${shellOn ? shell.simulated ? T("Режим оболочки · тест") : T("Режим оболочки") : 'X-GAME'} v${esc(String(S.app.version || '').replace('-', ' '))}</span>
          <span>${gm.aggressiveness === 'aggressive' ? T("Игровой режим: макс.") : gm.aggressiveness === 'off' ? T("Очистка выкл.") : T("Игровой режим: безопасный")}</span>
        </div>
      </aside>`;
    },

    // ---------- Control Center (NOVA design) ----------

    /** Runtime state of the NOVA Control Center overlay (zone, card, bar index, side panel). */
    ccState(inst) {
      if (!inst.cc) inst.cc = { panel: null, panelIndex: 0, card: 0, bar: 0, zone: 'bar' };
      return inst.cc;
    },

    /** Applies state to the rendered CC DOM without re-rendering it. */
    ccSync(root, inst) {
      const st = this.ccState(inst);
      const ccEl = root.querySelector('.nv-cc');
      if (!ccEl) return;
      ccEl.dataset.zone = st.zone;
      ccEl.classList.toggle('nv-has-panel', Boolean(st.panel));
      const cards = Array.from(root.querySelectorAll('.nv-cc-card'));
      const maxStart = Math.max(0, cards.length - 2);
      const start = Math.max(0, Math.min(st.card, maxStart));
      const track = root.querySelector('.nv-cc-track');
      if (track) track.style.transform = `translateX(calc(${-start * 370} * var(--u)))`;
      Array.from(root.querySelectorAll('.nv-cc-item')).forEach((el, i) => {
        el.classList.toggle('nv-panel-host', Boolean(st.panel) && i === st.bar);
      });
      this.ccPanelItems(root).forEach((el, i) => {
        el.classList.toggle('nv-sel', i === st.panelIndex);
      });
    },

    ccSpec(_root, _params, inst) {
      const App0 = XB.App;
      const S = App0.S;
      const st = this.ccState(inst);
      const nv = (name) => (XB.nvIcon ? XB.nvIcon(name) : icon(name));
      const sys = S.system || {};
      const net = sys.network || { type: 'offline', connected: false };
      const ds4 = S.ds4 || {};
      const profile = App0.activeProfile();
      const cfg = S.config || {};
      const iface = (cfg.settings && cfg.settings.interface) || {};
      const soundsOn = iface.sounds !== false;
      const games = (S.library && S.library.games) || [];
      const lastGame = App0.lastLaunched ? App0.lastLaunched(games) : null;
      const netIcon = net.type === 'wifi' ? 'wifi' : net.type === 'ethernet' ? 'ethernet' : 'offline';
      const bgArt = App0.backgroundUrl(profile);
      const artFor = (g) => {
        if (!g) return '';
        const hero = App0.heroUrl ? App0.heroUrl(g) : '';
        return hero || App0.coverUrl(g) || '';
      };
      const grad = `background:linear-gradient(145deg, ${esc(profile.accent || '#3572dd')} 0%, #0b0e14 92%)`;
      const bgStyle = (art, pos = 'center') => art ?
      `background-image:url('${esc(art)}');background-position:${pos}` : grad;
      const badge = (ic) => `<span class="nv-cc-badge"><span class="nv-ic-wrap">${nv(ic)}</span></span>`;
      const copy = (cap, title) => `<span class="nv-cc-card-copy"><span class="nv-cc-cap">${esc(cap)}</span><span class="nv-cc-title">${esc(title)}</span></span>`;
      const lastArt = artFor(lastGame) || bgArt;
      const thumbArt = artFor(lastGame) || bgArt;
      const collage = [0, 1, 2, 3].map((k) => artFor(games[k]) || (k % 2 ? bgArt : ''));
      const bgTitle = T("Сменить фон");
      const soundTitle = soundsOn ? T("Включены") : T("Выключены");
      const contCap = lastGame ? lastGame.title : T("Библиотека игр");
      const contTitle = lastGame ? T("Продолжить игру") : T("Открыть библиотеку");
      const padCap = ds4.connected ?
      `DualShock 4${typeof ds4.battery === 'number' && ds4.battery >= 0 ? ` · ${Math.round(ds4.battery)}%` : ''}` :
      T("DualShock 4 не подключён");
      const padTitle = T("Переподключить DS4");

      const cards = [
      `<button type="button" class="nv-cc-card nv-kind-art" data-focus="cc-bg" data-action="ccBg" data-cc-kind="card" data-i="0" style="${bgStyle(bgArt, '70% 45%')}" aria-label="${esc(bgTitle)}">
        <span class="nv-cc-card-grad"></span>${badge('news')}${copy(T("Фон главного экрана"), bgTitle)}
      </button>`,
      `<button type="button" class="nv-cc-card nv-kind-clip" data-focus="cc-sounds" data-action="ccSounds" data-cc-kind="card" data-i="1" aria-label="${esc(soundTitle)}">
        ${badge('capture')}
        <span class="nv-cc-thumb" style="${bgStyle(thumbArt, '70% 50%')}"><span class="nv-cc-time">${soundsOn ? 'ON' : 'OFF'}</span></span>
        ${copy(T("Звуки интерфейса"), soundTitle)}
      </button>`,
      `<button type="button" class="nv-cc-card nv-kind-continue" data-focus="cc-continue" data-action="ccContinue" data-cc-kind="card" data-i="2" style="${bgStyle(lastArt, '70% 50%')}" aria-label="${esc(contTitle)}">
        <span class="nv-cc-card-grad"></span>${badge('play')}${copy(contCap, contTitle)}
      </button>`,
      `<button type="button" class="nv-cc-card nv-kind-captures" data-focus="cc-ds4" data-action="ccDs4Restart" data-cc-kind="card" data-i="3" aria-label="${esc(padTitle)}">
        ${badge('restart')}
        <span class="nv-cc-collage">${collage.map((art, k) => `<i style="${art ? `background-image:url('${esc(art)}');background-position:${k % 2 ? '75% 45%' : '70% 50%'}` : grad}"></i>`).join('')}</span>
        ${copy(padCap, padTitle)}
      </button>`].join('');

      const barItems = [
      { id: 'home', key: 'cc-home', icon: 'home', label: T("Главная"), action: 'ccHome' },
      { id: 'library', key: 'cc-library', icon: 'library', label: T("Библиотека"), action: 'ccLibrary' },
      { id: 'network', key: 'cc-net', icon: netIcon, label: T("Сеть"), action: 'ccNet' },
      { id: 'bluetooth', key: 'cc-bt', icon: 'bluetooth', label: 'Bluetooth', action: 'ccBluetooth' },
      { id: 'sound', key: 'cc-sound', icon: 'sound', label: T("Звук"), action: 'ccSound' },
      { id: 'gamepad', key: 'cc-pad', icon: 'accessories', label: T("Геймпад"), action: 'ccDs4' },
      { id: 'cleanup', key: 'cc-cleanup', icon: 'shield', label: T("Очистка"), action: 'openCleanup' },
      { id: 'profile', key: 'cc-profile', icon: 'profile', label: T("Профиль"), action: 'ccPanel', arg: 'profile' },
      { id: 'settings', key: 'cc-settings', icon: 'settings', label: T("Настройки"), action: 'ccSettings' },
      { id: 'power', key: 'cc-power', icon: 'power', label: T("Питание"), action: 'ccPanel', arg: 'power' }];
      const barHtml = barItems.map((b, i) =>
      `<button type="button" class="nv-cc-item" data-focus="${b.key}" data-action="${b.action}"${b.arg ? ` data-arg="${b.arg}"` : ''} data-cc-kind="bar" data-i="${i}" data-id="${b.id}" aria-label="${esc(b.label)}">
        <span class="nv-cc-item-label">${esc(b.label)}</span>
        <span class="nv-cc-circle"><span class="nv-ic-wrap">${nv(b.icon)}</span></span>
      </button>`).join('');

      let panelHtml = '';
      if (st.panel === 'power') {
        const powerItems = [
        { id: 'sleep', icon: 'moon', title: T("Спящий режим"), desc: T("Перевести компьютер в спящий режим. Запущенные игра и лаунчер останутся в памяти.") },
        { id: 'shutdown', icon: 'power', title: T("Выключить компьютер"), desc: T("Закрыть все игры и приложения и выключить компьютер.") },
        { id: 'restart', icon: 'restart', title: T("Перезагрузить компьютер"), desc: T("Закрыть все игры и приложения и перезагрузить компьютер.") },
        { id: 'desktop', icon: 'display', title: T("Рабочий стол"), desc: T("Свернуть лаунчер и вернуться в проводник Windows.") },
        { id: 'quit', icon: 'logOut', title: T("Выйти из X-GAME"), desc: T("Закрыть лаунчер. Запущенные игры продолжат работать.") }];
        panelHtml = `<div class="nv-panel-head">${esc(T("Питание"))}</div><div class="nv-panel-list">` +
        powerItems.map((p, i) => `<button type="button" class="nv-panel-item nv-power-item${i === st.panelIndex ? ' nv-sel' : ''}" data-focus="cc-panel-${i}" data-cc-kind="panel" data-i="${i}" data-action="ccPower" data-arg="${p.id}">
          <span class="nv-panel-ic">${nv(p.icon)}</span>
          <span class="nv-panel-main"><span class="nv-panel-row"><span class="nv-panel-name">${esc(p.title)}</span></span><span class="nv-panel-desc">${esc(p.desc)}</span></span>
        </button>`).join('') +
        `</div>`;
      } else if (st.panel === 'profile') {
        const pinned = (profile.pinned || []).length;
        const favs = (profile.favorites || []).length;
        panelHtml = `<div class="nv-panel-head">${esc(T("Профиль"))}</div>
        <button type="button" class="nv-cc-profile" data-focus="cc-panel-0" data-cc-kind="panel" data-i="0" data-action="ccProfileOpen">
          <span class="nv-ccp-avatar">${XB.avatars ? XB.avatars.render(profile.avatar, profile.accent) : nv('face')}</span>
          <div><div class="nv-ccp-name">${esc(profile.name)}</div><div class="nv-ccp-id">@${esc(profile.tag || profile.id)} · X-GAME</div></div>
        </button>
        <div class="nv-ccp-stats">
          <div><b>${games.length}</b><span>${esc(T("Игры"))}</span></div>
          <div><b>${pinned}</b><span>${esc(T("Закреплено"))}</span></div>
          <div><b>${favs}</b><span>${esc(T("Избранное"))}</span></div>
        </div>
        <div class="nv-ccp-hint">${esc(T("Enter / ✕ — Открыть профили"))}</div>`;
      }

      const clockEl = document.getElementById('clock');
      const now = new Date();
      const timeText = clockEl && clockEl.textContent ? clockEl.textContent :
      now.toLocaleTimeString(XB.I18n && XB.I18n.lang === 'en' ? 'en-US' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });
      const maxStart = Math.max(0, cards.length - 2);
      const start = Math.max(0, Math.min(st.card, maxStart));
      return `<div class="nv-cc nv-on" data-zone="${st.zone}">
        <div class="nv-cc-dim"></div>
        <div class="nv-cc-clock">${esc(timeText)}</div>
        <div class="nv-cc-cards"><div class="nv-cc-track" style="transform:translateX(calc(${-start * 370} * var(--u)))">${cards}</div></div>
        <div class="nv-cc-bar">${barHtml}</div>
        <div class="nv-cc-tools">
          <button type="button" class="nv-cc-customise nv-cc-minimize" data-focus="cc-minimize" data-action="ccMinimize" data-cc-kind="tool" aria-label="${esc(T("Свернуть лаунчер"))}"><span class="nv-ic-wrap">${nv('minimize')}</span></button>
          <button type="button" class="nv-cc-customise" data-focus="cc-customise" data-action="ccCustomise" data-cc-kind="tool"><span class="nv-ic-wrap">${nv('customise')}</span><span>${esc(T("Настроить"))}</span></button>
        </div>
        <aside class="nv-cc-panel${st.panel ? ' nv-on' : ''}" aria-live="polite">${panelHtml}</aside>
      </div>`;
    },

    ccAfterRender(root, inst) {
      const focusable = root.querySelectorAll('[data-cc-kind="card"], [data-cc-kind="bar"], [data-cc-kind="panel"], [data-cc-kind="tool"]');
      focusable.forEach((el) => {
        el.addEventListener('mouseenter', () => {
          const F = XB.Focus;
          if (!F || F.top() !== F.layer('cc') || !F.isVisible(el) || F.currentEl === el) return;
          F.focusEl(el, { sound: false, scroll: false });
        });
      });
      this.ccSync(root, inst);
    },

    ccOnFocus(el) {
      const inst = this.instances.cc;
      if (!inst || !el) return;
      const st = this.ccState(inst);
      const root = inst.root;
      const card = el.closest ? el.closest('.nv-cc-card') : null;
      const bar = el.closest ? el.closest('.nv-cc-item') : null;
      const panelItem = el.closest ? el.closest('.nv-cc-panel [data-cc-kind="panel"]') : null;
      if (card) {
        const i = parseInt(card.dataset.i, 10);
        if (!Number.isNaN(i)) st.card = i;
        st.zone = 'cards';
      } else if (bar) {
        const i = parseInt(bar.dataset.i, 10);
        if (!Number.isNaN(i)) st.bar = i;
        st.zone = 'bar';
      } else if (panelItem) {
        const i = parseInt(panelItem.dataset.i, 10);
        if (!Number.isNaN(i)) st.panelIndex = i;
        st.zone = 'bar';
      }
      if (st.panel && !panelItem) this.ccClosePanelDom(inst, true);
      this.ccSync(root, inst);
    },

    ccPanelItems(root) {
      return Array.from(root.querySelectorAll('.nv-cc-panel [data-cc-kind="panel"]'));
    },

    ccOpenPanel(id) {
      const inst = this.instances.cc;
      if (!inst) return;
      const key = String(id || '');
      if (key !== 'power' && key !== 'profile') return;
      const st = this.ccState(inst);
      st.panel = key;
      st.panelIndex = 0;
      st.zone = 'bar';
      this.rerender('cc', 'cc-panel-0');
    },

    ccClosePanelDom(inst, clear = true) {
      if (!inst) return;
      const st = this.ccState(inst);
      st.panel = null;
      st.panelIndex = 0;
      const panel = inst.root.querySelector('.nv-cc-panel');
      if (panel) {
        panel.classList.remove('nv-on');
        if (clear) panel.innerHTML = '';
      }
      this.ccSync(inst.root, inst);
    },

    ccClosePanel(inst) {
      inst = inst || this.instances.cc;
      if (!inst) return false;
      const st = this.ccState(inst);
      if (!st.panel) return false;
      this.ccClosePanelDom(inst, true);
      const bar = inst.root.querySelector(`.nv-cc-item[data-i="${st.bar}"]`) || inst.root.querySelector('.nv-cc-item');
      if (bar && XB.Focus && XB.Focus.top() === XB.Focus.layer('cc')) {
        XB.Focus.focusEl(bar, { sound: false, scroll: false });
      }
      return true;
    },

    ccResolve(cur, dir) {
      const inst = this.instances.cc;
      if (!inst || !cur) return false;
      const st = this.ccState(inst);
      const root = inst.root;
      const item = cur.closest ? cur.closest('[data-cc-kind]') : null;
      const kind = item ? item.dataset.ccKind : null;
      const horizontal = dir === 'left' || dir === 'right';
      const bars = Array.from(root.querySelectorAll('.nv-cc-item'));
      const cards = Array.from(root.querySelectorAll('.nv-cc-card'));
      if (kind === 'card') {
        if (horizontal) {
          const idx = cards.indexOf(item);
          const ni = idx + (dir === 'left' ? -1 : 1);
          return ni >= 0 && ni < cards.length ? cards[ni] : false;
        }
        if (dir === 'down') return bars[Math.max(0, Math.min(st.bar, bars.length - 1))] || false;
        return false;
      }
      if (kind === 'bar') {
        if (horizontal) {
          const idx = bars.indexOf(item);
          const ni = idx + (dir === 'left' ? -1 : 1);
          return ni >= 0 && ni < bars.length ? bars[ni] : false;
        }
        if (dir === 'up') {
          if (!cards.length) return false;
          return cards[Math.max(0, Math.min(st.card, cards.length - 1))] || false;
        }
        if (dir === 'down') {
          const tools = Array.from(root.querySelectorAll('[data-cc-kind="tool"]'));
          return tools[0] || false;
        }
        return false;
      }
      if (kind === 'panel') {
        if (dir === 'up' || dir === 'down') {
          const items = this.ccPanelItems(root);
          const idx = items.indexOf(item);
          const ni = idx + (dir === 'up' ? -1 : 1);
          return ni >= 0 && ni < items.length ? items[ni] : false;
        }
        if (horizontal) {
          const ni = st.bar + (dir === 'left' ? -1 : 1);
          if (ni < 0 || ni >= bars.length) return false;
          this.ccClosePanelDom(inst, true);
          return bars[ni];
        }
        return false;
      }
      if (kind === 'tool') {
        if (horizontal) {
          const tools = Array.from(root.querySelectorAll('[data-cc-kind="tool"]'));
          const idx = tools.indexOf(item);
          const ni = idx + (dir === 'left' ? -1 : 1);
          return ni >= 0 && ni < tools.length ? tools[ni] : false;
        }
        if (dir === 'up') return bars[Math.max(0, Math.min(st.bar, bars.length - 1))] || false;
        return false;
      }
      return false;
    },

    profilesSpec() {
      const S = XB.App.S;
      const cfg = S.config;
      const mod = App_mod();
      const rows = cfg.profiles.map((p) => {
        const active = p.id === cfg.activeProfileId;
        return T`<button type="button" class="profile-row ${active ? 'active' : ''}" data-focus="profile-${esc(p.id)}" data-action="profileSelect" data-arg="${esc(p.id)}"${active ? ' data-autofocus' : ''}>
          ${XB.avatars.render(p.avatar, p.accent)}
          <span class="pr-info"><span class="pr-name">${esc(p.name)}</span><span class="pr-sub">${esc(p.tag)} · ${p.pinned.length} на главной</span></span>
          <span class="pr-check ${active ? '' : 'pr-check-vacant'}">${active ? icon('check') : ''}</span>
        </button>`;
      }).join('');
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-md">
        <div class="modal-head"><div><h2>Профили</h2><p class="modal-sub">Геймпад, закреплённые игры, фон и акцентный цвет хранятся отдельно для каждого игрока</p></div></div>
        <div class="modal-body">
          <div class="profile-list">${rows}</div>
          <div class="modal-actions-row">
            <button type="button" class="btn btn-ghost" data-focus="profile-create" data-action="profileCreate">${icon('userPlus')}<span>Создать профиль</span></button>
            <button type="button" class="btn btn-soft" data-focus="profile-edit" data-action="profileEdit">${icon('edit')}<span>Редактировать профиль</span></button>
          </div>
        </div>
        <div class="modal-foot"><button type="button" class="btn btn-ghost" data-focus="profiles-close" data-action="profilesClose">Закрыть</button></div>
      </div>`;
    },

    confirmSpec(_root, p) {
      return `<div class="modal-backdrop"></div>
      <div class="modal modal-sm">
        <div class="modal-head"><h2>${esc(p.title)}</h2></div>
        <div class="modal-body">
          <div class="confirm-box">
            <span class="confirm-icon ${p.danger ? 'danger' : ''}">${icon(p.danger ? 'alert' : 'info')}</span>
            <div class="modal-text">${esc(p.message)}</div>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-focus="confirm-cancel" data-action="confirmCancel"${p.danger ? ' data-autofocus' : ''}>${esc(p.cancelLabel)}</button>
          <button type="button" class="btn ${p.danger ? 'btn-danger' : 'btn-primary'}" data-focus="confirm-ok" data-action="confirmOk"${p.danger ? '' : ' data-autofocus'}>${esc(p.confirmLabel)}</button>
        </div>
      </div>`;
    },

    confirm(opts) {
      return new Promise((resolve) => {
        this.open('confirm', {
          title: opts.title || T("Подтверждение"),
          message: opts.message || '',
          confirmLabel: opts.confirmLabel || T("Подтвердить"),
          cancelLabel: opts.cancelLabel || T("Отмена"),
          danger: Boolean(opts.danger),
          resolve
        });
      });
    },

    resolveConfirm(ok) {
      const inst = this.instances.confirm;
      if (!inst) return;
      const resolve = inst.params.resolve;
      this.close('confirm');
      if (resolve) resolve(Boolean(ok));
    },

    cleanupSpec(_root, p) {
      const modeLabel = { safe: T("Безопасный"), aggressive: T("Максимальный"), off: T("Выключен") };
      const summary = p.result || p.preview;
      const isResult = Boolean(p.result);
      let body = '';
      if (p.loading) {
        body = T`<div class="cleanup-loading"><span class="spinner"></span><span>Анализируем запущенные процессы…</span></div>`;
      } else if (p.error && !summary) {
        body = T`<div class="empty"><span class="ic">${icon('alert')}</span><div class="empty-title">Не удалось выполнить</div><div class="empty-text">${esc(p.error)}</div></div>`;
      } else if (summary) {
        const list = summary.closed || [];
        const stats = T`<div class="cleanup-summary">
          <div class="cleanup-stat"><div class="k">Режим</div><div class="v">${esc(modeLabel[summary.mode] || summary.mode || '—')}</div></div>
          <div class="cleanup-stat"><div class="k">${isResult ? T("Закрыто") : T("Будет закрыто")}</div><div class="v">${isResult ? summary.closed ? summary.closed.length : 0 : summary.attempted || list.length}</div></div>
          <div class="cleanup-stat"><div class="k">${isResult ? T("Освобождено") : T("Освободится")} ≈</div><div class="v">${summary.freedMb || 0} МБ</div></div>
        </div>`;
        let listHtml = '';
        if (list.length) {
          listHtml = `<div class="section-label">${isResult ? T("Закрытые процессы") : T("Будут закрыты")}</div><div class="proc-list">` +
          list.slice(0, 40).map((c) => T`<div class="proc-row"><span class="proc-name">${esc(c.name)}</span><span class="proc-meta">PID ${esc(c.pid)} · ${esc(c.memoryMb)} МБ</span></div>`).join('') +
          `</div>`;
        } else if (!p.loading) {
          listHtml = T`<div class="empty"><span class="ic">${icon('shield')}</span><div class="empty-title">Лишних фоновых процессов не найдено</div><div class="empty-text">Система уже готова к игре. Приложения из списка очистки не запущены.</div></div>`;
        }
        const warn = summary.mode === 'aggressive' ? T
        `<p class="set-note warn" style="margin-top:.7rem">Максимальный режим закрывает почти все пользовательские приложения, кроме системных служб, сети, звука и самого лаунчера. Несохранённые данные в открытых программах могут быть потеряны.</p>` : T
        `<p class="set-note" style="margin-top:.7rem">Системные службы, Wi-Fi и Bluetooth, звук, проводник, DS4Windows и сам лаунчер не затрагиваются.</p>`;
        const failed = isResult && summary.failed ? T`<p class="set-note warn" style="margin-top:.5rem">Не удалось закрыть процессов: ${summary.failed} (возможно, нужны права администратора).</p>` : '';
        body = stats + listHtml + warn + failed;
        if (p.error) body += `<p class="set-note warn" style="margin-top:.5rem">${esc(p.error)}</p>`;
      }
      const canRun = Boolean(p.preview && !p.result && !p.running && (p.preview.attempted || p.preview.closed && p.preview.closed.length));
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-md">
        <div class="modal-head"><div><h2>${isResult ? T("Результат очистки") : T("Очистка фоновых процессов")}</h2><p class="modal-sub">${esc(p.reason === 'preview' ? T("Проверка перед запуском игры") : T("Игровой режим"))}</p></div></div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot">
          ${canRun ? `<button type="button" class="btn ${p.preview.mode === 'aggressive' ? 'btn-danger' : 'btn-primary'}" data-focus="cleanup-run" data-action="cleanupRun">${icon('shield')}<span>${p.running ? T("Закрываем…") : T("Закрыть процессы")}</span></button>` : ''}
          <button type="button" class="btn btn-ghost" data-focus="cleanup-close" data-action="cleanupClose">Закрыть</button>
        </div>
      </div>`;
    },

    openCleanup() {
      const gm = XB.App.S.config.settings.gameMode;
      const p = { loading: true, preview: null, result: null, error: null, running: false, mode: gm.aggressiveness === 'off' ? 'safe' : gm.aggressiveness, reason: 'preview' };
      this.open('cleanup', p, 'cleanup-close');
      window.xbox.system.cleanupPreview().then((res) => {
        const inst = this.instances.cleanup;
        if (!inst) return;
        inst.params.loading = false;
        if (res && res.ok) inst.params.preview = res.summary;else
        inst.params.error = res && res.error || T("Не удалось получить список процессов");
        this.rerender('cleanup');
      }).catch((err) => {
        const inst = this.instances.cleanup;
        if (!inst) return;
        inst.params.loading = false;
        inst.params.error = err.message || String(err);
        this.rerender('cleanup');
      });
    },

    async runCleanup() {
      const inst = this.instances.cleanup;
      if (!inst || inst.params.running || inst.params.result) return;
      inst.params.running = true;
      inst.params.error = null;
      this.rerender('cleanup');
      try {
        const res = await window.xbox.system.cleanup({ mode: inst.params.mode });
        const inst2 = this.instances.cleanup;
        if (!inst2) return;
        inst2.params.running = false;
        if (res && res.ok) {
          inst2.params.result = res.summary;
          XB.App.toast(res.summary.closed.length ? T`Закрыто процессов: ${res.summary.closed.length} · освобождено ≈ ${res.summary.freedMb} МБ` : T("Лишних процессов не найдено"), 'success');
        } else {
          inst2.params.error = res && res.error || T("Ошибка очистки");
        }
        this.rerender('cleanup', 'cleanup-close');
      } catch (err) {
        const inst2 = this.instances.cleanup;
        if (!inst2) return;
        inst2.params.running = false;
        inst2.params.error = err.message || String(err);
        this.rerender('cleanup');
      }
    },

    /* ---------- Profile editor ---------- */

    profileEditSpec(_root, p) {
      const XBApp = XB.App;
      const S = XBApp.S;
      const existing = S.config.profiles.find((x) => x.id === p.profileId) || null;
      const d = p.draft;
      const bgNames = XBApp.BACKGROUNDS;
      const avatarButtons = XB.avatars.ids.map((id) => {
        const active = d.avatar === id ? ' active' : '';
        return `<button type="button" class="avatar-opt${active}" data-focus="pe-avatar-${id}" data-action="peAvatar" data-arg="${id}" title="${esc(XB.avatars.LABELS[id] || id)}">${XB.avatars.render(id, d.accent)}</button>`;
      }).join('');
      const accentButtons = XB.avatars.ACCENTS.map((c, i) => {
        const active = d.accent.toLowerCase() === c.toLowerCase() ? ' active' : '';
        return `<button type="button" class="accent-opt${active}" style="background:${c}" data-focus="pe-accent-${i}" data-action="peAccent" data-arg="${c}" title="${c}"></button>`;
      }).join('');
      const hasCustomBg = Boolean(d.backgroundDataUrl);
      const bgButtons = bgNames.map((b) => {
        const active = !hasCustomBg && d.background === b.id ? ' active' : '';
        return `<button type="button" class="bg-opt${active}" style="background-image:url('../../assets/backgrounds/${b.id}.svg')" data-focus="pe-bg-${b.id}" data-action="peBg" data-arg="${b.id}"><span>${esc(b.label)}</span></button>`;
      }).join('') + T`<button type="button" class="bg-opt custom${hasCustomBg ? ' active' : ''}"${hasCustomBg ? ` style="background-image:url('${esc(d.backgroundDataUrl)}')"` : ''} data-focus="pe-bg-custom" data-action="peBgCustom" title="Своя широкая обложка 16:9"><span>${hasCustomBg ? T("Своя обложка") : T("Своя 16:9")}</span></button>`;
      const bgClear = hasCustomBg ? T`<div class="set-actions" style="padding-top:.45rem"><button type="button" class="btn btn-ghost btn-sm" data-focus="pe-bg-clear" data-action="peBgClear">${icon('x')}<span>Убрать свою обложку</span></button></div>` : '';
      const canDelete = Boolean(existing) && !p.isNew && S.config.profiles.length > 1;
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-lg">
        <div class="modal-head"><div><h2>${p.isNew ? T("Новый профиль") : T("Редактор профиля")}</h2><p class="modal-sub">Имя и тег вводятся с помощью виртуальной клавиатуры или обычной клавиатуры ПК</p></div></div>
        <div class="modal-body">
          <div class="pe-layout">
            <div class="pe-preview">
              ${XB.avatars.render(d.avatar, d.accent)}
              <div class="pe-preview-name">${esc(d.name || T("Без имени"))}</div>
              <div class="pe-preview-gs"><span>${esc(d.tag || 'XGAME')}</span></div>
              <div class="pe-preview-actions">
                <button type="button" class="btn btn-soft" data-focus="pe-name" data-action="peEditField" data-arg="name">${icon('edit')}<span>Изменить имя</span></button>
                <button type="button" class="btn btn-soft" data-focus="pe-tag" data-action="peEditField" data-arg="tag">${icon('keyboard')}<span>Изменить тег</span></button>
              </div>
            </div>
            <div class="pe-sections">
              <div>
                <div class="pe-section-title">Геймерпик</div>
                <div class="avatar-grid">${avatarButtons}</div>
              </div>
              <div>
                <div class="pe-section-title">Акцентный цвет</div>
                <div class="accent-row">${accentButtons}</div>
              </div>
              <div>
                <div class="pe-section-title">Фон главного экрана</div>
                <div class="avatar-grid">${bgButtons}</div>
                ${bgClear}
              </div>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <div class="left">${canDelete ? T`<button type="button" class="btn btn-danger" data-focus="pe-delete" data-action="peDelete">${icon('trash')}<span>Удалить профиль</span></button>` : ''}</div>
          <button type="button" class="btn btn-ghost" data-focus="pe-cancel" data-action="peCancel">Отмена</button>
          <button type="button" class="btn btn-primary" data-focus="pe-save" data-action="peSave">${icon('check')}<span>${p.isNew ? T("Создать профиль") : T("Сохранить")}</span></button>
        </div>
      </div>`;
    },

    /* ---------- Game details ---------- */

    detailsSpec(_root, p) {
      const XBApp = XB.App;
      const S = XBApp.S;
      const profile = XBApp.activeProfile();
      const g = XBApp.game(p.gameId);
      if (!g) {
        return T`<div class="modal-backdrop"></div>
        <div class="modal modal-sm">
          <div class="modal-head"><div><h2>Игра не найдена</h2><p class="modal-sub">Возможно, локальная игра была удалена из библиотеки</p></div></div>
          <div class="modal-foot"><button type="button" class="btn btn-ghost" data-focus="det-close" data-action="detClose">Закрыть</button></div>
        </div>`;
      }
      const pinned = profile.pinned.includes(g.id);
      const fav = profile.favorites.includes(g.id);
      const source = XBApp.sourceLabel(g);
      const hero = XBApp.heroUrl(g);
      const cover = XBApp.coverUrl(g);
      const brand = `<div class="det-brand fallback"><span class="det-title logo-fallback">${esc(g.title)}</span></div>`;
      const chips = [];
      chips.push(T`<span class="chip accent">${icon('check')}Установлена</span>`);
      chips.push(`<span class="chip">${esc(source)}</span>`);
      if (g.isLocal) chips.push(T`<span class="chip">Добавлена вручную</span>`);
      if (g.rating) chips.push(`<span class="chip">${esc(g.rating)}</span>`);
      if (g.year) chips.push(`<span class="chip">${esc(g.year)}</span>`);
      const lastPlayed = g.lastPlayedAt ? XBApp.formatDate(g.lastPlayedAt) : '—';
      const actions = [];
      actions.push(`<button type="button" class="btn btn-primary btn-lg" data-focus="det-play" data-action="detPlay" data-arg="${esc(g.id)}" data-autofocus>${icon('play')}<span>${p.returnToRunning ? T("Вернуться в игру") : T("Играть")}</span></button>`);
      actions.push(`<button type="button" class="btn ${pinned ? 'btn-ghost' : 'btn-soft'}" data-focus="det-pin" data-action="detPin" data-arg="${esc(g.id)}">${icon(pinned ? 'pinFill' : 'pin')}<span>${pinned ? T("На главной") : T("Закрепить на главной")}</span></button>`);
      actions.push(`<button type="button" class="btn ${fav ? 'btn-ghost' : 'btn-soft'}" data-focus="det-fav" data-action="detFav" data-arg="${esc(g.id)}">${icon(fav ? 'heartFill' : 'heart')}<span>${fav ? T("В избранном") : T("В избранное")}</span></button>`);
      const hasMusic = Boolean(g.musicFile);
      actions.push(`<button type="button" class="btn btn-soft" data-focus="det-music" data-action="detMusic" data-arg="${esc(g.id)}">${icon('music')}<span>${hasMusic ? T("Сменить фоновую музыку") : T("Добавить фоновую музыку")}</span></button>`);
      if (hasMusic) {
        actions.push(T`<button type="button" class="btn btn-ghost" data-focus="det-clear-music" data-action="detClearMusic" data-arg="${esc(g.id)}">${icon('x')}<span>Убрать фоновую музыку</span></button>`);
      }
      actions.push(T`<button type="button" class="btn btn-soft" data-focus="det-ds4" data-action="detDs4" data-arg="${esc(g.id)}"><span class="toggle ${g.useDs4Windows ? 'on' : ''}"></span><span>Встроенный DS4 для игры</span></button>`);
      actions.push(`<button type="button" class="btn btn-soft" data-focus="det-cover" data-action="detCover" data-arg="${esc(g.id)}">${icon('image')}<span>${cover ? T("Сменить обложку плитки") : T("Добавить обложку плитки")}</span></button>`);
      if (cover) {
        actions.push(T`<button type="button" class="btn btn-ghost" data-focus="det-clear-cover" data-action="detClearCover" data-arg="${esc(g.id)}">${icon('x')}<span>Убрать обложку плитки</span></button>`);
      }
      actions.push(`<button type="button" class="btn btn-soft" data-focus="det-hero" data-action="detHero" data-arg="${esc(g.id)}">${icon('image')}<span>${g.heroDataUrl ? T("Сменить обложку главного экрана") : T("Обложка главного экрана")}</span></button>`);
      if (g.heroDataUrl) {
        actions.push(T`<button type="button" class="btn btn-ghost" data-focus="det-clear-hero" data-action="detClearHero" data-arg="${esc(g.id)}">${icon('x')}<span>Убрать обложку главного экрана</span></button>`);
      }
      if (g.isLocal) {
        actions.push(T`<button type="button" class="btn btn-danger" data-focus="det-remove" data-action="detRemove" data-arg="${esc(g.id)}">${icon('trash')}<span>Удалить из библиотеки</span></button>`);
      } else {
        actions.push(`<button type="button" class="btn ${g.hidden ? 'btn-soft' : 'btn-ghost'}" data-focus="det-hide" data-action="detHide" data-arg="${esc(g.id)}">${icon(g.hidden ? 'plus' : 'x')}<span>${g.hidden ? T("Вернуть в мою библиотеку") : T("Скрыть из моей библиотеки")}</span></button>`);
      }
      actions.push(T`<button type="button" class="btn btn-ghost" data-focus="det-close" data-action="detClose">Закрыть</button>`);
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-details">
        <div class="det-scroll">
          <div class="det-hero">${hero ? `<img src="${esc(hero)}" alt="">` : ''}</div>
          <div class="det-body">
            <div class="det-top">
              <div class="det-cover" style="--tc:${esc(g.accent || '#3a7d2c')}">${cover ? `<img src="${esc(cover)}" alt="">` : `<span class="gcard-noart">${esc(XBApp.initials(g.title))}</span>`}</div>
              <div class="det-main">
                <div class="det-kicker"><span>${esc(source)}</span><span>·</span><span>${g.isLocal ? T("Локальная игра") : T("Установленная игра")}</span></div>
                ${brand}
                ${g.tagline ? `<div class="det-tagline">${esc(g.tagline)}</div>` : ''}
                <div class="hero-meta" style="margin-top:.25rem">${chips.join('')}</div>
              </div>
            </div>
            <p class="det-desc">${esc(g.description || '')}</p>
            <div class="det-info">
              <div class="info-tile"><div class="k">Источник</div><div class="v" style="font-size:.92rem">${esc(source)}</div></div>
              <div class="info-tile"><div class="k">Тип</div><div class="v" style="font-size:.92rem">${g.isLocal ? T("Добавлена вручную") : T("Установленная игра")}</div></div>
              <div class="info-tile"><div class="k">Наиграно (${esc(XBApp.activeProfile().name)})</div><div class="v" style="font-size:.92rem">${Number(g.playtimeMs) >= 60000 ? esc(XBApp.formatDuration(Math.floor(g.playtimeMs / 60000) * 60000)) : Number(g.playtimeMs) > 0 ? T("меньше минуты") : T("ещё не играли")}</div></div>
              <div class="info-tile"><div class="k">Запусков</div><div class="v" style="font-size:.92rem">${Number(g.playCount) || 0} · последний: ${esc(lastPlayed)}</div></div>
            </div>
            ${g.install && g.install.executable ? `<div class="form-static mono" style="margin-top:.8rem">${esc(g.install.executable)}</div>` : ''}
            <div class="det-actions">${actions.join('')}</div>
            <p class="set-note" style="margin-top:.75rem">Обложка плитки — PNG, JPG или WebP 2:3 (обрезается до 480×720). Обложка главного экрана — широкое изображение 16:9 (1600×900): она показывается фоном главной страницы, в шапке «Подробнее» и на экране запуска. Обе обложки можно менять независимо.</p>
            <p class="set-note" style="margin-top:.35rem">${hasMusic && g.musicName ? T`Фоновая музыка: «${g.musicName}». Играет в главном меню, когда выбрана эта игра.` : T("Фоновая музыка играет в главном меню, когда выбрана эта игра. Поддерживаются MP3, WAV, OGG, FLAC, M4A, AAC и Opus (до 40 МБ).")}</p>
          </div>
        </div>
      </div>`;
    },

    /* ---------- Game appearance: tile cover + Home screen cover ---------- */

    appearanceSpec(_root, p) {
      const XBApp = XB.App;
      const g = XBApp.game(p.gameId);
      if (!g) {
        return T`<div class="modal-backdrop"></div>
        <div class="modal modal-sm">
          <div class="modal-head"><div><h2>Игра не найдена</h2><p class="modal-sub">Возможно, локальная игра была удалена из библиотеки</p></div></div>
          <div class="modal-foot"><button type="button" class="btn btn-ghost" data-focus="ap-close" data-action="appearanceClose">Закрыть</button></div>
        </div>`;
      }
      const cover = XBApp.coverUrl(g);
      const wide = g.heroDataUrl || '';
      const ini = XBApp.initials(g.title);
      const coverPreview = cover ?
      `<img src="${esc(cover)}" alt="">` :
      `<span class="gcard-noart" style="--tc:${esc(g.accent || '#3a7d2c')}">${esc(ini)}</span>`;
      const widePreview = wide ?
      `<img src="${esc(wide)}" alt="">` : T
      `<span class="ap-empty">${icon('image')}<span>Широкая обложка не задана</span></span>`;
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-lg modal-appearance">
        <div class="modal-head"><div><h2>Обложки игры «${esc(g.title)}»</h2><p class="modal-sub">Плитка в «Моих играх» и широкий фон главного экрана настраиваются независимо</p></div></div>
        <div class="modal-body">
          <div class="ap-grid">
            <div class="ap-card">
              <div class="ap-preview ap-cover" style="--tc:${esc(g.accent || '#3a7d2c')}">${coverPreview}</div>
              <div class="ap-title">Обложка плитки</div>
              <div class="ap-desc">Показывается на плитке в «Моих играх», в сетке Библиотеки и Поиска, а также в «Подробнее». Формат 2:3 — изображение обрезается до 480×720 JPEG.</div>
              <div class="set-actions">
                <button type="button" class="btn btn-soft" data-focus="ap-cover" data-action="apCover" data-arg="${esc(g.id)}" data-autofocus>${icon('image')}<span>${cover ? T("Сменить обложку") : T("Добавить обложку")}</span></button>
                ${cover ? T`<button type="button" class="btn btn-ghost" data-focus="ap-clear-cover" data-action="apClearCover" data-arg="${esc(g.id)}">${icon('x')}<span>Убрать</span></button>` : ''}
              </div>
            </div>
            <div class="ap-card">
              <div class="ap-preview ap-wide">${widePreview}</div>
              <div class="ap-title">Обложка главного экрана</div>
              <div class="ap-desc">Широкий баннер 16:9: фон главного экрана, когда выбрана эта игра, шапка «Подробнее» и экран запуска. Обрезается до 1600×900 JPEG.</div>
              <div class="set-actions">
                <button type="button" class="btn btn-soft" data-focus="ap-hero" data-action="apHero" data-arg="${esc(g.id)}">${icon('image')}<span>${wide ? T("Сменить обложку") : T("Добавить обложку")}</span></button>
                ${wide ? T`<button type="button" class="btn btn-ghost" data-focus="ap-clear-hero" data-action="apClearHero" data-arg="${esc(g.id)}">${icon('x')}<span>Убрать</span></button>` : ''}
              </div>
            </div>
          </div>
          <p class="set-note" style="margin-top:.9rem">Если обложка главного экрана не задана, фоном служит обложка плитки, а без неё — фон профиля из «Настройки → Интерфейс» (пресет или своя обложка 16:9).</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-focus="ap-close" data-action="appearanceClose">Закрыть</button>
        </div>
      </div>`;
    },

    /* ---------- Virtual keyboard ---------- */

    VK_LAYOUTS: {
      ru: [
      [T("й"), T("ц"), T("у"), T("к"), T("е"), T("н"), T("г"), T("ш"), T("щ"), T("з"), T("х"), T("ъ")],
      [T("ф"), T("ы"), T("в"), T("а"), T("п"), T("р"), T("о"), T("л"), T("д"), T("ж"), T("э"), T("ё")],
      [T("я"), T("ч"), T("с"), T("м"), T("и"), T("т"), T("ь"), T("б"), T("ю")]],

      en: [
      ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
      ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
      ['z', 'x', 'c', 'v', 'b', 'n', 'm']]

    },

    keyboardSpec(_root, p, inst) {
      const st = p.vk;
      const rows = this.VK_LAYOUTS[st.lang] || this.VK_LAYOUTS.ru;
      const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '_', '.', '@'];
      const renderRow = (chars, rIdx) => `<div class="vk-row">` + chars.map((ch, i) => {
        const label = st.shift ? ch.toUpperCase() : ch;
        return `<button type="button" class="vk-key" data-focus="vk-k-${rIdx}-${i}" data-action="vkKey" data-arg="${esc(label)}">${esc(label)}</button>`;
      }).join('') + `</div>`;
      const rowsHtml = [renderRow(digits, 0), ...rows.map((r, i) => renderRow(r, i + 1))].join('');
      const value = st.value || '';
      const shown = value ?
      p.mask ? `<span class="vk-mask">${esc('•'.repeat(Array.from(value).length))}</span>` : esc(value) :
      `<span class="vk-placeholder">${esc(p.placeholder || (p.mask ? T("Введите пароль…") : T("Введите текст…")))}</span>`;
      const counter = p.maxLength ? `${Array.from(value).length} / ${p.maxLength}` : T`${Array.from(value).length} симв.`;
      const langLabel = st.lang === 'ru' ? T("РУС") : 'ENG';
      const vkHint = p.mask ? T("Символы скрыты · Tab — сменить язык · Enter — готово") : T("Клавиатура ПК работает сразу · Tab — сменить язык · Enter — готово");
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-vk">
        <div class="modal-head"><div><h2>${esc(p.title || T("Виртуальная клавиатура"))}</h2>${p.subtitle ? `<p class="modal-sub">${esc(p.subtitle)}</p>` : ''}</div></div>
        <div class="modal-body">
          <div class="vk-top">
            <div class="vk-display" id="vk-display">${shown}<span class="search-caret" style="margin-left:.12rem"></span></div>
            <div class="vk-meta"><span>${counter}</span><span>${vkHint}</span></div>
          </div>
          <div class="vk-rows">${rowsHtml}</div>
          <div class="vk-actions">
            <button type="button" class="vk-key wide" data-focus="vk-lang" data-action="vkLang">${icon('globe')}<span>${langLabel}</span></button>
            <button type="button" class="vk-key wide ${st.shift ? 'accent' : ''}" data-focus="vk-shift" data-action="vkShift">⇧ Регистр</button>
            <button type="button" class="vk-key space" data-focus="vk-space" data-action="vkKey" data-arg=" ">Пробел</button>
            <button type="button" class="vk-key wide" data-focus="vk-back" data-action="vkBack">${icon('chevronLeft')}<span>Стереть</span></button>
            <button type="button" class="vk-key wide" data-focus="vk-clear" data-action="vkClear">Очистить</button>
            <button type="button" class="vk-key wide" data-focus="vk-cancel" data-action="vkCancel">Отмена</button>
            <button type="button" class="vk-key wide accent" data-focus="vk-done" data-action="vkDone">${icon('check')}<span>Готово</span></button>
          </div>
        </div>
      </div>`;
    },

    vkInsert(inst, ch) {
      if (!inst || !ch) return;
      const p = inst.params;
      const st = p.vk;
      const max = Number(p.maxLength) || 0;
      if (max && Array.from(st.value).length >= max) {
        Sound.play('error');
        return;
      }
      st.value += ch;
      if (p.onChange) {try {p.onChange(st.value);} catch {/* ignore */}}
      this.rerender('keyboard');
    },

    vkBack(inst) {
      if (!inst) return;
      const st = inst.params.vk;
      if (!st.value) {Sound.play('error');return;}
      const chars = Array.from(st.value);
      chars.pop();
      st.value = chars.join('');
      if (inst.params.onChange) {try {inst.params.onChange(st.value);} catch {/* ignore */}}
      this.rerender('keyboard', 'vk-back');
    },

    vkClear(inst) {
      if (!inst) return;
      inst.params.vk.value = '';
      if (inst.params.onChange) {try {inst.params.onChange('');} catch {/* ignore */}}
      this.rerender('keyboard', 'vk-clear');
    },

    vkToggleLang(inst) {
      if (!inst) return;
      inst.params.vk.lang = inst.params.vk.lang === 'ru' ? 'en' : 'ru';
      this.rerender('keyboard', 'vk-lang');
    },

    vkToggleShift(inst) {
      if (!inst) return;
      inst.params.vk.shift = !inst.params.vk.shift;
      this.rerender('keyboard', 'vk-shift');
    },

    vkDone(inst) {
      if (!inst) return;
      const value = inst.params.vk.value;
      const cb = inst.params.onDone;
      this.close('keyboard');
      if (cb) {try {cb(value);} catch (err) {console.error(err);}}
    },

    vkCancel(inst) {
      if (!inst) return;
      const cb = inst.params.onCancel;
      this.close('keyboard');
      if (cb) {try {cb();} catch (err) {console.error(err);}}
    },

    openKeyboard(opts) {
      const initial = String(opts.value || '');
      const params = {
        title: opts.title || T("Виртуальная клавиатура"),
        subtitle: opts.subtitle || '',
        placeholder: opts.placeholder || (opts.mask ? T("Введите пароль…") : T("Введите текст…")),
        maxLength: opts.maxLength || 0,
        mask: Boolean(opts.mask),
        onDone: opts.onDone || null,
        onCancel: opts.onCancel || null,
        onChange: opts.onChange || null,
        onBack: () => {this.vkCancel(this.instances.keyboard);return true;},
        vk: {
          lang: opts.lang || (/[а-яё]/i.test(initial) ? 'ru' : 'en'),
          shift: Boolean(opts.shift),
          value: initial
        }
      };
      return this.open('keyboard', params, 'vk-done');
    },

    /* ---------- Add local game ---------- */

    addLocalSpec(_root, p) {
      const cover = p.coverDataUrl ?
      `<img src="${esc(p.coverDataUrl)}" alt="">` :
      icon('image');
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-md">
        <div class="modal-head"><div><h2>Добавить игру вручную</h2><p class="modal-sub">Лаунчер запустит указанный файл и будет отслеживать процесс, чтобы вернуть управление после выхода</p></div></div>
        <div class="modal-body">
          <div class="form-grid">
            <div class="form-field full">
              <span class="form-label">Исполняемый файл</span>
              <div class="form-static mono">${esc(p.path || '')}</div>
            </div>
            <div class="form-field">
              <span class="form-label">Название игры</span>
              <button type="button" class="form-input" data-focus="al-title" data-action="alEdit" data-arg="title"><span class="form-value">${esc(p.title || T("Без названия"))}</span>${icon('edit')}</button>
            </div>
            <div class="form-field">
              <span class="form-label">Имя процесса (необязательно)</span>
              <button type="button" class="form-input" data-focus="al-process" data-action="alEdit" data-arg="processName"><span class="form-value ${p.processName ? '' : 'placeholder'}">${esc(p.processName || T("Определяется автоматически"))}</span>${icon('edit')}</button>
            </div>
            <div class="form-field full">
              <span class="form-label">Аргументы запуска (необязательно)</span>
              <button type="button" class="form-input" data-focus="al-args" data-action="alEdit" data-arg="args"><span class="form-value ${p.args ? '' : 'placeholder'}">${esc(p.args || T("Без аргументов"))}</span>${icon('edit')}</button>
            </div>
            <div class="form-field full">
              <span class="form-label">Обложка (необязательно, изображение 2:3)</span>
              <div class="al-cover-row">
                <div class="al-cover-preview">${cover}</div>
                <button type="button" class="btn btn-soft" data-focus="al-cover" data-action="alPickCover">${icon('image')}<span>${p.coverDataUrl ? T("Заменить обложку") : T("Выбрать обложку")}</span></button>
                ${p.coverDataUrl ? T`<button type="button" class="btn btn-ghost" data-focus="al-cover-clear" data-action="alClearCover">${icon('x')}<span>Убрать</span></button>` : ''}
              </div>
            </div>
          </div>
          <p class="set-note" style="margin-top:.8rem">Для .bat и .lnk файлов лаунчер отслеживает процессы по папке. Игры из Epic Games и Steam лучше добавлять через их лаунчеры — они обнаруживаются автоматически.</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-focus="al-cancel" data-action="alCancel">Отмена</button>
          <button type="button" class="btn btn-primary" data-focus="al-add" data-action="alAdd">${icon('plus')}<span>Добавить игру</span></button>
        </div>
      </div>`;
    },

    /* ---------- Wi-Fi & Bluetooth (own menus, work without explorer.exe) ---------- */

    BT_KIND_ICON: { gamepad: 'gamepad', audio: 'headset', keyboard: 'keyboard', mouse: 'mouse', phone: 'phone', device: 'bluetooth' },

    netTestMode(p) {
      const app = XB.App && XB.App.S ? XB.App.S.app : null;
      return Boolean(p && p.simulated || app && app.tweaksOff);
    },

    netBannerHtml(p) {
      const bits = [];
      if (this.netTestMode(p)) {
        bits.push(T`<div class="net-banner info">${icon('info')}<span><b>Тестовый режим.</b> Реальные Wi-Fi и Bluetooth не переключаются (XBOX_SYSTEM_TWEAKS_OFF=1) — изменения показываются только в этом окне.</span></div>`);
      }
      if (p.notice && p.notice.text) {
        const t = p.notice.type || 'info';
        bits.push(`<div class="net-banner ${esc(t)}">${p.notice.busy ? '<span class="spinner"></span>' : icon(t === 'error' ? 'alert' : t === 'success' ? 'check' : 'info')}<span>${esc(p.notice.text)}</span></div>`);
      }
      return bits.join('');
    },

    wifiSpec(_root, p) {
      const data = p.data;
      const busy = Boolean(p.busy);
      const radio = data ? data.radio : 'unknown';
      const radioOff = radio === 'off' || radio === 'disabled';
      const nets = data && Array.isArray(data.networks) ? data.networks : [];
      const rows = nets.map((n, i) => {
        const connecting = Boolean(busy && p.busy === 'connect' && p.busySsid === n.ssid);
        const badges = [];
        if (n.connected) badges.push(T`<span class="chip accent">${icon('check')}Подключено</span>`);else
        if (n.known) badges.push(T("<span class=\"chip\">Известная сеть</span>"));
        if (n.security === 'open') badges.push(T("<span class=\"chip warn\">Открытая</span>"));else
        if (n.security === 'wep') badges.push('<span class="chip warn">WEP</span>');else
        if (n.security === 'enterprise') badges.push('<span class="chip warn">802.1X</span>');
        const secIcon = n.security === 'open' ? 'globe' : 'lock';
        const secText = n.security === 'open' ? T("Без пароля") : n.security === 'wep' ? T("WEP — не поддерживается") : n.security === 'enterprise' ? T("Корпоративная 802.1X") : T("Защищена паролем");
        const metaBits = [`<span class="net-sec">${icon(secIcon)}<span>${esc(secText)}</span></span>`];
        if (n.band) metaBits.push(`<span>${esc(n.band)}</span>`);
        metaBits.push(`<span>${Number(n.signal) || 0}%</span>`);
        const act = connecting ? T("<span class=\"spinner\"></span><span>Подключение…</span>") :

        n.connected ? `<span class="net-check">${icon('check')}</span>` : icon('chevronRight');
        const rowHtml = `<button type="button" class="net-row${n.connected ? ' connected' : ''}" data-focus="wifi-net-${i}" data-action="wifiPick" data-arg="${esc(n.ssid)}"${busy ? ' aria-disabled="true"' : ''} title="${n.connected ? T("Вы уже подключены к этой сети") : n.known ? T("Подключиться по сохранённому профилю") : T("Подключиться к сети")}">
          <span class="net-ic">${icon('wifi')}</span>
          <span class="net-main"><span class="net-name">${esc(n.ssid)}</span><span class="net-meta">${metaBits.join('<span class="dot-sep">·</span>')}</span></span>
          <span class="net-side">${badges.join('')}<span class="net-act">${act}</span></span>
        </button>`;
        if (!n.known) return rowHtml;
        const forgetting = Boolean(busy && p.busy === 'forget' && p.busySsid === n.ssid);
        return T`<div class="net-row-wrap">${rowHtml}<button type="button" class="btn btn-ghost btn-sm net-forget" data-focus="wifi-forget-${i}" data-action="wifiForget" data-arg="${esc(n.ssid)}" title="Удалить сохранённый профиль этой сети"${busy ? ' aria-disabled="true"' : ''}>${forgetting ? '<span class="spinner"></span>' : icon('x')}<span>${forgetting ? T("Забываем…") : T("Забыть")}</span></button></div>`;
      }).join('');

      const current = data && data.connected ? T
      `<div class="net-current">
            <div class="net-current-ic">${icon('wifi')}</div>
            <div class="net-current-text">
              <div class="net-current-label">Текущее подключение</div>
              <div class="net-current-name">${esc(data.ssid || 'Wi-Fi')}</div>
              <div class="net-current-sub">${esc([data.interfaceName, typeof data.signal === 'number' ? T`Сигнал ${Math.round(data.signal)}%` : ''].filter(Boolean).join(' · ') || 'Wi-Fi')}</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-focus="wifi-disconnect" data-action="wifiDisconnect"${busy ? ' aria-disabled="true"' : ''}>${icon('x')}<span>${busy === 'disconnect' ? T("Отключаем…") : T("Отключиться")}</span></button>
          </div>` :
      data && data.available !== false && !radioOff ? T
      `<div class="net-current off"><div class="net-current-ic">${icon('offline')}</div><div class="net-current-text"><div class="net-current-label">Текущее подключение</div><div class="net-current-name">Нет подключения</div><div class="net-current-sub">${esc(data.interfaceName ? T`Адаптер: ${data.interfaceName}` : T("Выберите сеть из списка ниже"))}</div></div></div>` :
      '';

      let body = '';
      if (!data && p.loading) {
        body = T`<div class="cleanup-loading"><span class="spinner"></span><span>Сканируем Wi-Fi-сети…</span></div>`;
      } else if (!data) {
        body = T`<div class="empty"><span class="ic">${icon('alert')}</span><div class="empty-title">Не удалось получить список сетей</div><div class="empty-text">${esc(p.error || T("Нажмите «Обновить», чтобы повторить сканирование."))}</div></div>`;
      } else if (data.available === false) {
        body = T`<div class="empty"><span class="ic">${icon('offline')}</span><div class="empty-title">Wi-Fi-адаптер не найден</div><div class="empty-text">Проверьте, что Wi-Fi включён в системе и служба WLAN работает. Список сетей появится после обновления.</div></div>`;
      } else if (radioOff) {
        body = T`<div class="empty"><span class="ic">${icon('offline')}</span><div class="empty-title">Wi-Fi выключен</div><div class="empty-text">Нажмите на переключатель «Включить Wi-Fi» выше — лаунчер включит радиомодуль и обновит список сетей. Если кнопка не сработает, проверьте аппаратный переключатель Wi-Fi на корпусе ноутбука.</div></div>`;
      } else if (!nets.length) {
        body = T`<div class="empty"><span class="ic">${icon('wifi')}</span><div class="empty-title">Сети не найдены</div><div class="empty-text">Рядом нет доступных Wi-Fi-сетей или сканирование ещё не завершилось. Нажмите «Обновить».</div></div>`;
      } else {
        body = T`<div class="section-label">Доступные сети</div><div class="net-list">${rows}</div>`;
      }

      const radioLabel = radio === 'on' ? T("Wi-Fi включён") : radio === 'unknown' ? T("Wi-Fi: состояние неизвестно") : T("Wi-Fi выключен");
      const toggleHint = radio === 'on' ? T("Нажмите, чтобы выключить радиомодуль Wi-Fi") : T("Нажмите, чтобы включить радиомодуль Wi-Fi");
      const toggleText = busy === 'radio' ? T("Переключаем радиомодуль…") : toggleHint;
      const count = data && data.available !== false && !radioOff ? T
      `Сетей рядом: ${nets.length}${data.interfaceName ? T` · адаптер: ${esc(data.interfaceName)}` : ''}` :
      '';
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-lg modal-net modal-wifi">
        <div class="modal-head"><div><h2>${icon('wifi')}<span>Wi-Fi</span></h2><p class="modal-sub">Собственное меню лаунчера: подключение, отключение и переключение радиомодуля работают без Проводника и приложения «Параметры Windows».</p></div></div>
        <div class="modal-body">
          ${this.netBannerHtml(p)}
          <div class="net-toolbar">
            <button type="button" class="net-radio ${radio === 'on' ? 'on' : radio === 'unknown' ? '' : 'off'}" data-focus="wifi-radio" data-action="wifiToggleRadio" title="${esc(toggleHint)}"${busy ? ' aria-disabled="true"' : ''}>
              <span class="toggle ${radio === 'on' ? 'on' : ''}"></span>
              <span class="net-radio-text"><b>${esc(radioLabel)}</b><small>${esc(toggleText)}</small></span>
            </button>
            <span class="net-count">${count}</span>
          </div>
          ${current}
          ${body}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-soft" data-focus="wifi-refresh" data-action="wifiRefresh"${p.refreshing ? ' aria-disabled="true"' : ''}>${p.refreshing ? '<span class="spinner"></span>' : icon('refresh')}<span>${p.refreshing ? T("Сканируем…") : T("Обновить")}</span></button>
          <button type="button" class="btn btn-ghost" data-focus="wifi-close" data-action="wifiClose">Закрыть</button>
        </div>
      </div>`;
    },

    bluetoothSpec(_root, p) {
      const data = p.data;
      const busy = Boolean(p.busy);
      const radio = data ? data.radio : 'unknown';
      const radioOff = radio === 'off' || radio === 'disabled';
      const devices = data && Array.isArray(data.devices) ? data.devices : [];
      const kindIcons = this.BT_KIND_ICON;
      const rows = devices.map((d, i) => {
        const connecting = Boolean(busy && p.busy === d.id);
        const ic = kindIcons[d.kind] || 'bluetooth';
        const transport = d.transport === 'le' ? 'Bluetooth LE' : T("Классический Bluetooth");
        const statusChip = connecting ? T
        `<span class="chip accent"><span class="spinner"></span>Подключение…</span>` :
        d.connected ? T
        `<span class="chip accent">${icon('check')}Подключено</span>` : T("<span class=\"chip\">Не подключено</span>");

        const act = connecting ? T("<span class=\"spinner\"></span><span>Подключение…</span>") :

        d.connected ? `<span class="net-check">${icon('check')}</span>` : icon('chevronRight');
        return `<button type="button" class="net-row bt-row${d.connected ? ' connected' : ''}" data-focus="bt-dev-${i}" data-action="btPick" data-arg="${esc(d.id)}"${busy && !connecting ? ' aria-disabled="true"' : ''} title="${d.connected ? T("Устройство уже подключено") : T("Подключить устройство")}">
          <span class="net-ic">${connecting ? '<span class="spinner"></span>' : icon(ic)}</span>
          <span class="net-main"><span class="net-name">${esc(d.name)}</span><span class="net-meta"><span>${esc(transport)}</span>${d.paired ? T("<span class=\"dot-sep\">·</span><span>Сопряжено</span>") : ''}</span></span>
          <span class="net-side">${statusChip}<span class="net-act">${act}</span></span>
        </button>`;
      }).join('');

      let body = '';
      if (!data && p.loading) {
        body = T`<div class="cleanup-loading"><span class="spinner"></span><span>Ищем Bluetooth-устройства…</span></div>`;
      } else if (!data) {
        body = T`<div class="empty"><span class="ic">${icon('alert')}</span><div class="empty-title">Не удалось получить список устройств Bluetooth</div><div class="empty-text">${esc(p.error || T("Нажмите «Обновить», чтобы повторить поиск."))}</div></div>`;
      } else if (data.available === false) {
        body = T`<div class="empty"><span class="ic">${icon('bluetooth')}</span><div class="empty-title">Bluetooth-адаптер не найден</div><div class="empty-text">Проверьте, что адаптер Bluetooth включён в системе. Если он появится позже, нажмите «Обновить».</div></div>`;
      } else if (radioOff) {
        body = T`<div class="empty"><span class="ic">${icon('bluetooth')}</span><div class="empty-title">Bluetooth выключен</div><div class="empty-text">Нажмите на переключатель «Включить Bluetooth» выше — лаунчер включит радиомодуль и обновит список устройств.</div></div>`;
      } else if (!devices.length) {
        body = T`<div class="empty"><span class="ic">${icon('bluetooth')}</span><div class="empty-title">Сопряжённые устройства не найдены</div><div class="empty-text">Включите Bluetooth-устройство и нажмите «Обновить». Новые устройства не сопрягаются из лаунчера: сначала добавьте их в «Параметрах Windows → Bluetooth и устройства», после чего они появятся здесь.</div></div>`;
      } else {
        body = T`<div class="section-label">Устройства Bluetooth</div><div class="net-list">${rows}</div>`;
      }

      const radioLabel = radio === 'on' ? T("Bluetooth включён") : radio === 'unknown' ? T("Bluetooth: состояние неизвестно") : T("Bluetooth выключен");
      const toggleHint = radio === 'on' ? T("Нажмите, чтобы выключить радиомодуль Bluetooth") : T("Нажмите, чтобы включить радиомодуль Bluetooth");
      const toggleText = busy === 'radio' ? T("Переключаем радиомодуль…") : toggleHint;
      const count = data && data.available !== false && !radioOff ? T`Устройств: ${devices.length}` : '';
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-lg modal-net modal-bt">
        <div class="modal-head"><div><h2>${icon('bluetooth')}<span>Bluetooth</span></h2><p class="modal-sub">Собственное меню лаунчера: просмотр сопряжённых устройств, подключение и переключение радиомодуля без Проводника и «Параметров Windows».</p></div></div>
        <div class="modal-body">
          ${this.netBannerHtml(p)}
          <div class="net-toolbar">
            <button type="button" class="net-radio ${radio === 'on' ? 'on' : radio === 'unknown' ? '' : 'off'}" data-focus="bt-radio" data-action="btToggleRadio" title="${esc(toggleHint)}"${busy ? ' aria-disabled="true"' : ''}>
              <span class="toggle ${radio === 'on' ? 'on' : ''}"></span>
              <span class="net-radio-text"><b>${esc(radioLabel)}</b><small>${esc(toggleText)}</small></span>
            </button>
            <span class="net-count">${count}</span>
          </div>
          ${body}
          <p class="set-note net-note">Новые устройства не сопрягаются из лаунчера: сначала добавьте их в «Параметрах Windows → Bluetooth и устройства». Подключение уже сопряжённого устройства выполняется кнопкой на устройстве; для аудиогарнитур Windows может кратковременно подключить служебные профили (A2DP/AVRCP/HFP).</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-soft" data-focus="bt-refresh" data-action="btRefresh"${p.refreshing ? ' aria-disabled="true"' : ''}>${p.refreshing ? '<span class="spinner"></span>' : icon('refresh')}<span>${p.refreshing ? T("Ищем…") : T("Обновить")}</span></button>
          <button type="button" class="btn btn-ghost" data-focus="bt-close" data-action="btClose">Закрыть</button>
        </div>
      </div>`;
    },

    openWifi() {
      const cached = XB.App && XB.App.S && XB.App.S.wifi || null;
      const hasList = cached && cached.available !== false && cached.radio !== 'off' && cached.radio !== 'disabled' && Array.isArray(cached.networks) && cached.networks.length;
      this.open('wifi', {
        data: cached, loading: !cached, error: null, busy: null, busySsid: '', notice: null,
        simulated: Boolean(cached && cached.simulated), refreshing: false, firstLoad: true
      }, hasList ? 'wifi-net-0' : 'wifi-refresh');
      this.refreshWifi();
    },

    wifiViewForSsid(p, ssid) {
      const nets = p.data && Array.isArray(p.data.networks) ? p.data.networks : [];
      const idx = nets.findIndex((n) => n.ssid === ssid);
      return idx >= 0 ? `wifi-net-${idx}` : null;
    },

    async refreshWifi({ initialKey = null, keepNotice = false } = {}) {
      const inst = this.instances.wifi;
      if (!inst) return null;
      const p = inst.params;
      if (p.refreshing) return null;
      p.refreshing = true;
      p.loading = true;
      p.error = null;
      this.rerender('wifi');
      let res;
      try {res = await window.xbox.net.wifiState();}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.wifi;
      if (!cur) return res;
      const cp = cur.params;
      cp.refreshing = false;
      cp.loading = false;
      if (res && res.ok) {
        cp.data = res;
        cp.error = null;
        if (!keepNotice) cp.notice = null;
        if (XB.App && XB.App.S) XB.App.S.wifi = res;
        if (XB.App && XB.App.refreshSystem) XB.App.refreshSystem();
      } else {
        cp.error = res && res.error || T("Не удалось получить список Wi-Fi-сетей");
        cp.notice = { text: cp.error, type: 'error' };
      }
      let focus = initialKey;
      if (!focus && cp.firstLoad && cp.data && cp.data.ok && cp.data.available !== false) {
        const radioOff = cp.data.radio === 'off' || cp.data.radio === 'disabled';
        if (!radioOff && Array.isArray(cp.data.networks) && cp.data.networks.length) focus = 'wifi-net-0';else
        if (radioOff) focus = 'wifi-radio';
      }
      cp.firstLoad = false;
      this.rerender('wifi', focus);
      return res;
    },

    simWifiConnect(p, ssid) {
      const d = p.data;
      if (!d) return;
      d.connected = true;
      d.ssid = ssid;
      if (typeof d.signal !== 'number' || d.signal == null) d.signal = 80;
      if (Array.isArray(d.networks)) {
        for (const n of d.networks) {
          n.connected = n.ssid === ssid;
          if (n.ssid === ssid) n.known = true;
        }
      }
      if (Array.isArray(d.profiles) && !d.profiles.includes(ssid)) d.profiles = [...d.profiles, ssid];
      d.simulated = true;
      p.simulated = true;
    },

    simWifiDisconnect(p) {
      const d = p.data;
      if (!d) return;
      d.connected = false;
      d.ssid = '';
      d.signal = null;
      if (Array.isArray(d.networks)) for (const n of d.networks) n.connected = false;
      d.simulated = true;
      p.simulated = true;
    },

    async wifiConnectTo(ssid, password) {
      const inst = this.instances.wifi;
      if (!inst) return null;
      const p = inst.params;
      if (p.busy) return null;
      const beforeKey = this.wifiViewForSsid(p, ssid);
      p.busy = 'connect';
      p.busySsid = ssid;
      p.notice = { text: T`Подключение к сети «${ssid}»…`, type: 'info', busy: true };
      this.rerender('wifi', beforeKey || 'wifi-refresh');
      let res;
      try {res = await window.xbox.net.wifiConnect({ ssid, password: password == null ? '' : String(password) });}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.wifi;
      if (!cur) return res;
      const cp = cur.params;
      cp.busy = null;
      cp.busySsid = '';
      if (res && res.ok) {
        cp.notice = { text: res.message || (res.simulated ? T`Тестовый режим: подключение к «${ssid}» не выполнялось` : T`Подключено к сети «${ssid}»`), type: 'success' };
        XB.App.toast(res.simulated ? T("Тестовый режим: подключение имитировано") : T`Wi-Fi: подключено к «${ssid}»`, 'success', res.message || '');
        if (res.simulated) {
          this.simWifiConnect(cp, ssid);
          this.rerender('wifi', this.wifiViewForSsid(cp, ssid) || 'wifi-disconnect');
        } else {
          // Real connection: re-read the adapter state and keep focus on the network that was picked.
          const key = this.wifiViewForSsid(cp, ssid) || (cp.data && cp.data.connected ? 'wifi-disconnect' : 'wifi-refresh');
          await this.refreshWifi({ initialKey: key, keepNotice: true });
        }
      } else {
        const errText = res && res.error || T("Не удалось подключиться к сети");
        cp.notice = { text: errText, type: 'error' };
        XB.App.toast(T("Wi-Fi: не удалось подключиться"), 'error', errText);
        this.rerender('wifi', this.wifiViewForSsid(cp, ssid) || 'wifi-refresh');
      }
      return res;
    },

    async disconnectWifi() {
      const inst = this.instances.wifi;
      if (!inst) return null;
      const p = inst.params;
      if (p.busy) return null;
      p.busy = 'disconnect';
      p.notice = { text: T("Отключаем Wi-Fi…"), type: 'info', busy: true };
      this.rerender('wifi', 'wifi-disconnect');
      let res;
      try {res = await window.xbox.net.wifiDisconnect();}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.wifi;
      if (!cur) return res;
      const cp = cur.params;
      cp.busy = null;
      if (res && res.ok) {
        cp.notice = { text: res.message || (res.simulated ? T("Тестовый режим: отключение от Wi-Fi не выполнялось") : T("Wi-Fi отключён")), type: 'success' };
        XB.App.toast(res.simulated ? T("Тестовый режим: отключение имитировано") : T("Wi-Fi отключён"), 'success', res.message || '');
        if (res.simulated) {
          this.simWifiDisconnect(cp);
          this.rerender('wifi', cp.data && cp.data.networks && cp.data.networks.length ? 'wifi-net-0' : 'wifi-refresh');
        } else {
          const key = cp.data && Array.isArray(cp.data.networks) && cp.data.networks.length ? 'wifi-net-0' : 'wifi-radio';
          await this.refreshWifi({ initialKey: key, keepNotice: true });
        }
      } else {
        const errText = res && res.error || T("Не удалось отключиться от Wi-Fi");
        cp.notice = { text: errText, type: 'error' };
        XB.App.toast(T("Wi-Fi: не удалось отключиться"), 'error', errText);
        this.rerender('wifi', 'wifi-disconnect');
      }
      return res;
    },

    async forgetWifi(ssid) {
      const inst = this.instances.wifi;
      if (!inst) return null;
      const p = inst.params;
      if (p.busy) return null;
      const name = String(ssid == null ? '' : ssid);
      p.busy = 'forget';
      p.busySsid = name;
      p.notice = { text: T`Забываем сеть «${name}»…`, type: 'info', busy: true };
      this.rerender('wifi');
      let res;
      try {res = await window.xbox.net.wifiForget(name);}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.wifi;
      if (!cur) return res;
      const cp = cur.params;
      cp.busy = null;
      cp.busySsid = null;
      if (res && res.ok) {
        cp.notice = { text: res.message || T`Сеть «${name}» забыта`, type: 'success' };
        XB.App.toast(T`Сеть «${name}» забыта`, 'success', T("Для повторного подключения понадобится пароль"));
        if (res.simulated) {
          const nets = cp.data && Array.isArray(cp.data.networks) ? cp.data.networks : [];
          for (const n of nets) if (n.ssid === name) n.known = false;
          this.rerender('wifi', nets.length ? 'wifi-net-0' : 'wifi-refresh');
        } else {
          const key = cp.data && Array.isArray(cp.data.networks) && cp.data.networks.length ? 'wifi-net-0' : 'wifi-refresh';
          await this.refreshWifi({ initialKey: key, keepNotice: true });
        }
      } else {
        const errText = res && res.error || T`Не удалось забыть сеть «${name}»`;
        cp.notice = { text: errText, type: 'error' };
        XB.App.toast(T("Wi-Fi: не удалось забыть сеть"), 'error', errText);
        this.rerender('wifi');
      }
      return res;
    },

    async toggleWifiRadio() {
      const inst = this.instances.wifi;
      if (!inst) return null;
      const p = inst.params;
      if (p.busy) return null;
      const curRadio = p.data ? p.data.radio : 'unknown';
      // Unknown state is treated as "try to turn on" only when it is not explicitly on; an explicit "on" turns off.
      const target = curRadio === 'on' ? false : true;
      p.busy = 'radio';
      p.notice = { text: target ? T("Включаем радиомодуль Wi-Fi…") : T("Выключаем радиомодуль Wi-Fi…"), type: 'info', busy: true };
      this.rerender('wifi', 'wifi-radio');
      let res;
      try {res = await window.xbox.net.wifiRadio(target);}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.wifi;
      if (!cur) return res;
      const cp = cur.params;
      cp.busy = null;
      if (res && res.ok) {
        cp.notice = { text: res.message || (target ? T("Wi-Fi включён") : T("Wi-Fi выключен")), type: 'success' };
        if (res.simulated) {
          if (cp.data) {cp.data.radio = res.radio || (target ? 'on' : 'off');cp.data.simulated = true;}
          cp.simulated = true;
          this.rerender('wifi', 'wifi-radio');
        } else {
          // Real toggle: re-read the adapter state (radio, networks) — focus lands on the radio control.
          await this.refreshWifi({ initialKey: 'wifi-radio', keepNotice: true });
        }
      } else {
        const errText = res && res.error || T("Не удалось переключить радиомодуль Wi-Fi");
        cp.notice = { text: errText, type: 'error' };
        XB.App.toast(T("Wi-Fi: не удалось переключить радиомодуль"), 'error', errText);
        this.rerender('wifi', 'wifi-radio');
      }
      return res;
    },

    /* ---------- Bluetooth overlay methods ---------- */

    openBluetooth() {
      const cached = XB.App && XB.App.S && XB.App.S.bt || null;
      const radioOff = cached && (cached.radio === 'off' || cached.radio === 'disabled');
      const hasList = cached && cached.available !== false && !radioOff && Array.isArray(cached.devices) && cached.devices.length;
      this.open('bluetooth', {
        data: cached, loading: !cached, error: null, busy: null, notice: null,
        simulated: Boolean(cached && cached.simulated), refreshing: false, firstLoad: true
      }, hasList ? 'bt-dev-0' : 'bt-refresh');
      this.refreshBluetooth();
    },

    btViewForId(p, id) {
      const list = p.data && Array.isArray(p.data.devices) ? p.data.devices : [];
      const idx = list.findIndex((d) => d.id === id);
      return idx >= 0 ? `bt-dev-${idx}` : null;
    },

    async refreshBluetooth({ initialKey = null, keepNotice = false } = {}) {
      const inst = this.instances.bluetooth;
      if (!inst) return null;
      const p = inst.params;
      if (p.refreshing) return null;
      p.refreshing = true;
      p.loading = true;
      p.error = null;
      this.rerender('bluetooth');
      let res;
      try {res = await window.xbox.net.btState();}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.bluetooth;
      if (!cur) return res;
      const cp = cur.params;
      cp.refreshing = false;
      cp.loading = false;
      if (res && res.ok) {
        cp.data = res;
        cp.error = null;
        if (!keepNotice) cp.notice = null;
        if (XB.App && XB.App.S) XB.App.S.bt = res;
        if (XB.App && XB.App.refreshSystem) XB.App.refreshSystem();
      } else {
        cp.error = res && res.error || T("Не удалось получить список устройств Bluetooth");
        cp.notice = { text: cp.error, type: 'error' };
      }
      let focus = initialKey;
      if (!focus && cp.firstLoad && cp.data && cp.data.ok && cp.data.available !== false) {
        const radioOff = cp.data.radio === 'off' || cp.data.radio === 'disabled';
        if (!radioOff && Array.isArray(cp.data.devices) && cp.data.devices.length) focus = 'bt-dev-0';else
        if (radioOff) focus = 'bt-radio';
      }
      cp.firstLoad = false;
      this.rerender('bluetooth', focus);
      return res;
    },

    async connectBluetoothDevice(id) {
      const inst = this.instances.bluetooth;
      if (!inst) return null;
      const p = inst.params;
      if (p.busy) return null;
      const dev = (p.data && Array.isArray(p.data.devices) ? p.data.devices : []).find((d) => d.id === id) || null;
      const name = dev ? dev.name : T("устройство");
      const beforeKey = this.btViewForId(p, id);
      p.busy = id;
      p.notice = { text: T`Подключение «${name}»…`, type: 'info', busy: true };
      this.rerender('bluetooth', beforeKey || 'bt-refresh');
      let res;
      try {res = await window.xbox.net.btConnect(id);}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.bluetooth;
      if (!cur) return res;
      const cp = cur.params;
      cp.busy = null;
      if (res && res.ok) {
        cp.notice = { text: res.message || T`Устройство «${name}» подключено`, type: 'success' };
        XB.App.toast(res.simulated ? T("Тестовый режим: подключение Bluetooth имитировано") : T`Bluetooth: «${name}» подключено`, 'success', res.message || '');
        if (res.simulated) {
          if (cp.data && Array.isArray(cp.data.devices)) {
            for (const d of cp.data.devices) if (d.id === id) {d.connected = true;d.status = 'Connected';}
            cp.data.simulated = true;
          }
          cp.simulated = true;
          this.rerender('bluetooth', this.btViewForId(cp, id) || 'bt-refresh');
        } else {
          await this.refreshBluetooth({ initialKey: this.btViewForId(cp, id) || 'bt-refresh', keepNotice: true });
        }
      } else {
        const errText = res && res.error || T("Не удалось подключить устройство Bluetooth");
        cp.notice = { text: errText, type: 'error' };
        XB.App.toast(T("Bluetooth: не удалось подключиться"), 'error', errText);
        this.rerender('bluetooth', this.btViewForId(cp, id) || 'bt-refresh');
      }
      return res;
    },

    async toggleBluetoothRadio() {
      const inst = this.instances.bluetooth;
      if (!inst) return null;
      const p = inst.params;
      if (p.busy) return null;
      const curRadio = p.data ? p.data.radio : 'unknown';
      const target = curRadio === 'on' ? false : true;
      p.busy = 'radio';
      p.notice = { text: target ? T("Включаем радиомодуль Bluetooth…") : T("Выключаем радиомодуль Bluetooth…"), type: 'info', busy: true };
      this.rerender('bluetooth', 'bt-radio');
      let res;
      try {res = await window.xbox.net.btRadio(target);}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      const cur = this.instances.bluetooth;
      if (!cur) return res;
      const cp = cur.params;
      cp.busy = null;
      if (res && res.ok) {
        cp.notice = { text: res.message || (target ? T("Bluetooth включён") : T("Bluetooth выключен")), type: 'success' };
        if (res.simulated) {
          if (cp.data) {cp.data.radio = res.radio || (target ? 'on' : 'off');cp.data.simulated = true;}
          cp.simulated = true;
          this.rerender('bluetooth', 'bt-radio');
        } else {
          await this.refreshBluetooth({ initialKey: 'bt-radio', keepNotice: true });
        }
      } else {
        const errText = res && res.error || T("Не удалось переключить радиомодуль Bluetooth");
        cp.notice = { text: errText, type: 'error' };
        XB.App.toast(T("Bluetooth: не удалось переключить радиомодуль"), 'error', errText);
        this.rerender('bluetooth', 'bt-radio');
      }
      return res;
    },

    /* ---------- Launch overlay ---------- */

    LAUNCH_STEPS: [
    { key: 'cleanup', icon: 'shield', label: T("Очистка фоновых процессов") },
    { key: 'launchers', icon: 'windows', label: T("Подготовка лаунчера") },
    { key: 'ds4', icon: 'gamepad', label: T("Встроенный DS4 для совместимости с XInput") },
    { key: 'launch', icon: 'play', label: T("Запуск игры") }],


    launchSpec(_root, p) {
      const XBApp = XB.App;
      const g = p.game || {};
      const hero = XBApp.heroUrl(g);
      const cover = XBApp.coverUrl(g);
      const steps = p.steps || {};
      const phase = p.failed ? 'failed' : p.phase || 'preparing';
      const phaseText = {
        preparing: T("Готовим консоль к запуску…"),
        launching: T("Запускаем игру…"),
        running: T("Игра запущена — приятной игры!"),
        restoring: T("Завершаем игровую сессию…"),
        failed: T("Не удалось запустить игру")
      }[phase] || T("Подготовка…");
      const stepsHtml = this.LAUNCH_STEPS.slice().reverse().map((def) => {
        let st = steps[def.key] || { status: 'pending', detail: '' };
        if (p.failed && def.key === 'launch' && st.status === 'pending') st = { status: 'failed', detail: p.failed };
        if (p.failed && def.key !== 'launch' && st.status === 'pending') st = { status: 'skipped', detail: T("Отменено") };
        let iconHtml = icon(def.icon);
        let cls = st.status || 'pending';
        if (st.status === 'active') iconHtml = '<span class="spinner"></span>';else
        if (st.status === 'done') iconHtml = icon('check');else
        if (st.status === 'skipped') iconHtml = icon('minimize');else
        if (st.status === 'warn') iconHtml = icon('alert');else
        if (st.status === 'failed') iconHtml = icon('x');
        if (cls === 'pending' && phase === 'preparing') cls = 'pending';
        const detail = st.detail ? `<div class="ls-detail">${esc(st.detail)}</div>` : '';
        return `<div class="launch-step ${cls}"><span class="ls-icon">${iconHtml}</span><div class="ls-text"><div class="ls-label">${esc(def.label)}</div>${detail}</div></div>`;
      }).join('');
      const warns = (p.warnings || []).map((w) => `<div class="launch-warning">${icon('alert')}<span>${esc(w)}</span></div>`).join('');
      const failBox = p.failed ? `<div class="launch-warnings"><div class="launch-warning" style="color:#ff9a9a">${icon('alert')}<span>${esc(p.failed)}</span></div></div>` : '';
      let actions = '';
      if (p.failed) {
        actions = T`<button type="button" class="btn btn-primary btn-lg" data-focus="launch-close" data-action="launchClose" data-autofocus>${icon('check')}<span>Понятно</span></button>`;
      } else if (phase === 'running') {
        actions = T`<button type="button" class="btn btn-danger" data-focus="launch-stop" data-action="launchStop" data-autofocus>${icon('x')}<span>Остановить игру</span></button>
          <span class="launch-running-tip">${icon('minimize')} Лаунчер свёрнут · вернуться: Ctrl+Alt+X, трей или X-GAME.exe</span>`;
      } else if (phase === 'restoring') {
        actions = T`<span class="launch-running-tip"><span class="spinner"></span> Возвращаем управление лаунчеру…</span>`;
      } else if (p.cancelling) {
        actions = T`<button type="button" class="btn btn-ghost btn-lg" aria-disabled="true" data-focus="launch-cancel">${icon('x')}<span>Отменяем запуск…</span></button>`;
      } else {
        actions = T`<button type="button" class="btn btn-ghost btn-lg" data-focus="launch-cancel" data-action="launchCancel" data-autofocus>${icon('x')}<span>Отменить запуск</span></button>`;
      }
      return T`<div class="launch-bg" style="background-image:url('${esc(hero)}')"></div>
      <div class="launch-scrim"></div>
      <div class="launch-content">
        <div class="launch-cover" style="--tc:${esc(g.accent || '#3a7d2c')}">${cover ? `<img src="${esc(cover)}" alt="">` : `<span class="gcard-noart">${esc(XBApp.initials(g.title || '?'))}</span>`}</div>
        <div class="launch-main">
          <div class="launch-kicker">${icon('play')}<span>Запуск из X-GAME</span></div>
          <div class="launch-title">${esc(g.title || T("Игра"))}</div>
          <div class="launch-phase">${phase === 'failed' ? phaseText : phaseText}</div>
          <div class="launch-steps">${stepsHtml}</div>
          ${warns ? `<div class="launch-warnings">${warns}</div>` : ''}
          ${failBox}
          <div class="launch-actions">${actions}</div>
        </div>
      </div>`;
    },

    /* ---------- Logs ---------- */

    logsSpec(_root, p) {
      let body;
      if (p.loading) body = T`<div class="cleanup-loading"><span class="spinner"></span><span>Читаем журнал…</span></div>`;else
      if (p.error) body = T`<div class="empty"><span class="ic">${icon('alert')}</span><div class="empty-title">Не удалось прочитать журнал</div><div class="empty-text">${esc(p.error)}</div></div>`;else
      if (!p.lines || !p.lines.length) body = T`<div class="empty"><span class="ic">${icon('options')}</span><div class="empty-title">Журнал пока пуст</div><div class="empty-text">Записи появляются после запуска игр и изменения настроек.</div></div>`;else
      body = `<pre class="logs-pre mono">${esc(p.lines.join('\n'))}</pre>`;
      return T`<div class="modal-backdrop"></div>
      <div class="modal modal-lg">
        <div class="modal-head"><div><h2>Журнал сессий</h2><p class="modal-sub">Последние записи: запуск игр, очистка, приостановка helper-процессов</p></div></div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot"><button type="button" class="btn btn-ghost" data-focus="logs-close" data-action="logsClose" data-autofocus>Закрыть</button></div>
      </div>`;
    },

    openLogs() {
      this.open('logs', { loading: true, lines: [], error: null }, 'logs-close');
      window.xbox.logs.read().then((res) => {
        const inst = this.instances.logs;
        if (!inst) return;
        inst.params.loading = false;
        if (res && res.ok) inst.params.lines = res.lines || [];else
        inst.params.error = res && res.error || T("Ошибка чтения");
        this.rerender('logs');
      }).catch((err) => {
        const inst = this.instances.logs;
        if (!inst) return;
        inst.params.loading = false;
        inst.params.error = err.message || String(err);
        this.rerender('logs');
      });
    }
  };

  // Small helper to avoid a hard circular reference at module load time.
  function App_mod() {return XB.App;}

  Overlays.specs = {
    guide: { render: Overlays.guideSpec, className: 'guide-layer' },
    cc: {
      render: Overlays.ccSpec,
      className: 'cc-layer',
      onBack() {return Overlays.ccClosePanel();}
    },
    profiles: { render: Overlays.profilesSpec, className: 'modal-layer' },
    'profile-edit': { render: Overlays.profileEditSpec, className: 'modal-layer' },
    details: { render: Overlays.detailsSpec, className: 'modal-layer' },
    appearance: { render: Overlays.appearanceSpec, className: 'modal-layer' },
    confirm: {
      render: Overlays.confirmSpec,
      className: 'modal-layer',
      onBack() {Overlays.resolveConfirm(false);return true;}
    },
    cleanup: { render: Overlays.cleanupSpec, className: 'modal-layer' },
    keyboard: {
      render: Overlays.keyboardSpec,
      className: 'modal-layer',
      afterRender(root, inst) {
        const d = root.querySelector('#vk-display');
        if (d) d.scrollLeft = d.scrollWidth;
        void inst;
      },
      onBack() {Overlays.vkCancel(Overlays.instances.keyboard);return true;}
    },
    'add-local': {
      render: Overlays.addLocalSpec,
      className: 'modal-layer',
      onBack() {XB.App && XB.App.cancelAddLocal();return true;}
    },
    launch: {
      render: Overlays.launchSpec,
      className: 'launch-layer',
      onBack() {
        const inst = Overlays.instances.launch;
        if (!inst) return true;
        if (inst.params.failed) {Overlays.close('launch');return true;}
        if (inst.params.phase === 'running') return true;
        if (inst.params.phase === 'restoring') return true;
        if (XB.Actions && XB.Actions.cancelLaunch) XB.Actions.cancelLaunch();
        return true;
      }
    },
    logs: { render: Overlays.logsSpec, className: 'modal-layer' },
    wifi: {
      render: Overlays.wifiSpec,
      className: 'modal-layer',
      onBack() {Overlays.close('wifi');return true;}
    },
    bluetooth: {
      render: Overlays.bluetoothSpec,
      className: 'modal-layer',
      onBack() {Overlays.close('bluetooth');return true;}
    }
  };

  XB.Overlays = Overlays;
})();