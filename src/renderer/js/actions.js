/* X-GAME — actions (part 1): navigation, Guide/Control Center, search, details, launch session. */
(function () {
  const XB = window.XB = window.XB || {};
  const App = () => XB.App;
  const O = () => XB.Overlays;
  const Sound = () => XB.Sound || XB.sound;
  const xbox = () => window.xbox;

  function closeIf(id) {
    if (XB.Overlays.has(id)) XB.Overlays.close(id);
  }

  function requireGame(id) {
    const g = App().game(id);
    if (!g) {App().toast(T("Игра не найдена в библиотеке"), 'error');Sound().play('error');}
    return g;
  }

  const Actions = {
    // ---------- Tabs & overlays ----------

    goTab(tab) {
      closeIf('guide');closeIf('cc');
      App().setTab(String(tab || 'home'));
    },

    guideGoTab(tab) {this.goTab(tab);},

    guideOpenCC() {
      closeIf('guide');
      Sound().play('open');
      O().open('cc', {}, 'cc-cleanup');
    },

    guidePower(action) {
      const act = String(action || '');
      if (act === 'quit') {this.quitLauncher();return;}
      return this.power(act);
    },

    powerDirect(action) {
      return this.power(action);
    },

    async quitLauncher() {
      const shell = App().S.shell || {};
      if (shell.active) {
        Sound().play('error');
        App().toast(T("Режим оболочки активен"), 'warn', T("Пока лаунчер заменяет рабочий стол, обычный выход недоступен. Воспользуйтесь «Восстановить рабочий стол» в меню Guide или в настройках."));
        return;
      }
      const session = App().S.session || { phase: 'idle' };
      const active = session.phase !== 'idle' && session.phase !== 'exited';
      const ok = await O().confirm({
        title: T("Выйти из лаунчера?"),
        message: active ? T("X-GAME закроется. Запущенная игра продолжит работать, а helper-процессы лаунчеров будут возобновлены. Управлять сессией из лаунчера станет нельзя.") : T("X-GAME закроется и остановит HID-мост геймпада. Запустить снова можно через X-GAME.exe, ярлык или автозапуск."),


        confirmLabel: T("Выйти"),
        cancelLabel: T("Остаться"),
        danger: true
      });
      if (!ok) return;
      Sound().play('back');
      try {await xbox().window.quit();} catch {/* ignore */}
    },

    // ---------- Top bar ----------

    openProfiles() {
      const App0 = App();
      const active = App0.S.config.activeProfileId;
      Sound().play('open');
      O().open('profiles', {}, `profile-${active}`);
    },

    topPad() {Sound().play('open');O().open('cc', {}, 'cc-pad');},
    topNet() {Sound().play('open');O().openWifi();},
    topBt() {Sound().play('open');O().openBluetooth();},

    // ---------- Control Center ----------

    ccNet() {closeIf('cc');Sound().play('open');O().openWifi();},
    ccBluetooth() {closeIf('cc');Sound().play('open');O().openBluetooth();},
    ccSound() {closeIf('cc');this.openWinSettings('sound');},

    async ccDs4() {
      const d = App().S.ds4 || {};
      if (d.connected) {
        const tr = d.transport === 'bt' ? 'Bluetooth' : d.transport === 'usb' ? 'USB' : d.transport === 'gamepad' ? 'Gamepad API' : T("подключён");
        const b = typeof d.battery === 'number' && d.battery >= 0 ? T` · заряд ${Math.round(d.battery)}%${d.charging ? T(" (заряжается)") : ''}` : '';
        Sound().play('select');
        App().toast(T("DualShock 4 подключён"), 'success', T`Канал: ${tr}${b} · HID-мост работает напрямую, DS4Windows не нужен`);
        return;
      }
      await this.ds4Restart();
    },

    async ccBg() {
      const order = App().BACKGROUNDS.map((b) => b.id);
      const cur = App().activeProfile().background;
      const next = order[(order.indexOf(cur) + 1) % order.length];
      await this.setBg(next);
    },

    async ccSounds() {
      const cur = App().S.config.settings.interface.sounds !== false;
      await this.updateSettings('interface', { sounds: !cur }, { sound: 'toggle' });
      if (!cur) Sound().play('toggle');
      App().toast(!cur ? T("Звуки интерфейса включены") : T("Звуки интерфейса выключены"), 'info');
    },

    ccDs4Restart() {return this.ds4Restart();},

    ccHome() {this.goTab('home');},

    ccLibrary() {this.goTab('library');},

    ccContinue() {
      const App0 = App();
      const games = App0.S.library && App0.S.library.games || [];
      const last = App0.lastLaunched(games);
      closeIf('cc');
      if (last) return this.heroPrimary(last.id);
      this.goTab('library');
    },

    ccPanel(id) {
      const key = String(id || '');
      Sound().play('select');
      O().ccOpenPanel(key);
    },

    ccProfileOpen() {
      closeIf('cc');
      this.openProfiles();
    },

    ccCustomise() {
      Sound().play('open');
      this.profileEdit();
    },

    ccPower(id) {
      const act = String(id || '');
      if (act === 'quit') return this.quitLauncher();
      return this.power(act);
    },

    ccSettings() {
      closeIf('cc');
      Sound().play('open');
      App().setTab('settings');
    },

    ccMinimize() {
      const shell = App().S.shell || {};
      if (shell.active) {
        Sound().play('error');
        App().toast(T("Режим оболочки активен"), 'warn', T("Лаунчер заменяет рабочий стол и не сворачивается. Сначала нажмите «Восстановить рабочий стол»."));
        return;
      }
      closeIf('cc');closeIf('guide');
      Sound().play('back');
      try {xbox().window.minimize();} catch {/* ignore */}
    },

    // ---------- Own Wi-Fi / Bluetooth menus ----------

    openWifi() {Sound().play('open');O().openWifi();},
    openBluetooth() {Sound().play('open');O().openBluetooth();},

    wifiRefresh() {
      Sound().play('select');
      O().refreshWifi();
    },

    wifiClose() {Sound().play('back');closeIf('wifi');},

    wifiToggleRadio() {
      Sound().play('toggle');
      return O().toggleWifiRadio();
    },

    async wifiDisconnect() {
      const inst = O().instance('wifi');
      if (!inst || inst.params.busy) return;
      Sound().play('back');
      const res = await O().disconnectWifi();
      if (!res || !res.ok) Sound().play('error');
    },

    async wifiForget(ssid) {
      const inst = O().instance('wifi');
      if (!inst || inst.params.busy) return;
      const name = String(ssid == null ? '' : ssid);
      if (!name) return;
      const connected = Boolean(inst.params.data && inst.params.data.connected && inst.params.data.ssid === name);
      Sound().play('open');
      const ok = await O().confirm({
        title: T("Забыть сеть?"),
        message: T`Сохранённый профиль и пароль сети «${name}» будут удалены из Windows.${connected ? T(" Текущее подключение к этой сети разорвётся.") : ''} Чтобы подключиться снова, нужно будет ввести пароль.`,
        confirmLabel: T("Забыть сеть"),
        cancelLabel: T("Отмена"),
        danger: true
      });
      if (!ok) {Sound().play('back');return;}
      const res = await O().forgetWifi(name);
      if (!res || !res.ok) Sound().play('error');else
      Sound().play('select');
    },

    async wifiPick(ssid) {
      const inst = O().instance('wifi');
      if (!inst) return;
      const p = inst.params;
      const data = p.data || {};
      if (p.busy) return;
      const name = String(ssid == null ? '' : ssid);
      const nets = Array.isArray(data.networks) ? data.networks : [];
      const net = nets.find((n) => n.ssid === name);
      if (!net) {
        Sound().play('error');
        App().toast(T("Сеть не найдена"), 'error', T("Список сетей обновился — нажмите «Обновить»."));
        return;
      }
      if (data.radio === 'off' || data.radio === 'disabled') {
        Sound().play('error');
        App().toast(T("Wi-Fi выключен"), 'warn', T("Сначала включите радиомодуль Wi-Fi переключателем вверху меню."));
        return;
      }
      if (net.connected || data.connected && data.ssid === name) {
        Sound().play('select');
        App().toast(T`Вы уже подключены к сети «${name}»`, 'info', data.interfaceName ? T`Адаптер: ${data.interfaceName}` : T("Чтобы сменить сеть, выберите другую или нажмите «Отключиться»."));
        return;
      }
      if (net.security === 'wep' || net.security === 'enterprise') {
        Sound().play('error');
        if (net.security === 'wep') App().toast(T("Сеть использует устаревшее шифрование WEP"), 'error', T("Лаунчер не поддерживает WEP. Подключитесь к этой сети через «Параметры Windows» или выберите сеть с WPA2/WPA3."));else
        App().toast(T("Корпоративная сеть 802.1X не поддерживается"), 'error', T("Такие сети требуют доменных настроек и сертификатов — подключитесь к ней в «Параметрах Windows»."));
        return;
      }
      const startConnect = async (password) => {
        let secret = password == null ? '' : String(password);
        try {
          const res = await O().wifiConnectTo(name, secret);
          secret = '';
          if (res && res.ok) return;
          Sound().play('error');
        } finally {
          secret = '';
        }
      };
      if (net.known || net.security === 'open') {
        if (net.security === 'open' && !net.known) {
          const ok = await O().confirm({
            title: T("Подключиться к открытой сети?"),
            message: T`Сеть «${name}» не использует пароль. Трафик в открытых сетях не шифруется — не вводите в них пароли и банковские данные. Подключиться?`,
            confirmLabel: T("Подключиться"),
            cancelLabel: T("Отмена")
          });
          if (!ok) {Sound().play('back');return;}
        }
        Sound().play('select');
        await startConnect('');
        return;
      }
      // Secured network without a saved profile: ask for the password on the masked virtual keyboard.
      Sound().play('open');
      O().openKeyboard({
        title: T`Пароль Wi-Fi «${name}»`,
        subtitle: T("Сеть защищена WPA2/WPA3. Символы скрыты; пароль передаётся только службе WLAN Windows и не сохраняется лаунчером."),
        placeholder: T("Введите пароль…"),
        value: '',
        maxLength: 64,
        lang: 'en',
        mask: true,
        onDone: (value) => {
          const pass = String(value || '');
          if (!pass) {
            Sound().play('error');
            App().toast(T("Пароль не введён"), 'warn', T("Без пароля подключиться к защищённой сети нельзя. Нажмите на сеть ещё раз."));
            return;
          }
          startConnect(pass).catch(() => {});
        },
        onCancel: () => {


          // The typed password lived only in the virtual keyboard overlay that has just been closed.
        } });},

    btRefresh() {
      Sound().play('select');
      O().refreshBluetooth();
    },

    btClose() {Sound().play('back');closeIf('bluetooth');},

    btToggleRadio() {
      Sound().play('toggle');
      return O().toggleBluetoothRadio();
    },

    async btPick(id) {
      const inst = O().instance('bluetooth');
      if (!inst) return;
      const p = inst.params;
      const data = p.data || {};
      if (p.busy) return;
      if (data.radio === 'off' || data.radio === 'disabled') {
        Sound().play('error');
        App().toast(T("Bluetooth выключен"), 'warn', T("Сначала включите радиомодуль Bluetooth переключателем вверху меню."));
        return;
      }
      const dev = (Array.isArray(data.devices) ? data.devices : []).find((d) => d.id === id);
      if (!dev) {
        Sound().play('error');
        App().toast(T("Устройство не найдено"), 'error', T("Список устройств обновился — нажмите «Обновить»."));
        return;
      }
      if (dev.connected) {
        Sound().play('select');
        App().toast(T`«${dev.name}» уже подключено`, 'info', T("Отключить устройство можно в «Параметрах Windows» или средствами самого устройства."));
        return;
      }
      Sound().play('select');
      const res = await O().connectBluetoothDevice(id);
      if (!res || !res.ok) Sound().play('error');
    },

    openCleanup() {
      Sound().play('open');
      O().openCleanup();
    },

    cleanupRun() {return O().runCleanup();},
    cleanupClose() {Sound().play('back');closeIf('cleanup');},

    showLogs() {Sound().play('open');O().openLogs();},
    logsClose() {Sound().play('back');closeIf('logs');},

    confirmOk() {Sound().play('select');O().resolveConfirm(true);},
    confirmCancel() {Sound().play('back');O().resolveConfirm(false);},

    // ---------- Home / Library / Store ----------

    addLocal() {return this.addLocalFlow();},

    async refreshLibrary(opts = {}) {
      const App0 = App();
      try {
        const res = await xbox().library.refresh();
        if (res && res.ok && res.library) {
          App0.setLibrary(res.library, { force: true });
          if (!opts.silent) {
            Sound().play('select');
            App0.toast(T("Библиотека обновлена"), 'success', T`Всего игр: ${res.library.games.length} · установлено: ${res.library.counts.installed}`);
          }
          return res.library;
        }
        if (!opts.silent) throw new Error(res && res.error || T("Не удалось обновить библиотеку"));
      } catch (err) {
        if (!opts.silent) App0.actionError(err, T("Не удалось обновить библиотеку"));
      }
      return null;
    },

    async heroPrimary(id) {
      const g = requireGame(id);
      if (!g) return;
      if (await this.resumeRunning(g.id)) return;
      return this.launchGame(g.id);
    },

    heroDetails(id) {return this.openDetails(id);},

    heroAppearance(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return;
      Sound().play('open');
      O().open('appearance', { gameId: g.id }, 'ap-cover');
      void App0;
    },

    appearanceClose() {Sound().play('back');closeIf('appearance');},

    // Shared helpers for tile covers (2:3) and Home screen covers (16:9) so Details and the Appearance dialog
    // behave identically: pick -> normalize in the renderer -> save through IPC -> rerender open layers.
    async _pickTileCover(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return null;
      let res;
      try {res = await xbox().library.pickCover();}
      catch (err) {App0.actionError(err, T("Не удалось открыть изображение"));return null;}
      if (!res || res.canceled) return null;
      if (!res.ok || !res.dataUrl) {
        Sound().play('error');
        App0.toast(res && res.error || T("Не удалось загрузить обложку"), 'error');
        return null;
      }
      let cover = '';
      try {cover = await XB.normalizeCover(res.dataUrl);}
      catch (err) {
        Sound().play('error');
        App0.toast(err && err.message || T("Не удалось обработать изображение"), 'error');
        return null;
      }
      let out;
      try {out = await xbox().library.setCover(g.id, cover);}
      catch (err) {out = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!out || !out.ok) {
        Sound().play('error');
        App0.toast(out && (out.error || out.message) || T("Не удалось сохранить обложку"), 'error');
        return null;
      }
      if (out.config) App0.setConfig(out.config, { force: true });
      if (out.library) App0.setLibrary(out.library, { force: true });
      Sound().play('select');
      App0.toast(T`Обложка плитки для «${g.title}» сохранена`, 'success');
      return g;
    },

    async _clearTileCover(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return null;
      let out;
      try {out = await xbox().library.setCover(g.id, '');}
      catch (err) {out = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!out || !out.ok) {
        Sound().play('error');
        App0.toast(out && (out.error || out.message) || T("Не удалось убрать обложку"), 'error');
        return null;
      }
      if (out.config) App0.setConfig(out.config, { force: true });
      if (out.library) App0.setLibrary(out.library, { force: true });
      Sound().play('back');
      App0.toast(T`Обложка плитки для «${g.title}» убрана`, 'info', T("Игра снова показывается с инициалами"));
      return g;
    },

    async _pickHeroCover(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return null;
      let res;
      try {res = await xbox().library.pickHero();}
      catch (err) {App0.actionError(err, T("Не удалось открыть изображение"));return null;}
      if (!res || res.canceled) return null;
      if (!res.ok || !res.dataUrl) {
        Sound().play('error');
        App0.toast(res && res.error || T("Не удалось загрузить изображение"), 'error');
        return null;
      }
      let wide = '';
      try {wide = await XB.normalizeHero(res.dataUrl);}
      catch (err) {
        Sound().play('error');
        App0.toast(err && err.message || T("Не удалось обработать изображение"), 'error');
        return null;
      }
      let out;
      try {out = await xbox().library.setHero(g.id, wide);}
      catch (err) {out = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!out || !out.ok) {
        Sound().play('error');
        App0.toast(out && (out.error || out.message) || T("Не удалось сохранить обложку главного экрана"), 'error');
        return null;
      }
      if (out.config) App0.setConfig(out.config, { force: true });
      if (out.library) App0.setLibrary(out.library, { force: true });
      Sound().play('select');
      App0.toast(T`Обложка главного экрана для «${g.title}» сохранена`, 'success');
      return g;
    },

    async _clearHeroCover(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return null;
      let out;
      try {out = await xbox().library.setHero(g.id, '');}
      catch (err) {out = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!out || !out.ok) {
        Sound().play('error');
        App0.toast(out && (out.error || out.message) || T("Не удалось убрать обложку главного экрана"), 'error');
        return null;
      }
      if (out.config) App0.setConfig(out.config, { force: true });
      if (out.library) App0.setLibrary(out.library, { force: true });
      Sound().play('back');
      App0.toast(T`Обложка главного экрана для «${g.title}» убрана`, 'info', T("Главный экран снова использует обложку плитки или фон профиля"));
      return g;
    },

    _refreshCoverLayers(kind, focusPrefix) {
      const O0 = O();
      const key = kind === 'cover' ? `${focusPrefix}-cover` : `${focusPrefix}-hero`;
      if (O0.has('details')) O0.rerender('details', key);
      if (O0.has('appearance')) O0.rerender('appearance', key);
      const App0 = App();
      if (App0.S.tab === 'home') App0.updateGameBg();
    },

    async detCover(id) {
      const g = await this._pickTileCover(id);
      if (g) this._refreshCoverLayers('cover', 'det');
    },

    async detClearCover(id) {
      const g = await this._clearTileCover(id);
      if (g) this._refreshCoverLayers('cover', 'det');
    },

    async detHero(id) {
      const g = await this._pickHeroCover(id);
      if (g) this._refreshCoverLayers('hero', 'det');
    },

    async detClearHero(id) {
      const g = await this._clearHeroCover(id);
      if (g) this._refreshCoverLayers('hero', 'det');
    },

    async apCover(id) {
      const g = await this._pickTileCover(id);
      if (g) this._refreshCoverLayers('cover', 'ap');
    },

    async apClearCover(id) {
      const g = await this._clearTileCover(id);
      if (g) this._refreshCoverLayers('cover', 'ap');
    },

    async apHero(id) {
      const g = await this._pickHeroCover(id);
      if (g) this._refreshCoverLayers('hero', 'ap');
    },

    async apClearHero(id) {
      const g = await this._clearHeroCover(id);
      if (g) this._refreshCoverLayers('hero', 'ap');
    },

    tilePrimary(id) {
      const g = requireGame(id);
      if (!g) return;
      return this.launchGame(g.id);
    },

    cardPrimary(id) {return this.tilePrimary(id);},

    libFilter(f) {
      const App0 = App();
      const key = String(f || 'all');
      if (!App0.LIB_FILTERS.some((x) => x[0] === key)) return;
      App0.S.libraryFilter = key;
      Sound().play('select');
      App0.refreshBase();
      App0.focusBase(`lib-filter-${key}`);
    },

    libToggleFav(id) {return this.detFav(id);},

    // ---------- Search ----------

    searchFocus(_arg, _el, source) {
      // PC keyboard users just type (App.onRawKey captures characters); gamepad / mouse users get the
      // on-screen keyboard, since a controller has no text keys of its own.
      if (source === 'key') return;
      const App0 = App();
      Sound().play('open');
      O().openKeyboard({
        title: T("Поиск игр"),
        subtitle: T("Введите название, источник или ключевое слово. Можно печатать и на клавиатуре ПК."),
        placeholder: T("Например: название игры…"),
        value: App0.S.searchQuery || '',
        maxLength: 48,
        lang: /[а-яё]/i.test(App0.S.searchQuery || '') ? 'ru' : 'ru',
        onDone: (value) => {
          App0.S.searchQuery = String(value || '').trim().slice(0, 48);
          App0.renderSearchLive();
          if (App0.S.tab === 'search') App0.focusBase('search-field');
          if (App0.S.searchQuery) Sound().play('select');
        },
        onCancel: () => {if (App0.S.tab === 'search') App0.focusBase('search-field');}
      });
    },

    searchSuggest(word) {
      const App0 = App();
      const view = document.getElementById('view');
      if (!view || App0.S.tab !== 'search') return;
      App0.S.searchQuery = String(word || '');
      Sound().play('select');
      XB.Views.updateSearchLive(view);
      App0.wireFallbacks(view);
      const first = view.querySelector('#search-results [data-focus^="gcard-"]');
      if (first) XB.Focus.focusEl(first, { sound: false, scroll: true });else
      {
        const field = view.querySelector('[data-focus="search-field"]');
        if (field) XB.Focus.focusEl(field, { sound: false, scroll: true });
      }
    },

    searchWeb() {
      const q = String(App().S.searchQuery || '').trim();
      if (!q) {Sound().play('error');App().toast(T("Сначала введите поисковый запрос"), 'info');return;}
      return this.openUrl(`https://apps.microsoft.com/search?query=${encodeURIComponent(q)}`);
    },

    // ---------- Game details ----------

    openDetails(id) {
      const App0 = App();
      const g = App0.game(id);
      if (!g) {App0.toast(T("Игра не найдена в библиотеке"), 'error');return;}
      Sound().play('open');
      const s = App0.S.session || {};
      O().open('details', { gameId: g.id, returnToRunning: Boolean(s.phase === 'running' && s.gameId === g.id) }, 'det-play');
    },

    detClose() {Sound().play('back');closeIf('details');},

    async detPlay(id) {
      const g = App().game(id);
      if (!g) return;
      closeIf('details');
      if (await this.resumeRunning(g.id)) return;
      return this.launchGame(id);
    },

    /** "Вернуться в игру": the launcher steps aside and the running game gets focus again. */
    async resumeRunning(id) {
      const App0 = App();
      const s = App0.S.session || {};
      if (s.phase !== 'running' || s.gameId !== id) return false;
      const api = xbox().ingame;
      if (!api || typeof api.resume !== 'function') return false;
      let res;
      try {res = await api.resume();} catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!res || !res.ok) return false;
      Sound().play('select');
      closeIf('guide');closeIf('cc');
      if (!res.focused) App0.toast(T("Окно игры не удалось вывести на передний план"), 'warn', T("Переключитесь на игру через Alt+Tab"));
      return true;
    },

    async detPin(id) {
      const g = requireGame(id);
      if (!g) return;
      const res = await xbox().profile.togglePin(g.id);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось изменить закреплённые игры"));
      if (res.config) App().setConfig(res.config, { force: true });
      Sound().play('select');
      App().toast(res.pinned ? T`«${g.title}» закреплена на главной` : T`«${g.title}» убрана с главной`, 'success');
    },

    async detFav(id) {
      const g = requireGame(id);
      if (!g) return;
      const res = await xbox().profile.toggleFavorite(g.id);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось изменить избранное"));
      if (res.config) App().setConfig(res.config, { force: true });
      Sound().play('select');
      App().toast(res.favorite ? T`«${g.title}» в избранном` : T`«${g.title}» убрана из избранного`, 'success');
    },

    async detMusic(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return;
      let out;
      try {out = await xbox().library.pickMusic(g.id);}
      catch (err) {out = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!out || out.canceled) return;
      if (!out.ok) {
        Sound().play('error');
        App0.toast(out && out.error || T("Не удалось добавить фоновую музыку"), 'error');
        return;
      }
      if (out.config) App0.setConfig(out.config, { force: true });
      if (out.library) App0.setLibrary(out.library, { force: true });
      Sound().play('select');
      App0.toast(T`Фоновая музыка для «${g.title}» добавлена`, 'success', T("Она зазвучит в главном меню, когда выбрана эта игра"));
      if (O().has('details')) O().rerender('details', 'det-music');
      if (XB.Music) XB.Music.sync();
    },

    async detClearMusic(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return;
      let out;
      try {out = await xbox().library.clearMusic(g.id);}
      catch (err) {out = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!out || !out.ok) {
        Sound().play('error');
        App0.toast(out && out.error || T("Не удалось убрать фоновую музыку"), 'error');
        return;
      }
      if (out.config) App0.setConfig(out.config, { force: true });
      if (out.library) App0.setLibrary(out.library, { force: true });
      Sound().play('back');
      App0.toast(T`Фоновая музыка для «${g.title}» убрана`, 'info');
      if (O().has('details')) O().rerender('details', 'det-music');
      if (XB.Music) XB.Music.sync();
    },

    async detDs4(id) {
      const g = requireGame(id);
      if (!g) return;
      const next = !g.useDs4Windows;
      const res = await xbox().library.setDs4(g.id, next);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось изменить настройку"));
      if (res.config) App().setConfig(res.config, { force: true });
      if (res.library) App().setLibrary(res.library, { force: true });
      if (O().has('details')) O().rerender('details', 'det-ds4');
      Sound().play('toggle');
      App().toast(next ? T`Встроенный DS4 для «${g.title}»: включён` : T`Встроенный DS4 для «${g.title}»: выключен`, 'info', next ? T("Игра получит виртуальный XInput-геймпад. После выхода встроенный DS4 выключится, а геймпад переподключится без него") : '');
    },

    async detHide(id) {
      const g = requireGame(id);
      if (!g) return;
      const hide = !g.hidden;
      const res = await xbox().library.setHidden(g.id, hide);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось изменить библиотеку"));
      if (res.config) App().setConfig(res.config, { force: true });
      if (res.library) App().setLibrary(res.library, { force: true });
      if (O().has('details')) {
        if (hide) closeIf('details');else
        O().rerender('details', 'det-hide');
      }
      Sound().play(hide ? 'back' : 'select');
      App().toast(hide ? T`«${g.title}» скрыта из вашей библиотеки` : T`«${g.title}» снова в вашей библиотеке`, 'success', hide ? T("Вернуть её можно в «Библиотека» → «Скрытые»") : '');
    },

    async detRemove(id) {
      const g = requireGame(id);
      if (!g) return;
      const ok = await O().confirm({
        title: T("Удалить игру из библиотеки?"),
        message: T`Локальная игра «${g.title}» будет удалена из библиотеки X-GAME, а также из закреплённых и избранного. Файлы на диске не затрагиваются.`,
        confirmLabel: T("Удалить из библиотеки"),
        cancelLabel: T("Отмена"),
        danger: true
      });
      if (!ok) return;
      const res = await xbox().library.removeLocal(g.id);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось удалить игру"));
      if (res.config) App().setConfig(res.config, { force: true });
      if (res.library) App().setLibrary(res.library, { force: true });
      closeIf('details');
      Sound().play('back');
      App().toast(T`«${g.title}» удалена из библиотеки`, 'success');
    },

    // ---------- Launch session ----------

    async launchGame(id) {
      const App0 = App();
      const g = requireGame(id);
      if (!g) return;
      const session = App0.S.session || { phase: 'idle' };
      const busy = session.phase && session.phase !== 'idle' && session.phase !== 'exited';
      if (busy && !(session.phase === 'running' && session.gameId === g.id)) {
        Sound().play('error');
        App0.toast(T("Дождитесь завершения текущей игровой сессии"), 'warn', session.title ? T`Сейчас: «${session.title}»` : '');
        return;
      }
      closeIf('details');closeIf('guide');closeIf('cc');
      if (O().has('launch')) O().close('launch');
      Sound().play('launch');
      const steps = {
        cleanup: { status: 'pending', detail: '' },
        launchers: { status: 'pending', detail: '' },
        ds4: { status: 'pending', detail: '' },
        launch: { status: 'pending', detail: '' }
      };
      const params = {
        gameId: g.id, game: Object.assign({}, g), phase: 'preparing', steps, warnings: [],
        cancelling: false, failed: null, startedAt: Date.now()
      };
      O().open('launch', params, null);

      let res;
      try {
        res = await xbox().game.launch(g.id);
      } catch (err) {
        res = { ok: false, code: 'LAUNCH_FAILED', message: err && err.message ? err.message : String(err) };
      }
      const inst = O().instance('launch');
      const same = Boolean(inst && inst.params.gameId === g.id);
      if (res && res.ok) {
        if (res.alreadyRunning) {
          if (same && !inst.params.failed) O().close('launch');
          App0.toast(res.message || T("Игра уже запущена"), 'info', T("Окно игры выведено на передний план"));
          return;
        }
        // Session is running (or still being prepared); session:state / session:progress events drive the overlay.
        if (same && inst.params.phase === 'running' && App0.S.config.settings.gameMode.minimizeOnGameLaunch !== false) {
          O().close('launch');
        }
        return;
      }
      const message = res && (res.message || res.error) || T("Не удалось запустить игру");
      // If the main process already emitted the failed summary, the overlay is showing the error.
      if (same) {
        if (inst.params.failed) return;
        inst.params.failed = message;
        inst.params.phase = 'failed';
        inst.params.steps.launch = { status: 'failed', detail: message };
        Sound().play('error');
        O().rerender('launch', 'launch-close');
      } else if (App0.S.session && App0.S.session.phase === 'idle' && App0.handledSummaryAt && Date.now() - App0.handledSummaryAt < 4000) {


        // Overlay was already closed by the failed summary handler; the toast was shown there.
      } else {Sound().play('error');App0.toast(T`Не удалось запустить «${g.title}»`, 'error', message);
      }
    },

    async cancelLaunch() {
      const App0 = App();
      const inst = O().instance('launch');
      if (!inst) return;
      if (inst.params.cancelling || inst.params.failed || inst.params.phase === 'running' || inst.params.phase === 'restoring') return;
      inst.params.cancelling = true;
      Sound().play('back');
      O().rerender('launch');
      let res;
      try {res = await xbox().game.stop();} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        if (res && res.code === 'NO_SESSION') {
          const s = App0.S.session || {};
          if (!s.phase || s.phase === 'idle') closeIf('launch');
          return;
        }
        const cur = O().instance('launch');
        if (cur) {cur.params.cancelling = false;O().rerender('launch', 'launch-cancel');}
        App0.toast(res && res.error || T("Не удалось отменить запуск"), 'error');
      }
    },

    async launchStop() {
      const App0 = App();
      const inst = O().instance('launch');
      if (!inst) return;
      if (inst.params.stopping) return;
      inst.params.stopping = true;
      let res;
      try {res = await xbox().game.stop();} catch (err) {res = { ok: false, error: err.message };}
      const cur = O().instance('launch');
      if (cur) cur.params.stopping = false;
      if (res && res.ok) {
        if (cur) {cur.params.phase = 'restoring';O().rerender('launch');}
        return;
      }
      if (res && res.code === 'NO_SESSION') {closeIf('launch');return;}
      Sound().play('error');
      App0.toast(res && res.error || T("Не удалось остановить игру"), 'error');
    },

    launchCancel() {return this.cancelLaunch();},

    launchClose() {
      Sound().play('select');
      closeIf('launch');
      App().renderHints();
    },

    async stopGame() {
      const App0 = App();
      const session = App0.S.session || { phase: 'idle' };
      if (!session.phase || session.phase === 'idle' || session.phase === 'exited') {
        Sound().play('error');
        App0.toast(T("Сейчас нет активной игровой сессии"), 'info');
        return;
      }
      const ok = await O().confirm({
        title: T("Закрыть игру?"),
        message: T`Игра «${session.title || T("Игра")}» будет закрыта вместе со всеми дочерними процессами. Helper-процессы лаунчеров будут возобновлены, а временно запущенные лаунчеры — закрыты. Несохранённый прогресс может быть потерян.`,
        confirmLabel: T("Закрыть игру"),
        cancelLabel: T("Отмена"),
        danger: true
      });
      if (!ok) return;
      Sound().play('back');
      let res;
      try {res = await xbox().game.stop();} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        if (res && res.code === 'NO_SESSION') return;
        App0.toast(res && res.error || T("Не удалось закрыть игру"), 'error');
      }
    },

    // ---------- Cleanup / logs helpers shared with settings ----------

    openVkTest() {
      Sound().play('open');
      O().openKeyboard({
        title: T("Проверка ввода текста"),
        subtitle: T("Введите любой текст с геймпада (виртуальная клавиатура) или с клавиатуры ПК. Tab — сменить язык, Enter — готово."),
        placeholder: T("Например: Привет, игрок!"),
        value: '',
        maxLength: 40,
        onDone: (value) => {
          const v = String(value || '').trim();
          if (v) App().toast(T("Ввод работает!"), 'success', T`Вы ввели: «${v}»`);else
          App().toast(T("Поле пустое — но клавиатура работает"), 'info');
          if (App().S.tab === 'settings') App().focusBase('set-ds4-vk');
        },
        onCancel: () => {
          if (App().S.tab === 'settings') App().focusBase('set-ds4-vk');
        }
      });
    },

    async ds4Restart() {
      try {
        const res = await xbox().ds4.restart();
        if (res && res.ds4) App().setDs4Base(res.ds4);
        Sound().play('toggle');
        App().toast(T("HID-мост DualShock 4 перезапущен"), 'success', res && res.ds4 && res.ds4.connected ? T("Геймпад подключён") : T("Ожидаем подключение геймпада по USB или Bluetooth"));
        if (O().has('cc')) O().rerender('cc');
        if (App().S.tab === 'settings' && O().top() && O().top().id === 'base') App().refreshBase();
      } catch (err) {
        App().actionError(err, T("Не удалось перезапустить HID-мост"));
      }
    }
  };

  XB.Actions = Object.assign(XB.Actions || {}, Actions);
})();