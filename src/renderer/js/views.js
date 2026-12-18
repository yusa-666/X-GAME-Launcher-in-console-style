/* X-GAME — views (part 1): shared helpers, top bar, hints, Home, Library, Search. */
(function () {
  const XB = window.XB = window.XB || {};
  const { icon, glyph, avatars } = XB;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const A = () => XB.App;


  function normText(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е');
  }

  function profileFavCount(games, p) {
    const ids = new Set(games.map((g) => g.id));
    return (p.favorites || []).filter((id) => ids.has(id)).length;
  }

  const Helpers = {
    esc, normText, profileFavCount,
    chip(text, cls = '', ic = '') {
      return `<span class="chip ${cls}">${ic ? icon(ic) : ''}${esc(text)}</span>`;
    },
    artHtml(g, host, cls = '') {
      // Returns an <img> (or initials span) for the given art host (tile / gcard / det-cover).
      const App = A();
      const cover = App.coverUrl(g);
      const ini = App.initials(g.title);
      if (cover) {
        return `<img${cls ? ` class="${cls}"` : ''} src="${esc(cover)}" alt="" loading="lazy" data-fallback="art" data-initials="${esc(ini)}">`;
      }
      return `<span class="gcard-noart" style="--tc:${esc(g.accent || '#3a7d2c')}">${esc(ini)}</span>`;
    }
  };

  const Views = {
    Helpers,

    // ---------- Top bar ----------

    statusClusterHTML() {
      const S = A().S;
      const sys = S.system || {};
      const net = sys.network || { type: 'offline', connected: false, label: T("Нет сети") };
      const bt = sys.bluetooth || { available: false, name: '' };
      const ds4 = S.ds4 || {};
      const netIcon = net.type === 'wifi' ? 'wifi' : net.type === 'ethernet' ? 'ethernet' : 'offline';
      const netLabel = net.type === 'wifi' ? net.ssid || 'Wi-Fi' : net.type === 'ethernet' ? 'Ethernet' : T("Нет сети");
      let pad;
      if (ds4.connected) {
        const b = typeof ds4.battery === 'number' && ds4.battery >= 0 ? Math.max(0, Math.min(100, Math.round(ds4.battery))) : null;
        const cls = b == null ? '' : b <= 15 ? 'low' : b <= 35 ? 'mid' : '';
        const tr = ds4.transport === 'bt' ? ' BT' : ds4.transport === 'usb' ? ' USB' : '';
        pad = T`<button type="button" class="status-pill focusable-pill" data-focus="top-pad" data-action="topPad" title="Геймпад DualShock 4 — открыть центр управления">${icon('gamepad')}<span>DS4${tr}</span>${b == null ? '' : `<span class="pad-batt ${cls}"><i><b style="width:${b}%"></b></i>${b}%</span>`}</button>`;
      } else {
        pad = T`<button type="button" class="status-pill focusable-pill" data-focus="top-pad" data-action="topPad" title="DualShock 4 не подключён — открыть центр управления">${icon('gamepad')}<span class="off">Нет DS4</span></button>`;
      }
      return T`<button type="button" class="status-pill focusable-pill" data-focus="top-net" data-action="topNet" title="Wi-Fi — открыть собственное меню сетей лаунчера">${icon(netIcon)}<span class="${net.connected ? 'live' : 'off'}">${esc(netLabel)}</span></button>
        <button type="button" class="status-pill focusable-pill" data-focus="top-bt" data-action="topBt" title="Bluetooth — открыть собственное меню устройств лаунчера">${icon('bluetooth')}<span class="${bt.available ? 'live' : 'off'}">${bt.available ? 'Bluetooth' : T("BT выкл")}</span></button>
        ${pad}
        <div class="clock"><div id="clock"></div><div id="date"></div></div>`;
    },

    topbarHTML() {
      const App = A();
      const S = App.S;
      const p = App.activeProfile();
      const tabs = App.TABS.map((t) => `<button type="button" class="tab-btn${S.tab === t.id ? ' active' : ''}" data-focus="tab-${t.id}" data-action="goTab" data-arg="${t.id}">${icon(t.icon)}<span>${esc(t.label)}</span></button>`).join('');
      return T`<button type="button" class="profile-chip" data-focus="top-profile" data-action="openProfiles" title="Профили игроков">
          ${avatars.render(p.avatar, p.accent)}
          <span class="profile-meta"><span class="profile-name">${esc(p.name)}</span></span>
        </button>
        <nav class="tabs" aria-label="Разделы">${tabs}</nav>
        <div class="status-cluster" id="topbar-status">${this.statusClusterHTML()}</div>`;
    },

    // ---------- Hints ----------

    hintsHTML() {
      const App = A();
      const top = XB.Focus.top();
      if (!top || !App.S.config) return '';
      if (App.S.config.settings.interface.hints === false) return '';
      const H = (g, label) => `<span class="hint">${g}<span>${esc(label)}</span></span>`;
      const G = (n) => glyph(n);
      const id = top.id;
      const parts = [];
      if (id === 'base') {
        const tab = App.S.tab;
        if (tab === 'search') {
          parts.push(H(G('cross'), T("Ввод")));
          parts.push(H(G('circle'), App.S.searchQuery ? T("Стереть") : T("Назад")));
          parts.push(H(G('ps'), T("Меню")));
          parts.push(H(G('share'), T("Центр управления")));
          return parts.join('');
        }
        parts.push(H(G('cross'), tab === 'media' ? T("Открыть") : T("Выбрать")));
        if (tab !== 'home') parts.push(H(G('circle'), T("На главную")));
        if (tab !== 'media') parts.push(H(G('square'), T("Детали")));
        if (tab === 'home') parts.push(H(G('triangle'), T("Поиск")));
        parts.push(H(G('l1') + G('r1'), T("Вкладки")));
        parts.push(H(G('ps'), T("Меню")));
        return parts.join('');
      }
      if (id === 'keyboard') {
        return H(G('cross'), T("Символ")) + H(G('circle'), T("Отмена")) + H('<span class="pill-glyph">Tab</span>', T("Язык")) + H('<span class="pill-glyph">Enter</span>', T("Готово"));
      }
      if (id === 'guide') return H(G('cross'), T("Выбрать")) + H(G('circle'), T("Закрыть"));
      if (id === 'cc') return H(G('cross'), T("Выбрать")) + H(G('circle'), T("Закрыть"));
      if (id === 'wifi') return H(G('cross'), T("Выбрать")) + H(G('circle'), T("Закрыть"));
      if (id === 'bluetooth') return H(G('cross'), T("Подключить")) + H(G('circle'), T("Закрыть"));
      if (id === 'launch') {
        const inst = XB.Overlays.instance('launch');
        const p = inst ? inst.params : {};
        if (p.failed) return H(G('cross'), T("Закрыть"));
        if (p.phase === 'running') return H(G('circle'), T("Скрыть подсказку"));
        return H(G('circle'), T("Отменить запуск"));
      }
      if (id === 'confirm') return H(G('cross'), T("Подтвердить")) + H(G('circle'), T("Отмена"));
      if (id === 'cleanup') return H(G('cross'), T("Выбрать")) + H(G('circle'), T("Закрыть"));
      return H(G('cross'), T("Выбрать")) + H(G('circle'), T("Назад"));
    },

    // ---------- Initial focus keys ----------

    initialKey(tab) {
      const App = A();
      const t = tab || App && App.S.tab || 'home';
      switch (t) {
        case 'home':return 'hero-primary';
        case 'library':return 'lib-filter-all';
        case 'search':return 'search-field';
        case 'media':return 'media-filter-all';
        case 'settings':return `set-cat-${App && App.S.settingsTab || 'game'}`;
        default:return null;
      }
    },

    renderTab(tab) {
      switch (tab) {
        case 'home':return this.homeHTML();
        case 'library':return this.libraryHTML();
        case 'search':return this.searchHTML();
        case 'media':return this.mediaHTML ? this.mediaHTML() : this.homeHTML();
        case 'settings':return this.settingsHTML();
        default:return this.homeHTML();
      }
    },

    // ---------- Home ----------

    homePins() {
      const App = A();
      const p = App.activeProfile();
      const games = App.S.library && App.S.library.games || [];
      const seen = new Set();
      let pins = (p.pinned || []).filter((id) => seen.has(id) ? false : (seen.add(id), true)).
      map((id) => games.find((g) => g.id === id)).filter(Boolean);
      if (!pins.length) pins = games.slice(0, 8);
      // The big first tile is the last launched game, the rest keep the pinned order.
      const last = App.lastLaunched(games);
      if (last) pins = [last, ...pins.filter((g) => g.id !== last.id)];
      return pins;
    },

    heroHTML(g) {
      const App = A();
      const p = App.activeProfile();
      if (!g) {
        return T`<div class="hero-kicker"><span class="brand-word">X-GAME</span></div>
          <div class="hero-brand fallback"><span class="hero-title logo-fallback">Библиотека пуста</span></div>
          <div class="hero-tagline">Добавьте игру вручную или обновите библиотеку</div>
          <div class="hero-desc">Лаунчер автоматически находит установленные игры Epic Games и Steam, а локальные игры можно добавить вручную — достаточно указать .exe, .bat или .lnk.</div>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary btn-lg" data-focus="hero-primary" data-action="addLocal">${icon('plus')}<span>Добавить игру</span></button>
            <button type="button" class="btn btn-ghost" data-focus="hero-details" data-action="refreshLibrary">${icon('refresh')}<span>Обновить библиотеку</span></button>
          </div>`;
      }
      const session = App.S.session || {};
      const running = session.phase === 'running' && session.gameId === g.id;
      const launching = (session.phase === 'preparing' || session.phase === 'launching') && session.gameId === g.id;
      const kickerBits = [];
      if (running) kickerBits.push(T("Сейчас запущена"));else
      if (launching) kickerBits.push(T("Запускается…"));else
      kickerBits.push(T("Установлена"));
      kickerBits.push(App.sourceLabel(g));
      const genres = Array.isArray(g.genres) ? g.genres : [];
      const chips = [];
      if (running) chips.push(Helpers.chip(T("Запущена"), 'accent', 'play'));
      if (g.rating) chips.push(Helpers.chip(g.rating));
      if (g.year) chips.push(Helpers.chip(String(g.year)));
      for (const gr of genres.slice(0, 2)) chips.push(Helpers.chip(gr));
      if ((g.players || '').trim()) chips.push(Helpers.chip(T`Игроки: ${g.players}`));
      if (Array.isArray(p.favorites) && p.favorites.includes(g.id)) chips.push(Helpers.chip(T("В избранном"), '', 'heartFill'));
      const badge = `<div class="hero-brand fallback"><span class="hero-title logo-fallback">${esc(g.title)}</span></div>`;
      const primaryLabel = running || launching ? T("Вернуться в игру") : T("Играть");
      return T`<div class="hero-kicker">${kickerBits.map((b, i) => i ? `<span class="sep">•</span><span>${esc(b)}</span>` : `<span>${esc(b)}</span>`).join('')}</div>
        ${badge}
        ${g.tagline ? `<div class="hero-tagline">${esc(g.tagline)}</div>` : ''}
        <div class="hero-meta">${chips.join('')}</div>
        <div class="hero-desc">${esc(g.description || '')}</div>
        <div class="hero-actions">
          <button type="button" class="btn btn-primary btn-lg" data-focus="hero-primary" data-action="heroPrimary" data-arg="${esc(g.id)}">${icon('play')}<span>${esc(primaryLabel)}</span></button>
          <button type="button" class="btn btn-ghost" data-focus="hero-details" data-action="heroDetails" data-arg="${esc(g.id)}">${icon('info')}<span>Подробнее</span></button>
          <button type="button" class="btn btn-ghost" data-focus="hero-appearance" data-action="heroAppearance" data-arg="${esc(g.id)}" title="Обложка плитки и обложка главного экрана">${icon('image')}<span>Обложка</span></button>
        </div>`;
    },

    tileHTML(g, profile) {
      const App = A();
      const cover = App.coverUrl(g);
      const ini = App.initials(g.title);
      const fav = (profile.favorites || []).includes(g.id);
      const badge = `<span class="tile-badge installed"><i class="dot-live"></i>${esc(App.sourceLabel(g))}</span>`;
      const art = cover ?
      `<img class="tile-cover" src="${esc(cover)}" alt="" loading="lazy" data-fallback="art" data-initials="${esc(ini)}">` :
      `<span class="tile-noart" style="--tc:${esc(g.accent || '#3a7d2c')}">${esc(ini)}</span>`;
      return `<button type="button" class="tile" data-focus="tile-${esc(g.id)}" data-action="tilePrimary" data-arg="${esc(g.id)}" data-game-id="${esc(g.id)}" title="${esc(g.title)}">
        ${art}
        <span class="tile-shade"></span>
        ${badge}
        ${fav ? `<span class="tile-fav">${icon('heartFill')}</span>` : ''}
        <span class="tile-name">${esc(g.title)}</span>
      </button>`;
    },

    homeHTML() {
      const App = A();
      const p = App.activeProfile();
      const pins = this.homePins();
      const g = App.game(App.S.heroId) || pins[0] || null;
      const tiles = pins.length ?
      pins.map((x) => this.tileHTML(x, p)).join('') : T
      `<div class="empty" style="flex:1 1 auto"><span class="ic">${icon('library')}</span><div class="empty-title">Пока нет игр на главной</div><div class="empty-text">Добавьте игру вручную или обновите библиотеку — закреплённые игры появятся здесь.</div></div>`;
      return T`<div class="home">
        <section class="hero" id="hero">${this.heroHTML(g)}</section>
        <section class="tiles-section">
          <div class="row-head"><div class="row-title">Мои игры</div><div class="row-sub">Закреплено в профиле «${esc(p.name)}»: ${pins.length} · всего в библиотеке: ${(App.S.library.games || []).length}</div></div>
          <div class="tiles-row" id="tiles-row">${tiles}</div>
        </section>
        <div class="promo-row">
          <button type="button" class="promo-card promo-add" data-focus="promo-add" data-action="addLocal">
            <span class="promo-icon">${icon('plus')}</span>
            <span class="promo-text"><span class="promo-title">Добавить игру</span><span class="promo-sub">Свой .exe, .bat или .lnk — с обложкой и аргументами</span></span>
            <span class="promo-arrow">${icon('chevronRight')}</span>
          </button>
          <button type="button" class="promo-card promo-refresh" data-focus="promo-refresh" data-action="refreshLibrary">
            <span class="promo-icon">${icon('refresh')}</span>
            <span class="promo-text"><span class="promo-title">Обновить библиотеку</span><span class="promo-sub">Найти установленные игры Epic Games и Steam</span></span>
            <span class="promo-arrow">${icon('chevronRight')}</span>
          </button>
        </div>
      </div>`;
    },

    // ---------- Library ----------

    gcardHTML(g) {
      const App = A();
      const p = App.activeProfile();
      const cover = App.coverUrl(g);
      const ini = App.initials(g.title);
      const fav = (p.favorites || []).includes(g.id);
      const badge = `<span class="tile-badge installed"><i class="dot-live"></i>${esc(App.sourceLabel(g))}</span>`;
      const art = cover ?
      `<img src="${esc(cover)}" alt="" loading="lazy" data-fallback="art" data-initials="${esc(ini)}">` :
      `<span class="gcard-noart" style="--tc:${esc(g.accent || '#3a7d2c')}">${esc(ini)}</span>`;
      const meta = [App.sourceLabel(g)];
      if (Number(g.playtimeMs) >= 60000) meta.push(App.formatDuration(Math.floor(g.playtimeMs / 60000) * 60000));else
      if (g.genres && g.genres[0]) meta.push(g.genres[0]);
      if (g.rating) meta.push(g.rating);
      return `<button type="button" class="gcard" data-focus="gcard-${esc(g.id)}" data-action="cardPrimary" data-arg="${esc(g.id)}" data-game-id="${esc(g.id)}" title="${esc(g.title)}">
        <span class="gcard-art" style="--tc:${esc(g.accent || '#3a7d2c')}">${art}${badge}${fav ? `<span class="tile-fav">${icon('heartFill')}</span>` : ''}</span>
        <span class="gcard-title">${esc(g.title)}</span>
        <span class="gcard-meta">${meta.map((m, i) => `${i ? '<span>·</span>' : ''}<span>${esc(m)}</span>`).join('')}</span>
      </button>`;
    },

    libraryList() {
      const App = A();
      const p = App.activeProfile();
      const f = App.S.libraryFilter || 'all';
      const all = (App.S.library.games || []).slice();
      let list = all;
      if (f === 'favorites') list = all.filter((g) => (p.favorites || []).includes(g.id));else
      if (f === 'epic') list = all.filter((g) => g.installedSource === 'epic' || g.source === 'epic');else
      if (f === 'steam') list = all.filter((g) => g.installedSource === 'steam' || g.source === 'steam');else
      if (f === 'local') list = all.filter((g) => g.isLocal);else
      if (f === 'hidden') list = (App.S.library.hidden || []).slice();
      return list.sort((a, b) => (Number(b.lastPlayedAt) || 0) - (Number(a.lastPlayedAt) || 0) || String(a.title).localeCompare(String(b.title), 'ru'));
    },

    libraryCounts() {
      const App = A();
      const p = App.activeProfile();
      const games = App.S.library.games || [];
      const installed = games.filter((g) => g.installed);
      return {
        all: games.length,
        installed: installed.length,
        favorites: Helpers.profileFavCount(games, p),
        epic: installed.filter((g) => g.installedSource === 'epic' || g.source === 'epic').length,
        steam: installed.filter((g) => g.installedSource === 'steam' || g.source === 'steam').length,
        local: games.filter((g) => g.isLocal).length,
        hidden: (App.S.library.hidden || []).length
      };
    },

    emptyBlock(iconName, title, text) {
      return `<div class="empty"><span class="ic">${icon(iconName)}</span><div class="empty-title">${esc(title)}</div><div class="empty-text">${esc(text)}</div></div>`;
    },

    libraryEmptyHTML(f) {
      const texts = {
        all: [T("Библиотека пуста"), T("Установите игру через Epic Games Launcher или Steam и нажмите «Обновить» — лаунчер найдёт её автоматически. Или добавьте локальную игру кнопкой «Добавить игру».")],
        favorites: [T("В избранном пока пусто"), T("Откройте детали игры (□ или Options) и нажмите «В избранное» — она появится в этом фильтре.")],
        epic: [T("Нет игр Epic Games"), T("Установленные игры Epic Games не найдены. Установите игру через Epic Games Launcher и нажмите «Обновить».")],
        steam: [T("Нет игр Steam"), T("Установленные игры Steam не найдены. Проверьте папки библиотеки Steam и нажмите «Обновить».")],
        local: [T("Локальных игр пока нет"), T("Нажмите «Добавить игру» и выберите .exe, .bat или .lnk — лаунчер запустит её и вернёт управление после выхода.")],
        hidden: [T("Скрытых игр нет"), T("Игры Steam и Epic Games, скрытые в «Подробнее» → «Скрыть из моей библиотеки», появятся здесь. У каждого игрока свой список.")]
      };
      const t = texts[f] || texts.all;
      return this.emptyBlock(f === 'favorites' ? 'heart' : 'library', t[0], t[1]);
    },

    libraryHTML() {
      const App = A();
      const counts = this.libraryCounts();
      const f = App.S.libraryFilter || 'all';
      const chips = App.LIB_FILTERS.map(([id, label]) => `<button type="button" class="filter-chip${f === id ? ' active' : ''}" data-focus="lib-filter-${id}" data-action="libFilter" data-arg="${id}"><span>${esc(label)}</span><span class="count">${counts[id] || 0}</span></button>`).join('');
      const list = this.libraryList();
      const grid = list.length ? `<div class="game-grid">${list.map((g) => this.gcardHTML(g)).join('')}</div>` : this.libraryEmptyHTML(f);
      return T`<div class="page-head">
          <div><h1 class="page-title">Библиотека</h1><div class="page-sub">${counts.all} игр в библиотеке · Epic Games ${counts.epic} · Steam ${counts.steam} · добавлено вручную ${counts.local}</div></div>
          <div class="page-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-focus="lib-refresh" data-action="refreshLibrary">${icon('refresh')}<span>Обновить</span></button>
            <button type="button" class="btn btn-primary btn-sm" data-focus="lib-add" data-action="addLocal">${icon('plus')}<span>Добавить игру</span></button>
          </div>
        </div>
        <div class="filter-row">${chips}</div>
        ${grid}`;
    },

    // ---------- Search ----------

    searchFieldInner() {
      const App = A();
      const q = App.S.searchQuery || '';
      const games = App.S.library && App.S.library.games || [];
      const ph = games.length ? T`Например: ${games[0].title}…` : T("Например: название игры…");
      const shown = q ?
      `<span>${esc(q)}</span><span class="search-caret"></span>` :
      `<span class="placeholder">${esc(ph)}</span><span class="search-caret" style="opacity:.45"></span>`;
      return T`${icon('search')}<span class="query">${shown}</span><span class="search-hint">${icon('keyboard')}<span>Клавиатура ПК · Backspace — стереть</span></span>`;
    },

    searchList(q) {
      const App = A();
      const games = (App.S.library.games || []).slice();
      const nq = normText(q).trim();
      const tokens = nq.split(/\s+/).filter(Boolean);
      if (!tokens.length) return [];
      const scored = [];
      for (const g of games) {
        const exe = g.install && g.install.executable || '';
        const proc = g.install && g.install.processName || '';
        const hay = normText([
        g.title, g.tagline, g.description, (g.genres || []).join(' '), App.sourceLabel(g),
        exe, proc, g.isLocal ? T("локальная игра добавлена вручную") : T("установленная игра")].
        join(' '));
        if (!tokens.every((t) => hay.includes(t))) continue;
        const t = normText(g.title);
        let score = 0;
        if (t === nq) score += 100;else
        if (t.startsWith(tokens[0])) score += 45;else
        if (t.includes(tokens[0])) score += 22;
        if (tokens.every((x) => t.includes(x))) score += 15;
        scored.push({ g, score });
      }
      scored.sort((a, b) => b.score - a.score || String(a.g.title).localeCompare(String(b.g.title), 'ru'));
      return scored.map((x) => x.g);
    },

    searchResultsHTML() {
      const App = A();
      const q = (App.S.searchQuery || '').trim();
      if (!q) {
        return this.emptyBlock('search', T("Начните вводить запрос"), T("Поиск идёт по названию, описанию, источнику и пути к файлу игры. Печатайте на клавиатуре ПК или выберите подсказку выше — результаты обновляются сразу."));
      }
      const list = this.searchList(q);
      const web = T`<div class="suggest-row" style="margin-top:.6rem"><button type="button" class="suggest-chip" data-focus="search-web" data-action="searchWeb">${icon('externalLink')}<span>Искать «${esc(q)}» в магазине приложений</span></button></div>`;
      if (!list.length) {
        return T`<div class="result-info">По запросу «${esc(q)}» ничего не найдено</div>${this.emptyBlock('search', T("Ничего не найдено"), T("Проверьте раскладку клавиатуры и попробуйте другой запрос: например, название игры или источник — «Steam», «Epic Games», «Локальная игра»."))}${web}`;
      }
      return T`<div class="result-info">Найдено игр: ${list.length} · запрос «${esc(q)}»</div>
        <div class="game-grid">${list.map((g) => this.gcardHTML(g)).join('')}</div>${web}`;
    },

    searchHTML() {
      const App = A();
      const words = App.searchSuggestions();
      const sugs = words.length ?
      words.map((w, i) => `<button type="button" class="suggest-chip" data-focus="search-sug-${i}" data-action="searchSuggest" data-arg="${esc(w)}">${icon('search')}<span>${esc(w)}</span></button>`).join('') : T("<span class=\"page-sub\">В библиотеке пока нет игр — добавьте игру, и её название появится в подсказках.</span>");

      return T`<div class="page-head">
          <div><h1 class="page-title">Поиск</h1><div class="page-sub">Поиск по установленным и добавленным вручную играм · подсказки и клавиатура ПК</div></div>
        </div>
        <button type="button" class="search-field" data-focus="search-field" data-action="searchFocus" aria-label="Поисковый запрос">${this.searchFieldInner()}</button>
        <div class="section-label">Подсказки из библиотеки</div>
        <div class="suggest-row">${sugs}</div>
        <div id="search-results">${this.searchResultsHTML()}</div>`;
    },

    updateSearchLive(view) {
      if (!view) return;
      const field = view.querySelector('[data-focus="search-field"]');
      if (field) field.innerHTML = this.searchFieldInner();
      const box = view.querySelector('#search-results');
      if (box) box.innerHTML = this.searchResultsHTML();
    }
  };

  XB.Views = Object.assign(XB.Views || {}, Views);
})();