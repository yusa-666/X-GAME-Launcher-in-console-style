/* X-GAME — first-run setup: welcome, player profile, installed-game scan. */
(function () {
  const XB = window.XB = window.XB || {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const App = () => XB.App;
  const O = () => XB.Overlays;
  const Sound = () => XB.Sound || XB.sound;
  const api = () => window.xbox;

  const STEPS = ['language', 'welcome', 'profile', 'library'];
  function stepTitles() {return [T("Язык"), T("Приветствие"), T("Игрок"), T("Игры")];}
  const DEFAULT_DRAFT = { name: '', tag: 'XGAME', avatar: 'astro', accent: '#9bf00b', background: 'emerald' };

  function draftOf(params) {
    if (!params.draft) params.draft = Object.assign({}, DEFAULT_DRAFT);
    return params.draft;
  }

  function stepKey(step) {
    if (step === 0) return `setup-lang-${XB.I18n && XB.I18n.lang === 'ru' ? 'ru' : 'en'}`;
    if (step === 1) return 'setup-next';
    if (step === 2) return 'setup-name';
    return 'setup-scan';
  }

  function dots(step) {
    const titles = stepTitles();
    return STEPS.map((id, i) => `<span class="setup-dot${i === step ? ' active' : i < step ? ' done' : ''}" title="${esc(titles[i])}"></span>`).join('');
  }

  function renderLanguage(params) {
    const cur = params.language === 'ru' || params.language === 'en' ? params.language : '';
    const opt = (id, name, desc) => `<button type="button" class="lang-opt${cur === id ? ' active' : ''}" data-focus="setup-lang-${id}" data-action="setupLang" data-arg="${id}">
        <span class="lang-code">${id.toUpperCase()}</span>
        <span class="lang-text"><b>${esc(name)}</b><small>${esc(desc)}</small></span>
        ${cur === id ? `<span class="lang-check">${XB.icon('check')}</span>` : ''}
      </button>`;
    return `<section class="setup-card setup-language" data-nav-scope="setup">
        <div class="setup-kicker">${esc(T("Первый запуск"))}</div>
        <h1 class="setup-title">${esc(T("Выберите язык"))}</h1>
        <p class="setup-text">${esc(T("Выберите язык интерфейса лаунчера. Это обязательный шаг — язык можно изменить позже в разделе «Настройки → Интерфейс»."))}</p>
        <div class="setup-lang-grid">
          ${opt('en', 'English', T("Английский язык интерфейса"))}
          ${opt('ru', 'Русский', T("Русский язык интерфейса"))}
        </div>
        <div class="setup-actions">
          <button type="button" class="btn btn-primary" data-focus="setup-lang-next" data-action="setupNext" ${cur ? '' : 'aria-disabled="true"'}>${XB.icon('chevronRight')}<span>${esc(T("Продолжить"))}</span></button>
        </div>
        <p class="setup-note">${esc(T("Без выбора языка продолжить первоначальную настройку нельзя."))}</p>
      </section>`;
  }

  function renderWelcome() {
    return T`<section class="setup-card setup-welcome" data-nav-scope="setup">
        <div class="setup-kicker">Первый запуск</div>
        <h1 class="setup-title">Добро пожаловать в X-GAME</h1>
        <p class="setup-text">Полноэкранная консольная оболочка для Windows 11. За пару шагов создадим профиль игрока, выберем оформление и найдём игры, которые уже установлены на компьютере.</p>
        <div class="setup-features">
          <div class="setup-feature"><span class="setup-fi">${XB.icon('gamepad')}</span><div><b>Геймпад и клавиатура</b><span>DualShock 4 работает без DS4Windows</span></div></div>
          <div class="setup-feature"><span class="setup-fi">${XB.icon('library')}</span><div><b>Своя библиотека</b><span>Epic Games, Steam и локальные игры</span></div></div>
          <div class="setup-feature"><span class="setup-fi">${XB.icon('image')}</span><div><b>Скриншоты и видео</b><span>Отдельная папка для каждого игрока</span></div></div>
        </div>
        <div class="setup-actions">
          <button type="button" class="btn btn-primary btn-lg" data-focus="setup-next" data-action="setupNext" data-autofocus>${XB.icon('play')}<span>Начать настройку</span></button>
          <button type="button" class="btn btn-ghost" data-focus="setup-skip" data-action="setupSkip">Пропустить</button>
        </div>
        <p class="setup-note">Настройку можно пропустить — профиль и игры добавите позже из лаунчера.</p>
      </section>`;
  }

  function renderProfile(params) {
    const d = draftOf(params);
    const avatarButtons = (XB.avatars.ids || []).map((id) => {
      const active = d.avatar === id ? ' active' : '';
      return `<button type="button" class="avatar-opt${active}" data-focus="setup-avatar-${id}" data-action="setupAvatar" data-arg="${id}" title="${esc(XB.avatars.LABELS[id] || id)}">${XB.avatars.render(id, d.accent)}</button>`;
    }).join('');
    const accentButtons = (XB.avatars.ACCENTS || []).map((c, i) => {
      const active = d.accent.toLowerCase() === c.toLowerCase() ? ' active' : '';
      return `<button type="button" class="accent-opt${active}" style="background:${c}" data-focus="setup-accent-${i}" data-action="setupAccent" data-arg="${c}" title="${c}"></button>`;
    }).join('');
    const bgButtons = (App().BACKGROUNDS || []).map((b) => {
      const active = d.background === b.id ? ' active' : '';
      return `<button type="button" class="bg-opt${active}" style="background-image:url('../../assets/backgrounds/${b.id}.svg')" data-focus="setup-bg-${b.id}" data-action="setupBg" data-arg="${b.id}"><span>${esc(b.label)}</span></button>`;
    }).join('');
    return T`<section class="setup-card setup-profile" data-nav-scope="setup">
        <div class="setup-profile-head">
          <div class="pe-preview setup-preview">
            ${XB.avatars.render(d.avatar, d.accent)}
            <div class="pe-preview-name">${esc(d.name || T("Ваше имя"))}</div>
            <div class="pe-preview-gs"><span>${esc(d.tag || 'XGAME')}</span></div>
            <div class="pe-preview-actions">
              <button type="button" class="btn btn-soft" data-focus="setup-name" data-action="setupEditName" data-autofocus>${XB.icon('edit')}<span>Имя</span></button>
              <button type="button" class="btn btn-soft" data-focus="setup-tag" data-action="setupEditTag">${XB.icon('keyboard')}<span>Тег</span></button>
            </div>
          </div>
          <div class="setup-profile-text">
            <div class="setup-kicker">Ваш профиль</div>
            <h1 class="setup-title">Кто будет играть?</h1>
            <p class="setup-text">Имя, тег, аватар, акцентный цвет и фон сохраняются в профиле. Каждый игрок получает свою библиотеку, статистику и папку скриншотов.</p>
          </div>
        </div>
        <div class="setup-scroll">
          <div class="setup-section">
            <div class="pe-section-title">Геймерпик</div>
            <div class="avatar-grid setup-avatar-grid">${avatarButtons}</div>
          </div>
          <div class="setup-section">
            <div class="pe-section-title">Акцентный цвет</div>
            <div class="accent-row">${accentButtons}</div>
          </div>
          <div class="setup-section">
            <div class="pe-section-title">Фон главного экрана</div>
            <div class="avatar-grid setup-bg-grid">${bgButtons}</div>
          </div>
        </div>
        <div class="setup-actions">
          <button type="button" class="btn btn-ghost" data-focus="setup-back" data-action="setupBack">${XB.icon('chevronLeft')}<span>Назад</span></button>
          <button type="button" class="btn btn-primary" data-focus="setup-profile-next" data-action="setupNext">${XB.icon('chevronRight')}<span>Далее</span></button>
        </div>
      </section>`;
  }

  function gameRow(g) {
    const cover = g.coverDataUrl || (g.cover ? `../../${g.cover}` : '');
    const art = cover ? `<img src="${esc(cover)}" alt="">` : `<span class="setup-game-ph">${esc(App().initials(g.title))}</span>`;
    return `<div class="setup-game"><span class="setup-game-art">${art}</span><span class="setup-game-info"><b>${esc(g.title)}</b><small>${esc(App().sourceLabel(g))}</small></span></div>`;
  }

  function renderLibrary(params) {
    const scan = params.scan || { status: 'idle', games: [] };
    const list = Array.isArray(scan.games) ? scan.games : [];
    const counts = scan.counts || { total: 0, epic: 0, steam: 0 };
    let body;
    if (scan.status === 'scanning') {
      body = T`<div class="setup-scan-state"><span class="setup-spinner"></span><div><b>Ищем установленные игры…</b><span>Проверяем Epic Games, Steam и добавленные вручную игры</span></div></div>`;
    } else if (scan.status === 'error') {
      body = T`<div class="setup-scan-state error">${XB.icon('alert')}<div><b>Не удалось просканировать библиотеку</b><span>${esc(scan.error || T("Попробуйте ещё раз"))}</span></div></div>`;
    } else if (scan.status === 'done' && !list.length) {
      body = T`<div class="setup-scan-state empty">${XB.icon('library')}<div><b>Установленных игр не найдено</b><span>Это нормально: библиотека останется пустой, а игры можно добавить позже кнопкой «Добавить игру». Epic Games и Steam должны быть установлены на этом компьютере.</span></div></div>`;
    } else if (list.length) {
      body = T`<div class="setup-stats">
          <div class="setup-stat"><b>${counts.total || list.length}</b><span>всего</span></div>
          <div class="setup-stat"><b>${counts.epic || 0}</b><span>Epic Games</span></div>
          <div class="setup-stat"><b>${counts.steam || 0}</b><span>Steam</span></div>
        </div>
        <div class="setup-games">${list.slice(0, 8).map(gameRow).join('')}${list.length > 8 ? T`<div class="setup-more">и ещё ${list.length - 8}…</div>` : ''}</div>`;
    } else {
      body = T`<div class="setup-scan-state">${XB.icon('search')}<div><b>Готовы просканировать компьютер</b><span>Нажмите «Искать игры», чтобы найти установленные игры Epic Games и Steam.</span></div></div>`;
    }
    const scanning = scan.status === 'scanning';
    const found = scan.status === 'done' && list.length;
    return T`<section class="setup-card setup-library" data-nav-scope="setup">
        <div class="setup-kicker">Библиотека</div>
        <h1 class="setup-title">Игры на этом компьютере</h1>
        <p class="setup-text">Лаунчер покажет только реально установленные игры — без встроенного каталога и чужих обложек. Если игр нет, останется чистый рабочий стол с вкладками; добавить игру можно в любой момент.</p>
        <div class="setup-library-body">${body}</div>
        <div class="setup-actions">
          <button type="button" class="btn btn-ghost" data-focus="setup-back" data-action="setupBack">${XB.icon('chevronLeft')}<span>Назад</span></button>
          <button type="button" class="btn btn-soft" data-focus="setup-scan" data-action="setupScan" ${scanning ? 'aria-disabled="true"' : ''}>${XB.icon('refresh')}<span>${scan.status === 'done' ? T("Искать снова") : T("Искать игры")}</span></button>
          <button type="button" class="btn btn-primary" data-focus="setup-finish" data-action="setupFinish" ${scanning || params.saving ? 'aria-disabled="true"' : ''}>${XB.icon('check')}<span>${params.saving ? T("Сохраняем…") : found ? T("Добавить игры и войти") : T("Завершить")}</span></button>
        </div>
        <p class="setup-note">${found ? T`Найденные игры появятся в вашей библиотеке.` : T("Игры можно добавить позже: Библиотека → «Добавить игру» или «Обновить».")}</p>
      </section>`;
  }

  function renderSetup(_root, params) {
    const step = Math.max(0, Math.min(STEPS.length - 1, Number(params.step) || 0));
    const stepChanged = params._renderedStep !== step;
    params._renderedStep = step;
    const content = step === 0 ? renderLanguage(params) : step === 1 ? renderWelcome() : step === 2 ? renderProfile(params) : renderLibrary(params);
    return `<div class="setup-screen${stepChanged ? ' step-enter' : ''}" data-step="${STEPS[step]}">
        <div class="setup-bg" aria-hidden="true"><span class="setup-orbit setup-orbit-a"></span><span class="setup-orbit setup-orbit-b"></span></div>
        <header class="setup-top">
          <div class="setup-brand"><span class="who-logo"></span><span class="brand-word">X-GAME</span></div>
          <div class="setup-progress" aria-label="${stepTitles()[step]}">
            <span class="setup-progress-label">${stepTitles()[step]}</span>
            <div class="setup-dots">${dots(step)}</div>
            <span class="setup-progress-count">${String(step + 1).padStart(2, '0')} <i>/</i> ${String(STEPS.length).padStart(2, '0')}</span>
          </div>
        </header>
        <main class="setup-main">${content}</main>
        <footer class="setup-foot">
          <span class="setup-hint"><b class="who-key">✕</b><span>${T("Выбрать")}</span></span>
          <span class="setup-hint"><b class="who-key">○</b><span>${T("Назад")}</span></span>
          <span class="setup-foot-note">${T`Шаг ${step + 1} / ${STEPS.length}`}</span>
        </footer>
      </div>`;
  }

  const Setup = {
    isOpen() {return Boolean(XB.Overlays && XB.Overlays.has('setup'));},

    open() {
      const O0 = XB.Overlays;
      if (!O0 || this.isOpen()) return;
      const cfg = App().S.config || {};
      const initialProfileIds = (Array.isArray(cfg.profiles) ? cfg.profiles : []).map((p) => p.id);
      const params = {
        step: 0,
        language: '',
        draft: Object.assign({}, DEFAULT_DRAFT, { name: '' }),
        initialProfileIds,
        scan: { status: 'idle', games: [], counts: {} },
        saving: false
      };
      O0.open('setup', params, 'setup-lang-en');
      document.getElementById('app')?.classList.add('setup-active');
      try {Sound().play('open');} catch {/* ignore */}
    },

    go(step) {
      const inst = O().instance('setup');
      if (!inst) return;
      inst.params.step = Math.max(0, Math.min(STEPS.length - 1, step));
      const next = inst.params.step;
      if (next === 3 && inst.params.scan.status === 'idle') this.scan();else
      O().rerender('setup', stepKey(next));
    },

    setLanguage(id) {
      const inst = O().instance('setup');
      if (!inst) return;
      const next = id === 'ru' ? 'ru' : 'en';
      if (inst.params.language === next) return;
      inst.params.language = next;
      try {localStorage.setItem('xpc.lang', next);} catch {/* ignore */}
      if (XB.I18n) XB.I18n.setLang(next, { notify: false });
      try {Sound().play('select');} catch {/* ignore */}
      O().rerender('setup', `setup-lang-${next}`);
    },

    back() {
      const inst = O().instance('setup');
      if (!inst) return;
      if (inst.params.step <= 0) {Sound().play('error');return;}
      try {Sound().play('back');} catch {/* ignore */}
      inst.params.step -= 1;
      O().rerender('setup', stepKey(inst.params.step));
    },

    next() {
      const inst = O().instance('setup');
      if (!inst) return;
      if (inst.params.step === 0 && !inst.params.language) {
        try {Sound().play('error');} catch {/* ignore */}
        return;
      }
      if (inst.params.step >= STEPS.length - 1) {this.finish();return;}
      try {Sound().play('select');} catch {/* ignore */}
      this.go(inst.params.step + 1);
    },

    async scan() {
      const inst = O().instance('setup');
      if (!inst || inst.params.scan.status === 'scanning') return;
      inst.params.scan = { status: 'scanning', games: [], counts: {} };
      O().rerender('setup', 'setup-scan');
      try {
        const res = await api().library.refresh();
        const cur = O().instance('setup');
        if (!cur) return;
        if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось обновить библиотеку"));
        const lib = res.library || {};
        if (lib && XB.App) App().S.library = lib;
        cur.params.scan = {
          status: 'done',
          games: (lib.games || []).map((g) => ({ id: g.id, title: g.title, source: g.source, coverDataUrl: g.coverDataUrl, cover: g.cover })),
          counts: lib.counts || {}
        };
        O().rerender('setup', 'setup-scan');
        const total = lib.counts && lib.counts.total || 0;
        try {Sound().play(total ? 'select' : 'back');} catch {/* ignore */}
      } catch (err) {
        const cur = O().instance('setup');
        if (!cur) return;
        cur.params.scan = { status: 'error', games: [], counts: {}, error: err && err.message ? err.message : String(err) };
        O().rerender('setup', 'setup-scan');
      }
    },

    editName() {
      const inst = O().instance('setup');
      if (!inst) return;
      const d = draftOf(inst.params);
      try {Sound().play('open');} catch {/* ignore */}
      O().openKeyboard({
        title: T("Имя игрока"),
        subtitle: T("Отображается в верхней панели, меню Guide и на экране входа"),
        placeholder: T("Введите имя…"),
        value: d.name || '',
        maxLength: 24,
        onChange: (value) => {
          const cur = O().instance('setup');
          if (!cur) return;
          draftOf(cur.params).name = String(value || '').slice(0, 24);
          O().rerender('setup');
        },
        onDone: (value) => {
          const cur = O().instance('setup');
          if (!cur) return;
          draftOf(cur.params).name = String(value || '').trim().slice(0, 24) || T("Игрок");
          O().rerender('setup', 'setup-name');
        },
        onCancel: () => {if (O().has('setup')) O().rerender('setup', 'setup-name');}
      });
    },

    editTag() {
      const inst = O().instance('setup');
      if (!inst) return;
      const d = draftOf(inst.params);
      try {Sound().play('open');} catch {/* ignore */}
      O().openKeyboard({
        title: T("Тег игрока"),
        subtitle: T("Короткий тег латиницей или цифрами, до 10 символов"),
        placeholder: 'XGAME',
        value: d.tag || '',
        maxLength: 10,
        lang: 'en',
        onChange: (value) => {
          const cur = O().instance('setup');
          if (!cur) return;
          draftOf(cur.params).tag = String(value || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 10);
          O().rerender('setup');
        },
        onDone: (value) => {
          const cur = O().instance('setup');
          if (!cur) return;
          draftOf(cur.params).tag = String(value || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 10) || 'XGAME';
          O().rerender('setup', 'setup-tag');
        },
        onCancel: () => {if (O().has('setup')) O().rerender('setup', 'setup-tag');}
      });
    },

    setAvatar(id) {
      const inst = O().instance('setup');
      if (!inst) return;
      if (!(XB.avatars.ids || []).includes(String(id))) return;
      draftOf(inst.params).avatar = String(id);
      try {Sound().play('toggle');} catch {/* ignore */}
      O().rerender('setup', `setup-avatar-${id}`);
    },

    setAccent(color) {
      const inst = O().instance('setup');
      if (!inst) return;
      const c = String(color || '');
      if (!/^#[0-9a-fA-F]{6}$/.test(c)) return;
      draftOf(inst.params).accent = c;
      try {Sound().play('toggle');} catch {/* ignore */}
      const idx = (XB.avatars.ACCENTS || []).findIndex((x) => x.toLowerCase() === c.toLowerCase());
      O().rerender('setup', idx >= 0 ? `setup-accent-${idx}` : null);
    },

    setBackground(id) {
      const inst = O().instance('setup');
      if (!inst) return;
      const bg = String(id || '');
      if (!(App().BACKGROUNDS || []).some((b) => b.id === bg)) return;
      draftOf(inst.params).background = bg;
      try {Sound().play('toggle');} catch {/* ignore */}
      O().rerender('setup', `setup-bg-${bg}`);
    },

    async finish() {
      const inst = O().instance('setup');
      if (!inst || inst.params.saving) return;
      inst.params.saving = true;
      O().rerender('setup', 'setup-finish');
      try {
        const d = draftOf(inst.params);
        const res = await api().onboarding.complete({
          language: inst.params.language || XB.I18n.lang,
          profile: {
            name: String(d.name || '').trim() || T("Игрок"),
            tag: d.tag || 'XGAME',
            avatar: d.avatar,
            accent: d.accent,
            background: d.background
          },
          removeProfileIds: inst.params.initialProfileIds || []
        });
        if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось завершить настройку"));
        const A0 = App();
        if (res.config) A0.setConfig(res.config, { force: true });
        if (res.library) A0.setLibrary(res.library, { force: true });
        if (XB.Media && XB.Media.refresh) XB.Media.refresh();
        this.close();
        const name = String(d.name || '').trim() || T("Игрок");
        A0.toast(T`Профиль «${name}» готов`, 'success', T("Игры можно добавить в любой момент в разделе «Библиотека»"));
        try {Sound().play('boot');} catch {/* ignore */}
      } catch (err) {
        const cur = O().instance('setup');
        if (cur) {
          cur.params.saving = false;
          O().rerender('setup', 'setup-finish');
        }
        App().actionError(err, T("Не удалось завершить настройку"));
      }
    },

    async skip() {
      const inst = O().instance('setup');
      if (!inst || inst.params.saving) return;
      if (!inst.params.language) return;
      inst.params.saving = true;
      try {
        const res = await api().onboarding.complete({ language: inst.params.language });
        if (res && res.ok) {
          if (res.config) App().setConfig(res.config, { force: true });
          if (res.library) App().setLibrary(res.library, { force: true });
        }
        this.close();
        App().toast(T("Настройка пропущена"), 'info', T("Профиль можно изменить, а игры — добавить в разделе «Библиотека»"));
      } catch (err) {
        App().actionError(err, T("Не удалось пропустить настройку"));
      } finally {
        const cur = O().instance('setup');
        if (cur) cur.params.saving = false;
      }
    },

    close() {
      if (XB.Overlays.has('setup')) XB.Overlays.close('setup');
      document.getElementById('app')?.classList.remove('setup-active');
      if (XB.Music) XB.Music.sync();
    }
  };

  function register() {
    const O0 = XB.Overlays;
    if (!O0 || !O0.specs) return;
    O0.specs.setup = {
      className: 'layer-fullscreen setup-layer',
      initial: 'setup-lang-en',
      render(root, params) {return renderSetup(root, params);},
      onBack() {
        if (!Setup.isOpen()) return false;
        const inst = O0.instance('setup');
        if (inst && inst.params.step > 0) {Setup.back();return true;}
        return true;
      }
    };
  }

  register();
  XB.Setup = Setup;
  XB.Actions = XB.Actions || {};
  Object.assign(XB.Actions, {
    setupNext() {Setup.next();},
    setupBack() {Setup.back();},
    setupLang(id) {Setup.setLanguage(id);},
    setupSkip() {return Setup.skip();},
    setupScan() {return Setup.scan();},
    setupFinish() {return Setup.finish();},
    setupEditName() {Setup.editName();},
    setupEditTag() {Setup.editTag();},
    setupAvatar(id) {Setup.setAvatar(id);},
    setupAccent(color) {Setup.setAccent(color);},
    setupBg(id) {Setup.setBackground(id);}
  });
})();