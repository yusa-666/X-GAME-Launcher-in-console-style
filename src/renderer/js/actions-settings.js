/* X-GAME — actions (part 3): settings, appearance, system, power and external links. */
(function () {
  const XB = window.XB = window.XB || {};
  const App = () => XB.App;
  const O = () => XB.Overlays;
  const Sound = () => XB.Sound || XB.sound;
  const xbox = () => window.xbox;

  function closeIf(id) {
    if (XB.Overlays.has(id)) XB.Overlays.close(id);
  }

  function yieldLauncher(delayMs) {
    setTimeout(() => {
      try {window.xbox.window.minimize();} catch {/* ignore */}
    }, delayMs);
  }

  const SettingsActions = {
    settingsCat(id) {
      const App0 = App();
      const key = String(id || '');
      if (!App0.SETTINGS_CATS.some((c) => c.id === key)) return;
      App0.S.settingsTab = key;
      App0.S.settingsView = 'detail';
      App0.S.settingsSub = 0;
      Sound().play('select');
      App0.refreshBase();
      const view = document.getElementById('view');
      if (view) view.scrollTop = 0;
      App0.focusBase('set-sub-0');
    },

    settingsSub(i) {
      const App0 = App();
      const idx = Math.max(0, parseInt(i, 10) || 0);
      App0.S.settingsSub = idx;
      Sound().play('select');
      App0.refreshBase();
      App0.focusBase(`set-sub-${idx}`);
    },

    async setLanguage(id) {
      const App0 = App();
      const next = id === 'ru' ? 'ru' : 'en';
      const cur = (App0.S.config && App0.S.config.settings.interface.language) === 'ru' ? 'ru' : 'en';
      if (cur === next) return;
      try {
        await this.updateSettings('interface', { language: next });
      } catch (err) {
        Sound().play('error');
        App0.toast((err && err.message) || T("Не удалось сохранить настройку"), 'error');
        return;
      }
      Sound().play('select');
      try { localStorage.setItem('xpc.lang', next); } catch { /* ignore */ }
      if (XB.I18n) XB.I18n.setLang(next, { notify: false });
      location.reload();
    },

    async updateSettings(section, values) {
      const App0 = App();
      const res = await xbox().settings.update(section, values);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось сохранить настройку"));
      if (res.config) App0.setConfig(res.config, { force: true });
      return res.config;
    },

    async toggleSetting(path) {
      const App0 = App();
      const parts = String(path || '').split('.');
      const section = parts[0];
      const key = parts[1];
      const sec = App0.S.config.settings[section];
      if (!sec || !(key in sec)) return;
      if (section === 'interface' && key === 'fullscreen' && App0.S.app && App0.S.app.windowed) {
        Sound().play('error');
        App0.toast(T("Недоступно в оконном режиме"), 'warn', T("Лаунчер запущен с параметром XBOX_LAUNCHER_WINDOWED=1 или --windowed"));
        return;
      }
      if (section === 'system' && key === 'blockGameBar') {
        const next = !(sec[key] !== false);
        let res;
        try {res = await xbox().system.setGameBarGuard(next);} catch (err) {res = { ok: false, error: err.message };}
        if (res && res.config) App0.setConfig(res.config, { force: true });
        App0.refreshBase();
        App0.focusBase('set-sys-gamebar');
        if (!res || !res.ok) {
          Sound().play('error');
          App0.toast(T`Не удалось изменить защиту от Game Bar${res && res.error ? `: ${res.error}` : ''}`, 'error', T("Проверьте права пользователя и доступность reg.exe"));
          return;
        }
        Sound().play('toggle');
        if (next) {
          App0.toast(T("Защита от Game Bar включена"), 'success', res.guard && res.guard.skipped ? T("Тестовый режим: реестр не изменялся (XBOX_SYSTEM_TWEAKS_OFF=1)") : T("На время работы лаунчера Game Bar и Game DVR отключены; исходные значения восстановятся при выходе"));
        } else {
          App0.toast(T("Защита от Game Bar выключена"), 'info', res.guard && res.guard.skipped ? T("Тестовый режим: реестр не изменялся (XBOX_SYSTEM_TWEAKS_OFF=1)") : T("Исходные параметры Game Bar восстановлены"));
        }
        return;
      }
      if (section === 'system') return;
      const upd = await this.updateSettings(section, { [key]: !sec[key] });
      if (section === 'interface' && XB.Ambient) XB.Ambient.apply();
      Sound().play('toggle');
      void upd;
    },

    async setAmbient(id) {
      const App0 = App();
      const next = String(id || 'off');
      const list = XB.Ambient && XB.Ambient.LIST || [];
      if (!list.some((a) => a.id === next)) return;
      const prof = App0.activeProfile();
      if (!prof) return;
      if (XB.Ambient && XB.Ambient.currentId() === next) return;
      try {
        const res = await xbox().profile.update(prof.id, { animatedBackground: next });
        if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось сохранить фон"));
        if (res.config) App0.setConfig(res.config, { force: true });
      } catch (err) {
        Sound().play('error');
        App0.toast(err.message || T("Не удалось сохранить фон"), 'error');
        return;
      }
      if (XB.Ambient) XB.Ambient.apply();
      Sound().play('toggle');
      App0.refreshBase();
      App0.focusBase(`set-amb-${next}`);
      if (next !== 'off' && App0.S.config.settings.interface.reduceMotion) {
        App0.toast(T("Анимированный фон выбран"), 'info', T("Он появится после выключения параметра «Уменьшить анимацию»"));
      }
    },

    async setAggressiveness(mode) {
      const App0 = App();
      const next = String(mode || 'safe');
      const gm = App0.S.config.settings.gameMode;
      if (!['safe', 'aggressive', 'off'].includes(next) || gm.aggressiveness === next) return;
      if (next === 'aggressive') {
        const ok = await O().confirm({
          title: T("Максимальный режим очистки"),
          message: T("Максимальный режим закрывает почти все пользовательские приложения, кроме системных служб, сети и звука, VPN-клиентов, Проводника, DS4Windows и самого лаунчера. Несохранённые данные в открытых программах могут быть потеряны. Включить максимальный режим?"),
          confirmLabel: T("Включить максимальный"),
          cancelLabel: T("Оставить безопасный"),
          danger: true
        });
        if (!ok) return;
      }
      await this.updateSettings('gameMode', { aggressiveness: next });
      Sound().play('toggle');
      App0.focusBase(`set-gm-agg-${next}`);
      if (next === 'off') App0.toast(T("Очистка фоновых процессов отключена"), 'info', T("Ручная очистка в центре управления по-прежнему доступна"));else
      if (next === 'aggressive') App0.toast(T("Включён максимальный режим очистки"), 'warn', T("Будьте осторожны: закрываются почти все пользовательские приложения"));else
      App0.toast(T("Включён безопасный режим очистки"), 'success', T("Закрываются только известные лишние приложения и ваш список процессов"));
    },

    async removeKill(name) {
      const App0 = App();
      const gm = App0.S.config.settings.gameMode;
      const target = String(name || '');
      const list = (gm.extraKillList || []).filter((x) => x !== target);
      if (list.length === (gm.extraKillList || []).length) return;
      await this.updateSettings('gameMode', { extraKillList: list });
      Sound().play('back');
      if (App0.S.tab === 'settings') App0.focusBase('set-kill-add');
      App0.toast(T`«${target}» убран из списка очистки`, 'info');
    },

    addKill() {
      const App0 = App();
      const self = this;
      Sound().play('open');
      O().openKeyboard({
        title: T("Процесс для закрытия"),
        subtitle: T("Имя исполняемого файла латиницей, например chrome.exe. Можно вводить без .exe — лаунчер добавит его сам."),
        placeholder: 'chrome.exe',
        value: '',
        maxLength: 64,
        lang: 'en',
        onDone: async (value) => {
          let name = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
          const backToAdd = () => {if (App().S.tab === 'settings' && O().top() && O().top().id === 'base') App().focusBase('set-kill-add');};
          if (!name) {Sound().play('error');backToAdd();return;}
          if (!/^[a-z0-9._-]+$/i.test(name)) {
            Sound().play('error');
            App().toast(T("Недопустимое имя процесса"), 'error', T("Используйте латиницу, цифры, точку, дефис или подчёркивание — например, chrome.exe"));
            backToAdd();
            return;
          }
          if (!name.endsWith('.exe')) name += '.exe';
          const list = (App().S.config.settings.gameMode.extraKillList || []).slice();
          if (list.includes(name)) {
            Sound().play('error');
            App().toast(T`«${name}» уже в списке`, 'info');
            backToAdd();
            return;
          }
          try {
            await self.updateSettings('gameMode', { extraKillList: [...list, name] });
            Sound().play('select');
            App().toast(T`«${name}» добавлен в список очистки`, 'success', T("Будет закрываться в безопасном и максимальном режимах"));
          } catch (err) {
            App().actionError(err, T("Не удалось добавить процесс"));
          }
          App0.focusBase('set-kill-add');
        },
        onCancel: () => {
          if (App().S.tab === 'settings' && O().top() && O().top().id === 'base') App().focusBase('set-kill-add');
        }
      });
    },

    async cycleSetting(path) {
      const App0 = App();
      const presets = { 'ds4.waitMs': [1500, 2500, 2800, 4000, 5000] };
      const list = presets[String(path || '')];
      if (!list) return;
      const parts = String(path).split('.');
      const cur = Number(App0.S.config.settings[parts[0]][parts[1]]) || 0;
      const next = list.find((v) => v > cur);
      const value = next === undefined ? list[0] : next;
      await this.updateSettings(parts[0], { [parts[1]]: value });
      Sound().play('toggle');
      App0.focusBase('set-ds4-wait');
      App0.toast(T`Ожидание DS4Windows: ${value} мс`, 'info');
    },

    async ds4Restart() {
      // Alias so that settings actions share the implementation from actions.js.
      return XB.Actions.ds4Restart.call(XB.Actions);
    },

    async pickDs4Path() {
      const App0 = App();
      let res;
      try {res = await xbox().system.pickDs4Path();} catch (err) {App0.actionError(err, T("Не удалось открыть диалог"));return;}
      if (!res || res.canceled) return;
      if (!res.ok) throw new Error(res.error || T("Не удалось указать путь к DS4Windows"));
      if (res.config) App0.setConfig(res.config, { force: true });
      App0.S.ds4Windows = Object.assign({}, App0.S.ds4Windows || {}, {
        configuredPath: res.path,
        detectedPath: App0.S.ds4Windows && App0.S.ds4Windows.detectedPath || res.path
      });
      App0.refreshBase();
      App0.focusBase('set-ds4-path');
      Sound().play('select');
      App0.toast(T("Путь к DS4Windows сохранён"), 'success', res.path);
    },

    async setBg(id) {
      const App0 = App();
      const p = App0.activeProfile();
      const bg = String(id || '');
      if (!App0.BACKGROUNDS.some((b) => b.id === bg)) return;
      const res = await xbox().profile.update(p.id, { background: bg, backgroundDataUrl: '' });
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось сменить фон"));
      if (res.config) App0.setConfig(res.config, { force: true });
      Sound().play('toggle');
      if (O().has('cc')) O().rerender('cc', 'cc-bg');
      if (App0.S.tab === 'settings') App0.focusBase(`set-bg-${bg}`);
    },

    async setBgCustom() {
      const App0 = App();
      const p = App0.activeProfile();
      let res;
      try {res = await xbox().profile.pickBackground();}
      catch (err) {App0.actionError(err, T("Не удалось открыть изображение"));return;}
      if (!res || res.canceled) return;
      if (!res.ok || !res.dataUrl) {
        Sound().play('error');
        App0.toast(res && res.error || T("Не удалось загрузить изображение"), 'error');
        return;
      }
      let wide = '';
      try {wide = await XB.normalizeHero(res.dataUrl);}
      catch (err) {
        Sound().play('error');
        App0.toast(err && err.message || T("Не удалось обработать изображение"), 'error');
        return;
      }
      let upd;
      try {upd = await xbox().profile.update(p.id, { backgroundDataUrl: wide });}
      catch (err) {upd = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!upd || !upd.ok) {
        Sound().play('error');
        App0.toast(upd && (upd.error || upd.message) || T("Не удалось сохранить фон"), 'error');
        return;
      }
      if (upd.config) App0.setConfig(upd.config, { force: true });
      Sound().play('select');
      if (O().has('cc')) O().rerender('cc', 'cc-bg');
      App0.refreshBase();
      if (App0.S.tab === 'settings') App0.focusBase('set-bg-custom');
      App0.toast(T("Фон главного экрана сохранён"), 'success', T("Своя обложка 16:9 хранится в профиле"));
    },

    async setBgClear() {
      const App0 = App();
      const p = App0.activeProfile();
      let res;
      try {res = await xbox().profile.update(p.id, { backgroundDataUrl: '' });}
      catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(res && (res.error || res.message) || T("Не удалось убрать свою обложку"), 'error');
        return;
      }
      if (res.config) App0.setConfig(res.config, { force: true });
      Sound().play('back');
      if (O().has('cc')) O().rerender('cc', 'cc-bg');
      App0.refreshBase();
      if (App0.S.tab === 'settings') App0.focusBase('set-bg-custom');
      App0.toast(T("Своя обложка убрана"), 'info', T("Снова используется выбранный фон профиля"));
    },

    async setAccent(color) {
      const App0 = App();
      const p = App0.activeProfile();
      const c = String(color || '');
      if (!/^#[0-9a-fA-F]{6}$/.test(c)) return;
      const res = await xbox().profile.update(p.id, { accent: c });
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось изменить акцентный цвет"));
      if (res.config) App0.setConfig(res.config, { force: true });
      Sound().play('toggle');
      const idx = (XB.avatars.ACCENTS || []).findIndex((x) => x.toLowerCase() === c.toLowerCase());
      if (App0.S.tab === 'settings' && idx >= 0) App0.focusBase(`set-accent-${idx}`);
    },

    async toggleAutostart() {
      const App0 = App();
      const next = !(App0.S.autostart || App0.S.config.settings.system && App0.S.config.settings.system.autostart);
      let res;
      try {res = await xbox().system.setAutostart(next);} catch (err) {res = { ok: false, error: err.message };}
      App0.refreshBase();
      App0.focusBase('set-sys-autostart');
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(T`Не удалось изменить автозапуск${res && res.error ? `: ${res.error}` : ''}`, 'error');
        return;
      }
      App0.S.autostart = Boolean(res.enabled);
      App0.refreshBase();
      App0.focusBase('set-sys-autostart');
      Sound().play('toggle');
      App0.toast(res.enabled ? T("Автозапуск включён") : T("Автозапуск выключен"), 'success', res.enabled ? T("X-GAME будет запускаться при входе в Windows") : T("Запись автозапуска удалена из реестра пользователя"));
    },

    toggleShell() {
      const shell = App().S.shell || {};
      return this.applyShell(!shell.active);
    },

    shellRestore() {
      const shell = App().S.shell || {};
      if (!shell.active) return this.goDesktop();
      return this.applyShell(false, { viaRestore: true });
    },

    async applyShell(enabled, opts = {}) {
      const App0 = App();
      const want = Boolean(enabled);
      const shell = App0.S.shell || {};
      if (want === Boolean(shell.active)) {
        App0.toast(want ? T("Режим оболочки уже включён") : T("Рабочий стол уже используется"), 'info', want ? T("Лаунчер уже заменяет рабочий стол.") : T`Текущая оболочка: ${shell.currentShell || 'explorer.exe'}`);
        return;
      }
      const ok = await O().confirm(want ? {
        title: T("Включить режим оболочки?"),
        message: T("X-GAME немедленно станет оболочкой Windows вместо Проводника: рабочий стол, панель задач и explorer.exe будут закрыты, а лаунчер развернётся на весь экран без возможности обычного выхода. Текущее значение оболочки сохраняется в резервную копию; после перезагрузки Windows снова запустит лаунчер как оболочку. Вернуть рабочий стол можно кнопкой «Восстановить рабочий стол» в меню Guide или настройках либо скриптом tools\\Restore-Explorer.ps1."),
        confirmLabel: T("Включить оболочку"),
        cancelLabel: T("Отмена"),
        danger: true
      } : {
        title: T("Восстановить рабочий стол?"),
        message: T("Оболочкой Windows снова станет explorer.exe (Проводник). Лаунчер немедленно вернёт рабочий стол и панель задач, а сам свернётся; после перезагрузки Windows запустит обычный рабочий стол. Лаунчер можно будет запускать как обычное приложение."),
        confirmLabel: T("Вернуть рабочий стол"),
        cancelLabel: T("Отмена")
      });
      if (!ok) return;
      let res;
      try {res = await xbox().system.setShellMode(want);} catch (err) {res = { ok: false, error: err.message };}
      if (res && res.shell) App0.S.shell = res.shell;
      App0.refreshSystem();
      const simulated = Boolean(res && res.simulated || res && res.shell && res.shell.simulated);
      if (res && res.shell) {
        if (O().has('guide')) O().rerender('guide');
        if (O().has('cc')) O().rerender('cc');
      }
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(T`Не удалось ${want ? T("включить режим оболочки") : T("восстановить рабочий стол")}${res && res.error ? `: ${res.error}` : ''}`, 'error');
        App0.refreshBase();
        App0.focusBase('set-sys-shell');
        return;
      }
      Sound().play('select');
      if (!want) {closeIf('guide');closeIf('cc');}
      App0.refreshBase();
      if (App0.S.tab === 'settings') App0.focusBase(opts.viaRestore ? 'set-sys-restore' : 'set-sys-shell');
      if (want) {
        if (simulated) {
          App0.toast(T("Тестовый режим: режим оболочки включён (симуляция)"), 'info', T("Реестр, explorer.exe и окно не изменяются (XBOX_SYSTEM_TWEAKS_OFF=1)"));
        } else {
          App0.toast(T("Режим оболочки включён"), 'success', T("Проводник закрыт — лаунчер работает как оболочка Windows. Вернуть рабочий стол: «Восстановить рабочий стол» в меню Guide или настройках."));
        }
      } else if (simulated) {
        App0.toast(T("Тестовый режим: рабочий стол восстановлен (симуляция)"), 'info', T("Реестр, explorer.exe и окно не изменяются (XBOX_SYSTEM_TWEAKS_OFF=1)"));
      } else {
        const exp = res.explorer && typeof res.explorer === 'object' ? res.explorer : null;
        if (exp && exp.ok === false) {
          Sound().play('error');
          App0.toast(T("Оболочка восстановлена, но explorer.exe не запустился"), 'error', T("Выйдите из системы или перезагрузите Windows, чтобы рабочий стол появился снова."));
        } else {
          App0.toast(T("Рабочий стол восстановлен"), 'success', T("Проводник Windows запущен, лаунчер свёрнут. Вернуться можно через X-GAME.exe, ярлык или автозапуск."));
        }
        yieldLauncher(900);
      }
    },

    async restartApp() {
      const App0 = App();
      const s = App0.S.session || { phase: 'idle' };
      if (s.phase && s.phase !== 'idle' && s.phase !== 'exited') {
        Sound().play('error');
        App0.toast(T("Нельзя перезапустить во время игровой сессии"), 'warn', T("Дождитесь выхода из игры или остановите её из меню Guide"));
        return;
      }
      const ok = await O().confirm({
        title: T("Перезапустить лаунчер?"),
        message: T("Окно закроется и откроется заново. Все настройки уже сохранены."),
        confirmLabel: T("Перезапустить"),
        cancelLabel: T("Отмена")
      });
      if (!ok) return;
      Sound().play('select');
      try {await xbox().window.restart();} catch (err) {App0.actionError(err, T("Не удалось перезапустить лаунчер"));}
    },

    // ---------- External apps, links & power ----------

    async openUrl(url) {
      const App0 = App();
      const shell = App0.S.shell || {};
      if (shell.active) {
        Sound().play('error');
        App0.toast(T("Режим оболочки активен"), 'warn', T("Браузер и Проводник не запущены, пока лаунчер заменяет рабочий стол. Сначала восстановите рабочий стол."));
        return;
      }
      const s = String(url || '').trim();
      if (!/^https:\/\//i.test(s)) {Sound().play('error');App0.toast(T("Ссылка заблокирована"), 'error');return;}
      let res;
      try {res = await xbox().system.openUrl(s);} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(res && res.error || T("Не удалось открыть ссылку"), 'error');
        return;
      }
      Sound().play('select');
      App0.toast(T("Открываем в браузере…"), 'info', T("Лаунчер свернётся, чтобы не мешать. Вернуться: Ctrl+Alt+X, трей или X-GAME.exe"));
      yieldLauncher(1000);
    },

    async openWinSettings(target) {
      const App0 = App();
      const shell = App0.S.shell || {};
      if (shell.active) {
        Sound().play('error');
        App0.toast(T("Режим оболочки активен"), 'warn', T("Окно «Параметры Windows» не откроется, пока лаунчер заменяет рабочий стол. Для сети и Bluetooth используйте собственные меню лаунчера, либо сначала восстановите рабочий стол."));
        return;
      }
      const names = {
        network: T("Сеть и интернет"), wifi: 'Wi-Fi', bluetooth: 'Bluetooth', sound: T("Звук"), volume: T("Громкость"),
        display: T("Дисплей"), apps: T("Приложения"), about: T("О системе"), startup: T("Автозагрузка"), power: T("Питание")
      };
      let res;
      try {res = await xbox().system.openSettings(String(target || ''));} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(T("Не удалось открыть параметры Windows"), 'error');
        return;
      }
      Sound().play('select');
      App0.toast(T`Открываем: ${names[target] || T("Параметры Windows")}`, 'info', T("Лаунчер свернётся, чтобы не перекрывать окно. Вернуться: Ctrl+Alt+X, трей или X-GAME.exe"));
      yieldLauncher(1200);
    },

    async openPath(which) {
      const App0 = App();
      const shell = App0.S.shell || {};
      if (shell.active) {
        Sound().play('error');
        App0.toast(T("Режим оболочки активен"), 'warn', T("Проводник Windows не запущен, пока лаунчер заменяет рабочий стол. Сначала нажмите «Восстановить рабочий стол»."));
        return;
      }
      const names = { data: T("папку данных"), logs: T("папку журналов"), logsFile: T("журнал сессий") };
      let res;
      try {res = await xbox().system.openPath(String(which || 'data'));} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(T`Не удалось открыть ${names[which] || T("папку")}${res && res.error ? `: ${res.error}` : ''}`, 'error');
        return;
      }
      Sound().play('select');
      App0.toast(T`Открываем ${names[which] || T("папку")}…`, 'info', T("Лаунчер свернётся, чтобы не мешать. Вернуться: Ctrl+Alt+X, трей или X-GAME.exe"));
      yieldLauncher(1000);
    },

    async goDesktop() {
      const App0 = App();
      const shell = App0.S.shell || {};
      if (shell.active) {
        // No IPC here: in shell mode the desktop is replaced by the launcher until it is restored.
        Sound().play('error');
        App0.toast(T("Рабочий стол заменён лаунчером"), 'warn', T("Режим оболочки активен: explorer.exe не запущен. Нажмите «Восстановить рабочий стол» в меню Guide или в настройках."));
        return;
      }
      closeIf('guide');closeIf('cc');
      let res;
      try {res = await xbox().system.power('desktop');} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        Sound().play('error');
        if (res && res.code === 'SHELL_MODE') {
          App0.toast(T("Рабочий стол заменён лаунчером"), 'warn', res.error || T("Сначала нажмите «Восстановить рабочий стол»."));
          return;
        }
        App0.toast(T("Не удалось открыть рабочий стол"), 'error', res && res.error || '');
        return;
      }
      Sound().play('back');
      App0.toast(T("Рабочий стол Windows"), 'info', T("Лаунчер свёрнут. Вернуться: Ctrl+Alt+X, значок в трее или X-GAME.exe"));
      yieldLauncher(450);
    },

    async power(action) {
      const App0 = App();
      const act = String(action || '');
      if (!['desktop', 'lock', 'sleep', 'shutdown', 'restart'].includes(act)) return;
      if (act === 'desktop') return this.goDesktop();
      if (act === 'lock') {
        Sound().play('select');
        try {await xbox().system.power('lock');} catch {/* ignore */}
        return;
      }
      const session = App0.S.session || { phase: 'idle' };
      const active = session.phase && session.phase !== 'idle' && session.phase !== 'exited';
      let opts;
      if (act === 'sleep') {
        opts = {
          title: T("Спящий режим"),
          message: active ? T("Компьютер перейдёт в спящий режим. Запущенная игра и лаунчер останутся в памяти.") : T("Перевести компьютер в спящий режим?"),
          confirmLabel: T("Спящий режим"), cancelLabel: T("Отмена")
        };
      } else if (act === 'restart') {
        opts = {
          title: T("Перезагрузка"),
          message: active ? T("Компьютер будет перезагружен. Запущенная игра будет закрыта, helper-процессы лаунчеров будут возобновлены.") : T("Перезагрузить компьютер? Все несохранённые данные в открытых программах могут быть потеряны."),
          confirmLabel: T("Перезагрузить"), cancelLabel: T("Отмена"), danger: true
        };
      } else {
        opts = {
          title: T("Выключение"),
          message: active ? T("Компьютер будет выключен. Запущенная игра будет закрыта, helper-процессы лаунчеров будут возобновлены.") : T("Выключить компьютер? Все несохранённые данные в открытых программах могут быть потеряны."),
          confirmLabel: T("Выключить"), cancelLabel: T("Отмена"), danger: true
        };
      }
      const ok = await O().confirm(opts);
      if (!ok) return;
      Sound().play('select');
      let res;
      try {res = await xbox().system.power(act);} catch (err) {res = { ok: false, error: err.message };}
      if (!res || !res.ok) {
        Sound().play('error');
        App0.toast(res && res.error || T("Не удалось выполнить команду питания"), 'error');
      } else if (act === 'sleep') {
        App0.toast(T("Компьютер переходит в спящий режим…"), 'info');
      }
    }
  };

  XB.Actions = Object.assign(XB.Actions || {}, SettingsActions);
})();