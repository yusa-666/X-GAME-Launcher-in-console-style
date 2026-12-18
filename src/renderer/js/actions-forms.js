/* X-GAME — actions (part 2): profiles, profile editor, virtual keyboard, add-local game dialog. */
(function () {
  const XB = window.XB = window.XB || {};
  const App = () => XB.App;
  const O = () => XB.Overlays;
  const Sound = () => XB.Sound || XB.sound;
  const xbox = () => window.xbox;

  const trimStr = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 999);
  const tagify = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 10);
  const basenameOf = (p) => {
    const s = String(p || '').replace(/[\\/]+$/, '');
    const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return i >= 0 ? s.slice(i + 1) : s;
  };
  const stripExt = (name) => String(name || '').replace(/\.[a-z0-9]{1,8}$/i, '');

  function closeIf(id) {
    if (XB.Overlays.has(id)) XB.Overlays.close(id);
  }

  // Cover-crops any image to a 2:3 JPEG (480×720) in the renderer so the stored data URL stays small
  // even when the main process has no image-resizing module available.
  function normalizeCover(dataUrl) {
    return new Promise((resolve, reject) => {
      if (!dataUrl) {resolve('');return;}
      const img = new Image();
      img.onload = () => {
        try {
          const W = 480;
          const H = 720;
          const canvas = document.createElement('canvas');
          canvas.width = W;
          canvas.height = H;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0d1510';
          ctx.fillRect(0, 0, W, H);
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          if (!iw || !ih) {reject(new Error(T("Пустое изображение")));return;}
          const scale = Math.max(W / iw, H / ih);
          const sw = W / scale;
          const sh = H / scale;
          const sx = (iw - sw) / 2;
          const sy = (ih - sh) / 2;
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
          const out = canvas.toDataURL('image/jpeg', 0.84);
          if (!out || !/^data:image\/jpeg;base64,/.test(out) || out.length > 560000) {
            reject(new Error(T("Обложка получилась слишком большой — выберите другое изображение")));
            return;
          }
          resolve(out);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error(T("Не удалось прочитать изображение")));
      img.src = dataUrl;
    });
  }
  XB.normalizeCover = normalizeCover;

  // Wide 16:9 image (Home screen cover / profile wallpaper): 1600×900 JPEG, compressed in the renderer so
  // it fits into the config even when the main process could not resize the picked file.
  function normalizeHero(dataUrl) {
    return new Promise((resolve, reject) => {
      if (!dataUrl) {resolve('');return;}
      const img = new Image();
      img.onload = () => {
        try {
          const W = 1600;
          const H = 900;
          const canvas = document.createElement('canvas');
          canvas.width = W;
          canvas.height = H;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0d1510';
          ctx.fillRect(0, 0, W, H);
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          if (!iw || !ih) {reject(new Error(T("Пустое изображение")));return;}
          const scale = Math.max(W / iw, H / ih);
          const sw = W / scale;
          const sh = H / scale;
          ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H);
          const out = canvas.toDataURL('image/jpeg', 0.8);
          if (!out || !/^data:image\/jpeg;base64,/.test(out) || out.length > 1150000) {
            reject(new Error(T("Изображение получилось слишком большим — выберите другое")));
            return;
          }
          resolve(out);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error(T("Не удалось прочитать изображение")));
      img.src = dataUrl;
    });
  }
  XB.normalizeHero = normalizeHero;

  const Forms = {
    // ---------- Profiles list ----------

    profilesClose() {Sound().play('back');closeIf('profiles');},

    async profileSelect(id) {
      const App0 = App();
      const pid = String(id || '');
      const profile = App0.S.config.profiles.find((p) => p.id === pid);
      if (!profile) return;
      if (App0.S.config.activeProfileId === pid) {
        Sound().play('select');
        closeIf('profiles');
        return;
      }
      if (App0.gameRunning()) {
        Sound().play('error');
        App0.toast(T("Нельзя сменить профиль во время игры"), 'error', T("Сначала закройте игру — время игры и записи сохраняются за текущим игроком"));
        return;
      }
      const res = await xbox().profile.switch(pid);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось переключить профиль"));
      if (res.config) App0.setConfig(res.config, { force: true });
      if (res.library) App0.setLibrary(res.library, { force: true });
      if (XB.Media) XB.Media.refresh();
      Sound().play('select');
      closeIf('profiles');
      App0.toast(`${App0.greeting()}, ${profile.name}!`, 'success');
    },

    profileCreate() {
      const App0 = App();
      const avatars = XB.avatars && XB.avatars.ids || ['orb'];
      const idx = (App0.S.config.profiles || []).length;
      const draft = {
        name: T("Новый игрок"),
        tag: 'XGAME',
        avatar: avatars[idx % avatars.length],
        accent: '#9bf00b',
        background: 'emerald',
        backgroundDataUrl: ''
      };
      Sound().play('open');
      O().open('profile-edit', { profileId: null, isNew: true, draft }, 'pe-name');
    },

    profileEdit() {
      const App0 = App();
      const profile = App0.activeProfile();
      if (!profile) return;
      this.openEditor(profile.id);
    },

    editActiveProfile() {
      const profile = App().activeProfile();
      if (!profile) return;
      this.openEditor(profile.id);
    },

    openEditor(profileId) {
      const App0 = App();
      const profile = App0.S.config.profiles.find((p) => p.id === profileId);
      if (!profile) {App0.toast(T("Профиль не найден"), 'error');return;}
      const draft = {
        name: profile.name, tag: profile.tag, avatar: profile.avatar,
        accent: profile.accent, background: profile.background,
        backgroundDataUrl: profile.backgroundDataUrl || ''
      };
      Sound().play('open');
      O().open('profile-edit', { profileId: profile.id, isNew: false, draft }, 'pe-name');
    },

    // ---------- Profile editor ----------

    peEditField(field) {
      const App0 = App();
      const inst = O().instance('profile-edit');
      if (!inst) return;
      const key = field === 'tag' ? 'tag' : 'name';
      const d = inst.params.draft;
      Sound().play('open');
      O().openKeyboard({
        title: key === 'name' ? T("Имя игрока") : T("Тег игрока"),
        subtitle: key === 'name' ? T("Отображается в верхней панели и меню Guide") : T("Короткий тег латиницей или цифрами, до 10 символов"),
        placeholder: key === 'name' ? T("Введите имя…") : 'XGAME',
        value: d[key] || '',
        maxLength: key === 'name' ? 24 : 10,
        lang: key === 'tag' ? 'en' : undefined,
        onChange: (value) => {
          const cur = O().instance('profile-edit');
          if (!cur) return;
          if (key === 'name') cur.params.draft.name = String(value || '').slice(0, 24);else
          cur.params.draft.tag = tagify(value);
          O().rerender('profile-edit');
        },
        onDone: (value) => {
          const cur = O().instance('profile-edit');
          if (!cur) return;
          if (key === 'name') {
            const name = trimStr(value, 24) || cur.params.draft.name || T("Игрок");
            cur.params.draft.name = name;
          } else {
            cur.params.draft.tag = tagify(value) || 'XGAME';
          }
          O().rerender('profile-edit', `pe-${key}`);
        },
        onCancel: () => {
          if (O().has('profile-edit')) O().rerender('profile-edit', `pe-${key}`);
        }
      });
    },

    peAvatar(id) {
      const inst = O().instance('profile-edit');
      if (!inst) return;
      const ids = XB.avatars && XB.avatars.ids || [];
      const avatar = String(id || '');
      if (!ids.includes(avatar) || inst.params.draft.avatar === avatar) return;
      inst.params.draft.avatar = avatar;
      Sound().play('toggle');
      O().rerender('profile-edit', `pe-avatar-${avatar}`);
    },

    peAccent(color) {
      const inst = O().instance('profile-edit');
      if (!inst) return;
      const c = String(color || '');
      if (!/^#[0-9a-fA-F]{6}$/.test(c) || inst.params.draft.accent.toLowerCase() === c.toLowerCase()) return;
      inst.params.draft.accent = c;
      Sound().play('toggle');
      const idx = (XB.avatars.ACCENTS || []).findIndex((x) => x.toLowerCase() === c.toLowerCase());
      O().rerender('profile-edit', idx >= 0 ? `pe-accent-${idx}` : null);
    },

    peBg(id) {
      const inst = O().instance('profile-edit');
      if (!inst) return;
      const bg = String(id || '');
      if (!App().BACKGROUNDS.some((b) => b.id === bg)) return;
      if (inst.params.draft.background === bg && !inst.params.draft.backgroundDataUrl) return;
      inst.params.draft.background = bg;
      inst.params.draft.backgroundDataUrl = '';
      Sound().play('toggle');
      O().rerender('profile-edit', `pe-bg-${bg}`);
    },

    async peBgCustom() {
      const App0 = App();
      const inst = O().instance('profile-edit');
      if (!inst) return;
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
      const cur = O().instance('profile-edit');
      if (!cur) return;
      cur.params.draft.backgroundDataUrl = wide;
      Sound().play('select');
      O().rerender('profile-edit', 'pe-bg-custom');
    },

    peBgClear() {
      const inst = O().instance('profile-edit');
      if (!inst) return;
      if (!inst.params.draft.backgroundDataUrl) return;
      inst.params.draft.backgroundDataUrl = '';
      Sound().play('toggle');
      O().rerender('profile-edit', 'pe-bg-custom');
    },

    async peSave() {
      const App0 = App();
      const inst = O().instance('profile-edit');
      if (!inst || inst.params.saving) return;
      const p = inst.params;
      const d = p.draft;
      const name = trimStr(d.name, 24) || T("Игрок");
      const tag = tagify(d.tag) || 'XGAME';
      d.name = name;
      d.tag = tag;
      p.saving = true;
      try {
        if (p.isNew) {
          const created = await xbox().profile.create(name);
          if (!created || !created.ok) throw new Error(created && created.error || T("Не удалось создать профиль"));
          const upd = await xbox().profile.update(created.profileId, { name, tag, avatar: d.avatar, accent: d.accent, background: d.background, backgroundDataUrl: d.backgroundDataUrl || '' });
          if (upd && upd.config) App0.setConfig(upd.config, { force: true });else
          if (created.config) App0.setConfig(created.config, { force: true });
          Sound().play('select');
          closeIf('profile-edit');
          closeIf('profiles');
          App0.toast(T`Профиль «${name}» создан`, 'success', T("Профиль уже активен — главный экран оформлен под него"));
        } else {
          const res = await xbox().profile.update(p.profileId, { name, tag, avatar: d.avatar, accent: d.accent, background: d.background, backgroundDataUrl: d.backgroundDataUrl || '' });
          if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось сохранить профиль"));
          if (res.config) App0.setConfig(res.config, { force: true });
          Sound().play('select');
          closeIf('profile-edit');
          if (O().has('profiles')) O().rerender('profiles', `profile-${p.profileId}`);
          App0.toast(T("Профиль сохранён"), 'success');
        }
      } catch (err) {
        p.saving = false;
        App0.actionError(err, T("Не удалось сохранить профиль"));
      }
    },

    async peDelete() {
      const App0 = App();
      const inst = O().instance('profile-edit');
      if (!inst || inst.params.isNew || !inst.params.profileId) return;
      const id = inst.params.profileId;
      const name = inst.params.draft.name || T("профиль");
      if ((App0.S.config.profiles || []).length <= 1) {
        App0.toast(T("Нельзя удалить единственный профиль"), 'warn');
        return;
      }
      const ok = await O().confirm({
        title: T("Удалить профиль?"),
        message: T`Профиль «${name}» будет удалён вместе с закреплёнными играми, избранным, недавними запусками и настройками оформления. Это действие нельзя отменить.`,
        confirmLabel: T("Удалить профиль"),
        cancelLabel: T("Отмена"),
        danger: true
      });
      if (!ok) return;
      const res = await xbox().profile.remove(id);
      if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось удалить профиль"));
      if (res.config) App0.setConfig(res.config, { force: true });
      Sound().play('back');
      closeIf('profile-edit');
      if (O().has('profiles')) O().rerender('profiles');
      App0.toast(T("Профиль удалён"), 'success');
    },

    peCancel() {
      Sound().play('back');
      closeIf('profile-edit');
      if (O().has('profiles')) O().rerender('profiles');
    },

    // ---------- Virtual keyboard ----------

    vkKey(label) {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('move');
      O().vkInsert(inst, String(label == null ? '' : label));
    },

    vkLang() {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('toggle');
      O().vkToggleLang(inst);
    },

    vkShift() {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('toggle');
      O().vkToggleShift(inst);
    },

    vkBack() {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('back');
      O().vkBack(inst);
    },

    vkClear() {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('back');
      O().vkClear(inst);
    },

    vkCancel() {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('back');
      O().vkCancel(inst);
    },

    vkDone() {
      const inst = O().instance('keyboard');
      if (!inst) return;
      Sound().play('select');
      O().vkDone(inst);
    },

    // ---------- Add local game ----------

    async addLocalFlow() {
      const App0 = App();
      if (O().has('add-local') || O().has('confirm') || O().has('cleanup') || O().has('logs') || O().has('keyboard')) return;
      let res;
      try {
        res = await xbox().library.pickExe();
      } catch (err) {
        App0.actionError(err, T("Не удалось открыть диалог выбора файла"));
        return;
      }
      if (!res || res.canceled) return;
      if (!res.ok) {App0.toast(res.error || T("Не удалось выбрать файл"), 'error');return;}
      const guess = trimStr(res.suggestedTitle, 60) || stripExt(basenameOf(res.path));
      const params = {
        path: res.path,
        title: guess || T("Без названия"),
        processName: '',
        args: '',
        coverDataUrl: ''
      };
      Sound().play('open');
      O().open('add-local', params, 'al-title');
    },

    cancelAddLocal() {
      if (!O().has('add-local')) return;
      Sound().play('back');
      O().close('add-local');
    },

    alEdit(field) {
      const App0 = App();
      const inst = O().instance('add-local');
      if (!inst) return;
      const key = field === 'processName' ? 'processName' : field === 'args' ? 'args' : 'title';
      const p = inst.params;
      const cfg = {
        title: { title: T("Название игры"), subtitle: T("Отображается на плитке, в библиотеке и на главной"), placeholder: T("Например: Моя игра"), maxLength: 60, lang: undefined },
        processName: { title: T("Имя процесса"), subtitle: T("Необязательно. Например, notepad.exe. Пусто — лаунчер определит процесс сам"), placeholder: 'notepad.exe', maxLength: 120, lang: 'en' },
        args: { title: T("Аргументы запуска"), subtitle: T("Необязательно. Например: -windowed -dx11"), placeholder: '-windowed', maxLength: 500, lang: 'en' }
      }[key];
      Sound().play('open');
      O().openKeyboard({
        title: cfg.title,
        subtitle: cfg.subtitle,
        placeholder: cfg.placeholder,
        value: p[key] || '',
        maxLength: cfg.maxLength,
        lang: cfg.lang,
        onDone: (value) => {
          const cur = O().instance('add-local');
          if (!cur) return;
          const v = String(value == null ? '' : value);
          if (key === 'title') cur.params.title = trimStr(v, 60) || cur.params.title || '';else
          if (key === 'processName') cur.params.processName = trimStr(v, 120);else
          cur.params.args = trimStr(v, 500);
          O().rerender('add-local', `al-${key}`);
        },
        onCancel: () => {
          if (O().has('add-local')) O().rerender('add-local', `al-${key}`);
        }
      });
      void App0;
    },

    async alPickCover() {
      const App0 = App();
      const inst = O().instance('add-local');
      if (!inst) return;
      let res;
      try {
        res = await xbox().library.pickCover();
      } catch (err) {
        App0.actionError(err, T("Не удалось открыть изображение"));
        return;
      }
      if (!res || res.canceled) return;
      if (!res.ok) {
        Sound().play('error');
        App0.toast(res.error || T("Не удалось загрузить обложку"), 'error');
        return;
      }
      const cur = O().instance('add-local');
      if (!cur) return;
      let cover = '';
      try {
        cover = await normalizeCover(res.dataUrl || '');
      } catch (err) {
        Sound().play('error');
        App0.toast(T("Не удалось подготовить обложку"), 'error', err && err.message ? err.message : '');
        return;
      }
      const cur2 = O().instance('add-local');
      if (!cur2) return;
      cur2.params.coverDataUrl = cover;
      Sound().play('select');
      O().rerender('add-local', 'al-cover');
    },

    alClearCover() {
      const inst = O().instance('add-local');
      if (!inst) return;
      inst.params.coverDataUrl = '';
      Sound().play('toggle');
      O().rerender('add-local', 'al-cover');
    },

    async alAdd() {
      const App0 = App();
      const inst = O().instance('add-local');
      if (!inst || inst.params.saving) return;
      const p = inst.params;
      const base = basenameOf(p.path);
      const title = trimStr(p.title, 60) || stripExt(base) || T("Игра");
      if (!p.path) {App0.toast(T("Не выбран исполняемый файл"), 'error');return;}
      p.saving = true;
      try {
        const res = await xbox().library.addLocal({
          path: p.path,
          title,
          processName: trimStr(p.processName, 120),
          args: trimStr(p.args, 500),
          coverDataUrl: p.coverDataUrl || ''
        });
        if (!res || !res.ok) throw new Error(res && res.error || T("Не удалось добавить игру"));
        if (res.config) App0.setConfig(res.config, { force: true });
        if (res.library) App0.setLibrary(res.library, { force: true });
        Sound().play('select');
        closeIf('add-local');
        App0.toast(T`Игра «${title}» добавлена`, 'success', T("Она закреплена на главной и доступна в библиотеке"));
      } catch (err) {
        p.saving = false;
        App0.actionError(err, T("Не удалось добавить игру"));
      }
    },

    alCancel() {
      Sound().play('back');
      closeIf('add-local');
    }
  };

  XB.Actions = Object.assign(XB.Actions || {}, Forms);
})();