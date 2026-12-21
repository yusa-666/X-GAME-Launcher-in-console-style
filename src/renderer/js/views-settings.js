/* X-GAME — views (part 3): Settings page and its five categories. */
(function () {
  const XB = window.XB = window.XB || {};
  const { icon, glyph, avatars } = XB;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const A = () => XB.App;

  function row(title, desc, control, cls = '') {
    return `<div class="nv-set-row${cls ? ' ' + cls : ''}"><div class="nv-set-row-main"><div class="nv-r-label">${esc(title)}</div>${desc ? `<div class="nv-r-desc">${desc}</div>` : ''}</div><div class="nv-r-right">${control}</div></div>`;
  }

  function toggleBtn(key, action, arg, on, label) {
    return `<button type="button" class="toggle${on ? ' on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(label)}" data-focus="${key}" data-action="${action}"${arg ? ` data-arg="${esc(arg)}"` : ''}></button>`;
  }

  function toggleRow(title, desc, key, arg, on) {
    return row(title, desc, toggleBtn(key, 'toggleSetting', arg, on, title));
  }

  function keyRow(g, label, desc) {
    return `<div class="keys-row"><span class="hint-glyph">${g}</span><span class="keys-label">${esc(label)}</span><span class="keys-desc">${desc}</span></div>`;
  }

  const Settings = {
    settingsHTML() {
      const App = A();
      const cat = App.S.settingsTab || 'game';
      const cats = App.SETTINGS_CATS || [];
      const nav = cats.map((c) => `<button type="button" class="nv-set-item${cat === c.id ? ' nv-active' : ''}" role="tab" aria-selected="${cat === c.id}" data-focus="set-cat-${c.id}" data-action="settingsCat" data-arg="${c.id}"><span class="nv-set-ic">${icon(c.icon)}</span><span class="nv-set-label">${esc(c.title)}</span></button>`).join('');
      const builders = {
        game: () => this.gameSettingsHTML(),
        ds4: () => this.ds4SettingsHTML(),
        interface: () => this.interfaceSettingsHTML(),
        system: () => this.systemSettingsHTML(),
        about: () => this.aboutSettingsHTML()
      };
      const panel = (builders[cat] || builders.game)();
      return `<div class="nv-settings nv-settings-page">
        <div class="nv-set-bg" aria-hidden="true"><i class="nv-set-glow"></i><i class="nv-set-beam"></i><i class="nv-set-glow2"></i><i class="nv-set-noise"></i></div>
        <h1 class="nv-set-title">${esc(T("Настройки"))}</h1>
        <div class="nv-set-layout">
          <div class="nv-set-subs set-nav" role="tablist" aria-label="${esc(T("Настройки"))}">${nav}</div>
          <div class="nv-set-rows set-panel" id="set-panel">${panel}</div>
        </div>
      </div>`;
    },

    // ---------- Game mode ----------

    gameSettingsHTML() {
      const App = A();
      const gm = App.S.config.settings.gameMode;
      const agg = gm.aggressiveness || 'safe';
      const aggChip = (id, label) => `<button type="button" class="filter-chip${agg === id ? ' active' : ''}" data-focus="set-gm-agg-${id}" data-action="setAggressiveness" data-arg="${id}">${esc(label)}</button>`;
      const kills = (gm.extraKillList || []).map((name, i) => T`<button type="button" class="chip-remove" data-focus="set-kill-${i}" data-action="removeKill" data-arg="${esc(name)}" title="Убрать «${esc(name)}» из списка">${esc(name)}${icon('x')}</button>`).join('');
      const aggNote = agg === 'aggressive' ? T
      `<p class="set-note warn">Максимальный режим закрывает почти все пользовательские приложения, кроме системных служб, сети и звука, VPN-клиентов, Проводника, DS4Windows и самого лаунчера. Несохранённые данные в открытых программах могут быть потеряны — используйте осознанно.</p>` :
      agg === 'off' ? T
      `<p class="set-note">Очистка полностью отключена: лаунчер не закрывает фоновые процессы ни при старте, ни перед запуском игр. Кнопка ручной очистки в центре управления при этом работает.</p>` : T
      `<p class="set-note">Безопасный режим закрывает только известные лишние приложения (браузеры, мессенджеры, магазины приложений и т. п.) и процессы из вашего списка. Системные службы, Wi-Fi и Bluetooth, звук, VPN, Проводник, DS4Windows и лаунчер защищены.</p>`;
      return T`<div class="set-card">
          <div class="set-card-title">${icon('shield')}<span>Очистка фоновых процессов</span></div>
          <div class="set-card-sub">Освобождает память и ресурсы перед игрой. Список защищённых процессов и папок встроен в лаунчер.</div>
          ${toggleRow(T("Очистка при старте лаунчера"), T("Закрывать лишние фоновые приложения через пару секунд после запуска оболочки"), 'set-gm-cleanupOnStart', 'gameMode.cleanupOnStart', gm.cleanupOnStart !== false)}
          ${toggleRow(T("Очистка перед запуском игры"), T("Повторно закрывать появившиеся лишние процессы прямо перед стартом игры"), 'set-gm-cleanupBeforeLaunch', 'gameMode.cleanupBeforeLaunch', gm.cleanupBeforeLaunch !== false)}
          ${row(T("Режим очистки"), T("Насколько агрессивно закрывать фоновые программы"), `${aggChip('safe', T("Безопасный"))}${aggChip('aggressive', T("Максимальный"))}${aggChip('off', T("Выключена"))}`)}
          ${aggNote}
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('windows')}<span>Лаунчеры и фон во время игры</span></div>
          <div class="set-card-sub">Epic Games Launcher и Steam запускаются по минимуму, а после выхода из игры лаунчер возвращает систему в исходное состояние.</div>
          ${toggleRow(T("Закрывать фоновые лаунчеры перед запуском"), T("Перед стартом игры закрываются уже запущенные Epic Games Launcher и Steam; если они не запущены — ничего не происходит"), 'set-gm-closeLaunchersBeforeLaunch', 'gameMode.closeLaunchersBeforeLaunch', Boolean(gm.closeLaunchersBeforeLaunch))}
          ${toggleRow(T("Ограничивать лаунчеры во время игры"), T("Сворачивает окна Epic Games Launcher и Steam, пока игра запущена"), 'set-gm-restrictLaunchersInGame', 'gameMode.restrictLaunchersInGame', Boolean(gm.restrictLaunchersInGame))}
          ${toggleRow(T("Приостанавливать helper-процессы лаунчеров"), T("Заморозить EpicWebHelper.exe, EpicCEFSubprocess.exe и steamwebhelper.exe на время игры и обязательно возобновить их после выхода"), 'set-gm-suspendHelpers', 'gameMode.suspendHelpers', gm.suspendHelpers !== false)}
          ${toggleRow(T("Закрывать Epic Games Launcher после выхода из игры"), T("Если лаунчер запустил Epic сам — он же его и закроет. Уже открытый вами Epic останется работать"), 'set-gm-closeEpicAfterExit', 'gameMode.closeEpicAfterExit', gm.closeEpicAfterExit !== false)}
          ${toggleRow(T("Закрывать Steam после выхода из игры"), T("Аналогично для Steam. По умолчанию выключено, чтобы не прерывать загрузки и общение в Steam"), 'set-gm-closeSteamAfterExit', 'gameMode.closeSteamAfterExit', Boolean(gm.closeSteamAfterExit))}
          ${toggleRow(T("Сворачивать лаунчер при запуске игры"), T("После старта игры окно лаунчера скрывается; вернуться можно по Ctrl+Alt+X, через трей или повторным запуском X-GAME.exe"), 'set-gm-minimizeOnGameLaunch', 'gameMode.minimizeOnGameLaunch', gm.minimizeOnGameLaunch !== false)}
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('cpu')}<span>Дополнительный список процессов</span></div>
          <div class="set-card-sub">Имена процессов (например, chrome.exe), которые нужно закрывать дополнительно в безопасном режиме. В максимальном режиме закрываются все пользовательские приложения, кроме защищённых.</div>
          <div class="chips-edit">
            ${kills || T("<span class=\"set-note\">Дополнительных процессов нет.</span>")}
            <button type="button" class="btn btn-soft btn-sm" data-focus="set-kill-add" data-action="addKill">${icon('plus')}<span>Добавить процесс</span></button>
          </div>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('bolt')}<span>Действия</span></div>
          <div class="set-actions" style="padding-top:.15rem">
            <button type="button" class="btn btn-soft" data-focus="set-gm-preview" data-action="openCleanup">${icon('shield')}<span>Проверить и очистить сейчас</span></button>
            <button type="button" class="btn btn-ghost" data-focus="set-gm-logs" data-action="showLogs">${icon('options')}<span>Журнал сессий</span></button>
          </div>
          <p class="set-note" style="margin-top:.7rem">Очистка никогда не закрывает: системные службы Windows, explorer.exe, сеть (Wi-Fi, Bluetooth), звук, VPN-клиенты (Happ, WireGuard, OpenVPN и др.), DS4Windows и сам X-GAME. Во время активной игровой сессии ручная очистка заблокирована.</p>
        </div>`;
    },

    // ---------- DualShock 4 ----------

    ds4SettingsHTML() {
      const App = A();
      const S = App.S;
      const cfg = S.config.settings.ds4;
      const d = S.ds4 || {};
      const connected = Boolean(d.connected);
      const transportTxt = connected ?
      d.transport === 'bt' ? 'Bluetooth' : d.transport === 'usb' ? 'USB' : d.transport === 'gamepad' ? 'Gamepad API (Chromium)' : T("Подключён") : T("Не подключён");

      const battTxt = connected && typeof d.battery === 'number' && d.battery >= 0 ?
      `${Math.round(d.battery)}%${d.charging ? T(" · заряжается") : ''}` :
      '—';
      const bridgeTxt = d.available ? T("HID-мост запущен") : T("HID-мост недоступен");
      return T`<div class="set-card">
          <div class="set-card-title">${icon('gamepad')}<span>DualShock 4</span></div>
          <div class="set-card-sub">Геймпад работает напрямую через встроенный DS4 (HID-мост из папки лаунчера): как на консоли, без DS4Windows. Поддерживаются USB и Bluetooth.</div>
          <div class="info-cards" style="margin:.7rem 0 .8rem">
            <div class="info-tile"><div class="k">Мост</div><div class="v" style="font-size:.92rem">${esc(bridgeTxt)}</div></div>
            <div class="info-tile"><div class="k">Подключение</div><div class="v" style="font-size:.92rem">${esc(transportTxt)}</div></div>
            <div class="info-tile"><div class="k">Заряд</div><div class="v" style="font-size:.92rem">${esc(battTxt)}</div></div>
          </div>
          ${d.lastError && !d.available ? `<p class="set-note warn">${esc(d.lastError)}</p>` : ''}
          <div class="set-actions">
            <button type="button" class="btn btn-soft" data-focus="set-ds4-restart" data-action="ds4Restart">${icon('refresh')}<span>Переподключить DS4</span></button>
            <button type="button" class="btn btn-ghost" data-focus="set-ds4-vk" data-action="openVkTest">${icon('keyboard')}<span>Проверить ввод текста</span></button>
          </div>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('windows')}<span>Встроенный DS4 для игр с XInput</span></div>
          <div class="set-card-sub">Лаунчер сам создаёт виртуальный XInput-геймпад для игр, которые не видят DualShock 4 напрямую (например, Fortnite). Сторонний DS4Windows не нужен: всё нужное лежит в папке лаунчера. После выхода из такой игры встроенный DS4 выключается, а геймпад переподключается к лаунчеру без него.</div>
          ${toggleRow(T("Встроенный DS4 для Fortnite"), T("Игра запускается через Epic Games Launcher и ожидает XInput-геймпад"), 'set-ds4-launchForFortnite', 'ds4.launchForFortnite', cfg.launchForFortnite !== false)}
          ${toggleRow(T("Встроенный DS4 для всех игр"), T("Виртуальный XInput-геймпад для любой игры. Для отдельных игр режим можно переопределить в деталях игры"), 'set-ds4-launchForAllGames', 'ds4.launchForAllGames', Boolean(cfg.launchForAllGames))}
          <p class="set-note" style="margin-top:.6rem">Защита от нажатий работает во всех играх: пока открыт лаунчер или Quick Resume, игра получает нейтральный геймпад, а Share и PS в игру не попадают. Для полной защиты нужны драйверы ViGEmBus и HidHide. Если DS4Windows уже запущен вами, лаунчер его не трогает.</p>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('sliders')}<span>Раскладка геймпада</span></div>
          <div class="keys-table">
            ${keyRow(glyph('cross'), T("Крест"), T("Выбрать / запустить игру"))}
            ${keyRow(glyph('circle'), T("Круг"), T("Назад, закрыть окно или вкладку"))}
            ${keyRow(glyph('square'), T("Квадрат"), T("Детали игры"))}
            ${keyRow(glyph('triangle'), T("Треугольник"), T("Поиск по библиотеке"))}
            ${keyRow(glyph('l1') + glyph('r1'), 'L1 / R1, L2 / R2', T("Предыдущая и следующая вкладка"))}
            ${keyRow(glyph('ps'), 'PS', T("Меню Guide"))}
            ${keyRow(glyph('share'), 'Share', T("Центр управления"))}
            ${keyRow(glyph('options'), 'Options', T("Детали игры"))}
            ${keyRow(glyph('dpad'), T("D-pad / стик"), T("Навигация по интерфейсу"))}
          </div>
        </div>`;
    },

    // ---------- Interface ----------

    interfaceSettingsHTML() {
      const App = A();
      const iface = App.S.config.settings.interface;
      const p = App.activeProfile();
      const customBg = Boolean(p.backgroundDataUrl);
      const bgs = App.BACKGROUNDS.map((b) => `<button type="button" class="bg-swatch${!customBg && p.background === b.id ? ' active' : ''}" style="background-image:url('../../assets/backgrounds/${b.id}.svg')" data-focus="set-bg-${b.id}" data-action="setBg" data-arg="${b.id}" title="${esc(b.label)}"><span>${esc(b.label)}</span></button>`).join('');
      const bgCustomButtons = `<button type="button" class="btn btn-soft btn-sm" data-focus="set-bg-custom" data-action="setBgCustom">${icon('image')}<span>${customBg ? T("Заменить свою обложку") : T("Своя обложка 16:9")}</span></button>${customBg ? T`<button type="button" class="btn btn-ghost btn-sm" data-focus="set-bg-clear" data-action="setBgClear">${icon('x')}<span>Убрать свою обложку</span></button>` : ''}`;
      const accents = (avatars.ACCENTS || []).map((c, i) => T`<button type="button" class="accent-swatch${String(p.accent).toLowerCase() === c.toLowerCase() ? ' active' : ''}" style="background:${c}" data-focus="set-accent-${i}" data-action="setAccent" data-arg="${c}" title="${c}" aria-label="Акцентный цвет ${c}"></button>`).join('');
      const ambCur = XB.Ambient && XB.Ambient.currentId ? XB.Ambient.currentId() : iface.animatedBackground || 'off';
      const ambs = (XB.Ambient && XB.Ambient.LIST || []).map((a) => `<button type="button" class="bg-swatch amb-swatch${ambCur === a.id ? ' active' : ''}" data-focus="set-amb-${a.id}" data-action="setAmbient" data-arg="${a.id}" title="${esc(a.label)}"><i class="amb-thumb amb-thumb-${a.id}" aria-hidden="true"></i>${a.id === 'off' ? '' : T("<em class=\"amb-badge\">Анимированный</em>")}<span>${esc(a.id === 'off' ? T("Без анимации") : a.label)}</span></button>`).join('');
      const windowed = Boolean(App.S.app && App.S.app.windowed);
      const curLang = iface.language === 'ru' ? 'ru' : 'en';
      const langChip = (id, label) => `<button type="button" class="filter-chip${curLang === id ? ' active' : ''}" data-focus="set-if-lang-${id}" data-action="setLanguage" data-arg="${id}">${esc(label)}</button>`;
      return T`<div class="set-card">
          <div class="set-card-title">${icon('palette')}<span>Оформление профиля «${esc(p.name)}»</span></div>
          <div class="set-card-sub">Фон и акцентный цвет хранятся в профиле: у каждого игрока своё оформление главного экрана.</div>
          <div class="set-row"><div class="set-row-text"><div class="set-row-title">Фон главного экрана</div><div class="set-row-desc">Встроенный пресет или своя широкая обложка 16:9. Свой фон хранится в профиле и виден на главном экране, когда у выбранной игры не задана её обложка главного экрана.</div></div></div>
          <div class="bg-swatches" style="padding:.15rem 0 .7rem">${bgs}</div>
          <div class="set-actions" style="padding-top:0">${bgCustomButtons}</div>
          <div class="set-row"><div class="set-row-text"><div class="set-row-title">Анимированный фон</div><div class="set-row-desc">Живой анимированный слой поверх фона главного экрана. Хранится в профиле; при включённом «Уменьшить анимацию» не показывается.</div></div></div>
          <div class="bg-swatches amb-swatches" style="padding:.15rem 0 .7rem">${ambs}</div>
          <div class="set-row"><div class="set-row-text"><div class="set-row-title">Акцентный цвет</div><div class="set-row-desc">Подсветка фокуса, кнопок и индикаторов</div></div></div>
          <div class="accent-row" style="padding:.35rem 0 .2rem">${accents}</div>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('monitor')}<span>Интерфейс и экран</span></div>
          <div class="set-row"><div class="set-row-text"><div class="set-row-title">${T("Язык интерфейса")}</div><div class="set-row-desc">${T("Язык экранов и сообщений лаунчера. Применяется сразу.")}</div></div><div class="filter-row" style="flex-wrap:wrap;padding:.35rem 0">${langChip('ru', 'Русский')}${langChip('en', 'English')}</div></div>
          ${toggleRow(T("Звуки интерфейса"), T("Короткие синтезированные щелчки навигации и запуска"), 'set-if-sounds', 'interface.sounds', iface.sounds !== false)}
          ${toggleRow(T("Подсказки управления"), T("Панель с назначением кнопок внизу экрана"), 'set-if-hints', 'interface.hints', iface.hints !== false)}
          ${toggleRow(T("Полноэкранный режим"), windowed ? T("Недоступно: лаунчер запущен в оконном режиме (XBOX_LAUNCHER_WINDOWED=1)") : T("Полный экран без рамки. Переключение — F11"), 'set-if-fullscreen', 'interface.fullscreen', iface.fullscreen !== false)}
          ${toggleRow(T("Поверх всех окон"), T("Удерживать лаунчер поверх других окон в полноэкранном режиме"), 'set-if-alwaysOnTop', 'interface.alwaysOnTop', iface.alwaysOnTop !== false)}
          ${toggleRow(T("Секунды в часах"), T("Показывать секунды в часах верхней панели"), 'set-if-showClockSeconds', 'interface.showClockSeconds', Boolean(iface.showClockSeconds))}
          ${toggleRow(T("Выбор профиля при запуске"), T("Показывать экран «Кто играет?» при запуске лаунчера"), 'set-if-askProfileOnStart', 'interface.askProfileOnStart', iface.askProfileOnStart !== false)}
          ${toggleRow(T("Уменьшить анимацию"), T("Отключить плавные переходы и анимированный фон"), 'set-if-reduceMotion', 'interface.reduceMotion', Boolean(iface.reduceMotion))}
        </div>
        ${XB.Display ? XB.Display.cardHTML() : ''}
        <div class="set-card">
          <div class="set-card-title">${icon('user')}<span>Профиль</span></div>
          <div class="set-card-sub">Профили хранят закреплённые игры, избранное, недавние запуски, фон, акцент и геймерпик. Переключение мгновенно меняет главный экран.</div>
          <div class="set-actions" style="padding-top:.15rem">
            <button type="button" class="btn btn-soft" data-focus="set-if-profiles" data-action="openProfiles">${icon('user')}<span>Профили</span></button>
            <button type="button" class="btn btn-ghost" data-focus="set-if-editprofile" data-action="editActiveProfile">${icon('edit')}<span>Редактировать профиль</span></button>
          </div>
        </div>`;
    },

    // ---------- System ----------

    systemSettingsHTML() {
      const App = A();
      const S = App.S;
      const app = S.app || {};
      const shell = S.shell || {};
      const auto = Boolean(S.autostart || S.config.settings.system && S.config.settings.system.autostart);
      const shellOn = Boolean(shell.active);
      const shellSim = Boolean(shell.simulated);
      const shellState = shellOn ?
      shellSim ? T("Тестовый режим оболочки: рабочий стол считается заменённым (симуляция, реестр и explorer.exe не изменяются).") : T("Лаунчер работает как оболочка Windows: рабочий стол, панель задач и explorer.exe заменены лаунчером.") : T


      `Текущая оболочка: ${esc(shell.currentShell || 'explorer.exe')}.`;
      const hasBackup = Boolean(shell.backup);
      const gameBarGuard = S.config.settings.system ? S.config.settings.system.blockGameBar !== false : true;
      const powerBtn = (action, label, ic, cls = 'btn-soft') => `<button type="button" class="btn ${cls}" data-focus="set-sys-power-${action}" data-action="power" data-arg="${action}">${icon(ic)}<span>${esc(label)}</span></button>`;
      const winBtn = (target, label) => `<button type="button" class="btn btn-ghost btn-sm" data-focus="set-sys-win-${target}" data-action="openWinSettings" data-arg="${target}"><span>${esc(label)}</span></button>`;
      const ownNetBtn = (action, key, ic, label) => `<button type="button" class="btn btn-soft btn-sm" data-focus="set-sys-own-${key}" data-action="${action}">${icon(ic)}<span>${esc(label)}</span></button>`;
      const powerActions = [
      shellOn ? '' : powerBtn('desktop', T("Рабочий стол"), 'desktop'),
      powerBtn('lock', T("Блокировка"), 'lock'),
      powerBtn('sleep', T("Спящий режим"), 'moon'),
      powerBtn('restart', T("Перезагрузка"), 'restart', 'btn-danger'),
      powerBtn('shutdown', T("Выключение"), 'power', 'btn-danger')].
      filter(Boolean).join('');
      const dataActions = [
      shellOn ? '' : T`<button type="button" class="btn btn-soft" data-focus="set-sys-open-data" data-action="openPath" data-arg="data">${icon('folder')}<span>Открыть папку данных</span></button>`,
      shellOn ? '' : T`<button type="button" class="btn btn-ghost" data-focus="set-sys-open-logs" data-action="openPath" data-arg="logs">${icon('folder')}<span>Папка журналов</span></button>`, T
      `<button type="button" class="btn btn-ghost" data-focus="set-sys-logs" data-action="showLogs">${icon('options')}<span>Журнал сессий</span></button>`].
      filter(Boolean).join('');
      const shellNote = shellOn ? T
      `<p class="set-note warn" style="margin-top:.7rem">Пока режим оболочки активен, рабочий стол, панель задач и Проводник недоступны: обычный выход из лаунчера заблокирован. Единственный способ вернуться на рабочий стол — «Восстановить рабочий стол» (или скрипт <b>tools\\Restore-Explorer.ps1</b>).</p>` : T
      `<p class="set-note" style="margin-top:.7rem">Режим оболочки меняет значение оболочки входа для текущего пользователя и создаёт резервную копию. ${hasBackup ? T("Резервная копия оболочки найдена.") : T("Резервная копия появится после включения режима.")} Включение и восстановление действуют сразу, без перезагрузки; значение оболочки входа также сохраняется для следующего входа в Windows. Если что-то пойдёт не так, запустите <b>tools\\Restore-Explorer.ps1</b> или вручную верните explorer.exe в разделе входа Windows.</p>`;
      const shellSimNote = shellSim ? T
      `<p class="set-note" style="margin-top:.6rem">Тестовый режим (XBOX_SYSTEM_TWEAKS_OFF=1): реестр, explorer.exe и оконный режим не изменяются — режим оболочки только имитируется в интерфейсе.</p>` :
      '';
      return T`<div class="set-card">
          <div class="set-card-title">${icon('windows')}<span>Запуск и оболочка Windows</span></div>
          ${row(T("Автозапуск при входе в Windows"), T("Лаунчер будет запускаться автоматически при входе в систему (текущий пользователь)"), toggleBtn('set-sys-autostart', 'toggleAutostart', '', auto, T("Автозапуск при входе в Windows")))}
          ${row(T("Режим оболочки (замена Проводника)"), `${shellState} ${shellOn ? T("Включён немедленно: explorer.exe закрыт, лаунчер развёрнут на весь экран.") : T("При включении лаунчер сразу заменит рабочий стол и explorer.exe; значение оболочки входа сохраняется в резервную копию.")}`, toggleBtn('set-sys-shell', 'toggleShell', '', shellOn, T("Режим оболочки Windows")))}
          <div class="set-actions">
            <button type="button" class="btn ${shellOn ? 'btn-primary' : 'btn-soft'}" data-focus="set-sys-restore" data-action="shellRestore">${icon('desktop')}<span>Восстановить рабочий стол</span></button>
            <button type="button" class="btn btn-ghost" data-focus="set-sys-restart" data-action="restartApp">${icon('restart')}<span>Перезапустить лаунчер</span></button>
          </div>
          ${shellNote}
          ${shellSimNote}
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('shield')}<span>Game Bar и уведомление ms-gamingoverlay</span></div>
          <div class="set-card-sub">Если в Windows не установлено приложение Game Bar, при запуске игры или нажатии кнопки PS она может показывать «Get an app to open this 'ms-gamingoverlay' link». Переключатель временно отключает перехват Game Bar и фоновую запись для текущего пользователя, пока работает лаунчер.</div>
          ${toggleRow(T("Убирать запрос приложения для Game Bar"), T("Исходные параметры реестра сохраняются в папке данных и возвращаются при выходе из лаунчера. Если лаунчер закрылся аварийно, они восстановятся при следующем запуске или выходе."), 'set-sys-gamebar', 'system.blockGameBar', gameBarGuard)}
          <p class="set-note" style="margin-top:.7rem">Меняются только параметры Game Bar и Game DVR текущего пользователя (UseNexusForGameBarEnabled, ShowStartupPanel, AppCaptureEnabled, GameDVR_Enabled). Сторонние программы вроде OBS, Discord или NVIDIA ShadowPlay это не затрагивает. При выключенном переключателе лаунчер реестр не трогает.</p>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('power')}<span>Питание</span></div>
          <div class="set-card-sub">Быстрые действия системы — те же команды доступны в меню Guide (кнопка PS).</div>
          <div class="set-actions" style="padding-top:.15rem">
            ${powerActions}
          </div>
          ${shellOn ? T("<p class=\"set-note\" style=\"margin-top:.7rem\">Пункт «Рабочий стол» скрыт: в режиме оболочки рабочий стол заменён лаунчером. Вернуть его можно кнопкой «Восстановить рабочий стол» выше.</p>") : ''}
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('sliders')}<span>Сеть, Bluetooth и параметры Windows</span></div>
          <div class="set-card-sub">Wi-Fi и Bluetooth открываются в собственных меню лаунчера — они работают без Проводника и в режиме оболочки. Остальные кнопки открывают разделы приложения «Параметры» Windows 11 (в режиме оболочки недоступно).</div>
          <div class="set-actions" style="padding-top:.15rem">
            ${ownNetBtn('openWifi', 'wifi', 'wifi', 'Wi-Fi')}
            ${ownNetBtn('openBluetooth', 'bt', 'bluetooth', 'Bluetooth')}
          </div>
          <div class="set-actions" style="padding-top:.55rem">
            ${winBtn('sound', T("Звук"))}
            ${winBtn('display', T("Дисплей"))}
            ${winBtn('power', T("Питание"))}
            ${winBtn('startup', T("Автозагрузка"))}
            ${winBtn('apps', T("Приложения"))}
            ${winBtn('about', T("О системе"))}
          </div>
          ${shellOn ? T("<p class=\"set-note warn\" style=\"margin-top:.7rem\">Окно «Параметры Windows» не откроется, пока лаунчер заменяет рабочий стол. Используйте собственные меню Wi-Fi и Bluetooth или сначала восстановите рабочий стол.</p>") : ''}
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('hardDrive')}<span>Данные и журналы</span></div>
          <div class="info-cards" style="margin:.55rem 0 .8rem">
            <div class="info-tile"><div class="k">Папка данных</div><div class="v mono" style="font-size:.8rem">${esc(app.dataDir || '—')}</div></div>
            <div class="info-tile"><div class="k">Компьютер</div><div class="v" style="font-size:.92rem">${esc(app.hostname || '—')}</div></div>
            <div class="info-tile"><div class="k">Платформа</div><div class="v" style="font-size:.92rem">${esc(app.platform || 'Windows')}</div></div>
          </div>
          <div class="set-actions" style="padding-top:.1rem">
            ${dataActions}
          </div>
          ${shellOn ? T("<p class=\"set-note\" style=\"margin-top:.7rem\">Открытие папок в Проводнике недоступно, пока лаунчер заменяет рабочий стол: сначала нажмите «Восстановить рабочий стол». Журнал сессий по-прежнему доступен.</p>") : ''}
        </div>`;
    },

    // ---------- About ----------

    aboutSettingsHTML() {
      const App = A();
      const app = App.S.app || {};
      const linkBtn = (key, label, url, ic = 'externalLink') => `<button type="button" class="btn btn-soft btn-sm" data-focus="set-about-${key}" data-action="openUrl" data-arg="${esc(url)}">${icon(ic)}<span>${esc(label)}</span></button>`;
      return T`<div class="set-card">
          <div class="set-card-title">${icon('gamepad')}<span class="brand-word">X-GAME ${esc(String(app.version || '').replace('-', ' '))}</span></div>
          <div class="set-card-sub">Независимый полноэкранный лаунчер-оболочка для Windows 11: запуск игр с DualShock 4, вкладки, профили, игровой режим и управление фоновыми процессами. Это неофициальный проект, не связанный с Microsoft, Sony Interactive Entertainment и другими правообладателями; Windows, Xbox, PlayStation и DualShock — товарные знаки соответствующих владельцев.</div>
          <div class="info-cards" style="margin:.7rem 0 .3rem">
            <div class="info-tile"><div class="k">Версия</div><div class="v">${esc(String(app.version || '—').replace('-', ' '))}</div></div>
            <div class="info-tile"><div class="k">Electron</div><div class="v">${esc(app.electron || '—')}</div></div>
            <div class="info-tile"><div class="k">Chromium</div><div class="v">${esc(app.chrome || '—')}</div></div>
            <div class="info-tile"><div class="k">Сборка</div><div class="v" style="font-size:.92rem">${app.isPackaged ? T("Упакованная (.exe)") : T("Разработка (Node + Electron)")}</div></div>
            <div class="info-tile"><div class="k">Оболочка</div><div class="v" style="font-size:.92rem">${app.isShell ? T("Режим оболочки Windows") : T("Обычное приложение")}</div></div>
            <div class="info-tile"><div class="k">Папка данных</div><div class="v mono" style="font-size:.74rem">${esc(app.dataDir || '—')}</div></div>
          </div>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('gamepad')}<span>Управление</span></div>
          <div class="set-card-sub">Геймпад DualShock 4 работает напрямую. Клавиатура и мышь — запасной ввод: в поиске и виртуальной клавиатуре буквы сразу попадают в текст.</div>
          <div class="keys-table">
            ${keyRow(glyph('cross'), '✕ / Enter', T("Выбрать, запустить игру, подтвердить"))}
            ${keyRow(glyph('circle'), '○ / Backspace', T("Назад, закрыть окно или вернуться на главную"))}
            ${keyRow(glyph('square'), '□ / F', T("Детали игры, закрепить, добавить в избранное"))}
            ${keyRow(glyph('triangle'), '△ / T', T("Поиск по библиотеке"))}
            ${keyRow(glyph('l1') + glyph('r1'), 'Q / E', T("Предыдущая и следующая вкладка"))}
            ${keyRow(glyph('ps'), 'G', T("Меню Guide: разделы, питание, выход на рабочий стол"))}
            ${keyRow(glyph('share'), 'C', T("Центр управления: сеть, звук, геймпад, очистка"))}
            ${keyRow(glyph('dpad'), T("Стрелки / WASD"), T("Навигация по интерфейсу"))}
            ${keyRow(glyph('options'), 'F10', T("Детали выбранной игры"))}
            ${keyRow('<span class="pill-glyph">Tab</span>', 'Tab / Enter', T("Виртуальная клавиатура: сменить язык / готово"))}
          </div>
        </div>
        <div class="set-card">
          <div class="set-card-title">${icon('globe')}<span>Полезные ссылки</span></div>
          <div class="set-actions" style="padding-top:.15rem">
            ${linkBtn('epic', 'Epic Games Store', 'https://store.epicgames.com/ru/')}
            ${linkBtn('steam', 'Steam', 'https://store.steampowered.com/')}
            ${linkBtn('vigem', T("Драйвер ViGEmBus"), 'https://github.com/nefarius/ViGEmBus/releases')}
            ${linkBtn('hidhide', T("Драйвер HidHide"), 'https://github.com/nefarius/HidHide/releases')}
            <button type="button" class="btn btn-ghost btn-sm" data-focus="set-about-logs" data-action="showLogs">${icon('options')}<span>Журнал сессий</span></button>
          </div>
          <p class="set-note" style="margin-top:.7rem">Запуск игр Epic Games (включая Fortnite) выполняется через установленный Epic Games Launcher и зависит от его работоспособности и античита. Лаунчер не обходит защиту игр и не изменяет игровые файлы.</p>
        </div>`;
    }
  };

  XB.Views = Object.assign(XB.Views || {}, Settings);
})();