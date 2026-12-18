'use strict';

/* Quick Resume overlay page (runs in the separate --quick-resume process). */
(function () {
  const api = window.qr;
  if (!api) return;

  const STICK_DEADZONE = 0.5;
  const REPEAT_DELAY_MS = 360;
  const REPEAT_RATE_MS = 120;
  const CLOSE_ANIM_MS = 220;
  const VOL_STEP = 5;
  // Share / PS are handled by the launcher (toggle overlay / Home); the page ignores them.
  const BUTTONS = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2'];
  const GROUPS = '#qr-home, #qr-dock, #qr-capture, #qr-sheet-body';
  const BS = String.fromCharCode(92);
  const KBD = {
    ru: ['1234567890-', T("йцукенгшщзх"), T("фывапролджэ"), T("ячсмитьбю.,")],
    en: ['1234567890-', 'qwertyuiop:', "asdfghjkl'&", 'zxcvbnm.,!?']
  };

  const svg = (p, solid) => `<svg viewBox="0 0 24 24" ${solid ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${p}</svg>`;
  const ICONS = {
    music: svg('<path d="M8 17V5l12-2v12M8 9l12-2"/><ellipse cx="5" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>'),
    spotify: svg('<circle cx="12" cy="12" r="9.2"/><path d="M8.2 10.2v3.6M12 8.2v7.6M15.8 10.2v3.6"/>'),
    soundcloud: svg('<path d="M4 13.5v2M7.5 10.5v5M11 7.5v8M14.5 9.5v6M18 11.5v4"/>'),
    next: svg('<path d="M5 5v14l11-7zM17 5h2v14h-2z"/>',true),
    pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>',true),
    guide: svg('<rect x="4" y="4.5" width="16" height="15" rx="3"/><path d="M4 9.5h16M9.5 9.5v10"/>'),
    capture: svg('<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z"/><circle cx="12" cy="12.5" r="3.4"/>'),
    play: svg('<path d="M8 5.5v13l10.5-6.5L8 5.5Z"/>', true),
    home: svg('<path d="M4 11.2 12 4.5l8 6.7"/><path d="M6.3 9.6v9.9h4.2v-5h3v5h4.2V9.6"/>'),
    close: svg('<circle cx="12" cy="12" r="8.8"/><path d="m9 9 6 6M15 9l-6 6"/>'),
    bell: svg('<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5l1.5-2Z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>'),
    search: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>'),
    volume: svg('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'),
    mute: svg('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
    record: svg('<circle cx="12" cy="12" r="8.8"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>'),
    replay: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.7h3.7"/><path d="M12 8.5V12l2.5 1.8"/>'),
    gamepad: svg('<path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 5.5l-.9 4a2.6 2.6 0 0 1-4.5 1.2L14 16h-4l-1.5 1.7A2.6 2.6 0 0 1 4 16.5l-.9-4A4.5 4.5 0 0 1 7.5 7Z"/><path d="M8 10v3M6.5 11.5h3"/>'),
    info: svg('<circle cx="12" cy="12" r="8.8"/><path d="M12 11v5.5M12 7.6v.2"/>'),
    check: svg('<circle cx="12" cy="12" r="8.8"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>'),
    alert: svg('<path d="M12 4 21 19.5H3L12 4Z"/><path d="M12 10v4.2M12 17v.2"/>'),
    trash: svg('<path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7"/>'),
    backspace: svg('<path d="M9 6h10.5v12H9L3.5 12 9 6Z"/><path d="m12 9.5 5 5M17 9.5l-5 5"/>'),
    space: svg('<path d="M4 10v4h16v-4"/>')
  };
  const SHEETS = {
    notifications: { title: T("Уведомления"), icon: 'bell' },
    search: { title: T("Поиск"), icon: 'search' },
    volume: { title: T("Звук"), icon: 'volume' }
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    body: document.body,
    home: $('qr-home'),
    capture: $('qr-capture'),
    sheet: $('qr-sheet'),
    sheetIcon: $('qr-sheet-icon'),
    sheetTitle: $('qr-sheet-title'),
    sheetSub: $('qr-sheet-sub'),
    sheetBody: $('qr-sheet-body'),
    sheetFoot: $('qr-sheet-foot'),
    tabHome: $('qr-tab-home'),
    tabCapture: $('qr-tab-capture'),
    ink: $('qr-tab-ink'),
    avatar: $('qr-avatar'),
    status: $('qr-status'),
    clock: $('qr-clock'),
    guide: $('qr-guide'),
    notifCount: $('qr-notif-count'),
    dockVolume: $('qr-dock-volume-ic'),
    toast: $('qr-toast'),
    flash: $('qr-flash')
  };
  const pages = {
    home: document.querySelector('.qr-page[data-page="home"]'),
    capture: document.querySelector('.qr-page[data-page="capture"]'),
    music: document.querySelector('.qr-page[data-page="music"]')
  };
  const tabs = Object.keys(pages);
  const music = { service: '', shown: false, track: {}, status: '', pad: false, mode: '' };
  // Keys mode: the pad sends real key presses inside WebView2 (Tab traversal etc.).
  const PAD_KEYS = { cross: 'enter', square: 'backspace', triangle: 'space', l1: 'pageup', r1: 'pagedown', l2: 'home', r2: 'end' };

  const state = {
    open: false, context: null, tab: 'home', sheet: null, sheetReturn: null,
    remembered: {}, items: [], index: 0,
    prev: {}, primed: false, heldDir: null, nextRepeatAt: 0, lastInput: null,
    closeTimer: null, busy: false, capturing: false, toastTimer: null,
    audio: null, volTimers: {}, notifs: null, unread: 0,
    library: null, query: '', kbd: 'ru', textTarget: '',
    recording: null, homeSig: '', capSig: ''
  };

  // ---------- helpers ----------

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function esc(text) {
    return String(text == null ? '' : text).
    replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').
    replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** Converts a cover value (URL, data URI or Windows path) into a safe CSS url(). */
  function cssUrl(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    const slashed = v.split(BS).join('/');
    let url = v;
    if (/^[a-z]:\//i.test(slashed)) {
      url = 'file:///' + slashed.split('/').map((p, i) => i === 0 ? p : encodeURIComponent(p)).join('/');
    } else if (slashed.startsWith('//')) {
      url = 'file:' + slashed.split('/').map((p) => p ? encodeURIComponent(p) : p).join('/');
    } else if (!/^(https?:|file:|data:image\/)/i.test(v)) {
      return '';
    }
    return `url("${url.split('"').join('%22').split(BS).join('%5C').replace(/[\r\n]/g, '')}")`;
  }

  function initials(title) {
    const words = String(title || '?').trim().split(/\s+/).filter(Boolean);
    return esc(((words[0] || '?')[0] + (words[1] ? words[1][0] : '')).toUpperCase());
  }

  function playedFor(since) {
    const ms = Date.now() - Number(since || 0);
    if (!since || !Number.isFinite(ms) || ms < 0) return T("Игра запущена");
    const min = Math.floor(ms / 60000);
    if (min < 1) return T("Только что запущена");
    if (min < 60) return T`Вы играете ${min} мин`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return T`Вы играете ${h} ч${m ? T` ${m} мин` : ''}`;
  }

  function ago(ts) {
    const ms = Date.now() - Number(ts || 0);
    if (!ts || !Number.isFinite(ms)) return '';
    const min = Math.floor(ms / 60000);
    if (min < 1) return T("сейчас");
    if (min < 60) return T`${min} мин`;
    const h = Math.floor(min / 60);
    return h < 24 ? T`${h} ч` : T`${Math.floor(h / 24)} д`;
  }

  function mmss(since) {
    const s = Math.max(0, Math.floor((Date.now() - Number(since || 0)) / 1000));
    const p = (n) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600);
    return h ? `${h}:${p(Math.floor(s % 3600 / 60))}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
  }

  const nextFrames = (n) => new Promise((resolve) => {
    let k = n;
    const step = () => {k -= 1;if (k <= 0) setTimeout(resolve, 40);else requestAnimationFrame(step);};
    requestAnimationFrame(step);
  });

  /** Request to the launcher through the overlay process; never throws. */
  async function req(op, args, timeout) {
    try {
      const res = await api.request(op, args || {}, timeout);
      return res && typeof res === 'object' ? res : { ok: false, error: T("Лаунчер не ответил") };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function thumb(g, playing) {
    const bg = cssUrl(g.cover || g.hero);
    const accent = g.accent && /^#[0-9a-f]{3,8}$/i.test(g.accent) ? `background-color:${g.accent}` : '';
    return `<span class="qr-thumb" style="${bg ? esc(`background-image:${bg}`) : accent}">${bg ? '' : initials(g.title)}${playing ? '<i class="qr-thumb-play"></i>' : ''}</span>`;
  }

  function row({ key, action, arg, game, icon, lead, title, sub, end, cls = '', i, disabled, why }) {
    const attrs = [
    `data-key="${esc(key)}"`,
    action ? `data-action="${action}"` : '',
    arg != null ? `data-arg="${esc(arg)}"` : '',
    game ? `data-game="${esc(game)}"` : '',
    disabled ? `aria-disabled="true" data-why="${esc(why || '')}"` : '',
    i != null ? `style="--i:${i}"` : ''].
    filter(Boolean).join(' ');
    return `<div class="qr-focus qr-row ${cls}" ${attrs}>${lead || (icon ? `<span class="qr-row-ic">${icon}</span>` : '')}<span class="qr-row-text"><span class="qr-row-title">${title}</span>${sub ? `<span class="qr-row-sub">${sub}</span>` : ''}</span>${end ? `<span class="qr-row-end">${end}</span>` : ''}</div>`;
  }

  const hint = (cls, label, text) => `<span><i class="qr-glyph ${cls}">${label || ''}</i>${text}</span>`;

  // ---------- toast / flash ----------

  function toast(title, sub, type = 'success') {
    els.toast.className = `qr-toast t-${type}`;
    els.toast.innerHTML = `${type === 'error' ? ICONS.alert : ICONS.check}<span>${esc(title)}${sub ? `<span class="qr-toast-sub">${esc(sub)}</span>` : ''}</span>`;
    void els.toast.offsetWidth;
    els.toast.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 2800);
  }

  function flash() {
    els.flash.classList.remove('is-on');
    void els.flash.offsetWidth;
    els.flash.classList.add('is-on');
  }

  // ---------- static parts ----------

  function renderGuide() {
    const items = [
    ['g-triangle', '', T("Сделать снимок экрана")],
    ['g-square', '', T("Скриншоты и видео")],
    ['g-l1', 'L1', T("Предыдущая вкладка")],
    ['g-r1', 'R1', T("Следующая вкладка")],
    ['g-circle', '', T("Назад")],
    ['g-ps', 'PS', T("Открыть лаунчер")]];

    els.guide.innerHTML = items.map(([c, l, t], i) => `<div class="qr-guide-item" style="--i:${i}"><i class="qr-glyph ${c}">${l}</i><span>${t}</span></div>`).join('');
  }

  function renderStatus() {
    const ctx = state.context || {};
    const pad = ctx.pad || null;
    const a = state.audio;
    const muted = Boolean(a && a.ok && (a.muted || a.volume === 0));
    let h = `<span class="${pad && pad.connected === false ? 'is-off' : ''}">${ICONS.gamepad}</span>`;
    if (pad && Number.isFinite(pad.battery)) h += `<span>${Math.round(pad.battery)}%</span>`;
    h += `<span>${muted ? ICONS.mute : ICONS.volume}</span>`;
    els.status.innerHTML = h;
    els.dockVolume.innerHTML = muted ? ICONS.mute : ICONS.volume;
  }

  function renderAvatar() {
    const p = state.context && state.context.profile || null;
    if (p && window.XB?.avatars?.ids.includes(p.avatar)) {
      els.avatar.style.backgroundImage = '';
      els.avatar.innerHTML = window.XB.avatars.render(p.avatar, p.accent);
      return;
    }
    const bg = p ? cssUrl(p.avatar) : '';
    els.avatar.style.backgroundImage = bg || '';
    els.avatar.innerHTML = bg ? '' : initials(p && p.name ? p.name : 'XG');
  }

  function setUnread(n) {
    state.unread = Math.max(0, Number(n) || 0);
    els.notifCount.textContent = state.unread > 0 ? state.unread > 9 ? '9+' : String(state.unread) : '';
  }

  function tick() {
    const d = new Date();
    els.clock.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const run = state.context && state.context.running;
    if (run) document.querySelectorAll('.qr-played').forEach((el) => {el.textContent = playedFor(run.runningSince || run.startedAt);});
    if (state.recording) document.querySelectorAll('.qr-rec-time').forEach((el) => {el.textContent = mmss(state.recording.since);});
  }

  // ---------- tab 1: home ----------

  function renderHome(force) {
    const ctx = state.context || {};
    const run = ctx.running;
    const recent = Array.isArray(ctx.recent) ? ctx.recent.slice(0, 6) : [];
    const profile = ctx.profile || {};
    const played = (ms) => {
      const min = Math.floor((Number(ms) || 0) / 60000);
      if (min < 1) return '';
      const h = Math.floor(min / 60);
      return h ? T`${h} ч ${min % 60} мин` : T`${min} мин`;
    };
    const sig = JSON.stringify([profile.id, run && [run.gameId, run.title, run.cover, run.hero], recent.map((g) => [g.id, g.title, g.cover, played(g.playtimeMs)])]);
    if (!force && sig === state.homeSig) return false;
    state.homeSig = sig;
    let i = 0;
    const out = [];
    if (run) {
      const art = cssUrl(run.hero || run.cover);
      out.push(`<div class="qr-focus qr-cover" data-key="resume" data-action="resume" style="--i:${i++};${art ? esc(`background-image:${art}`) : ''}">
        <span class="qr-live">${T('Запущена')}</span><strong>${esc(run.title)}</strong>
        <div>${ICONS.play}${T('Вернуться в игру')}<span class="qr-played"></span></div></div>`);
    }
    out.push(row({ key: 'home', action: 'home', icon: ICONS.home, title: T("Главная"), sub: run ? T("Игра продолжит работать в фоне") : T("Открыть лаунчер"), i: i++ }));
    if (run) out.push(row({ key: 'quit', action: 'quit', icon: ICONS.close, title: T("Закрыть игру"), cls: 'qr-row-danger', i: i++ }));
    if (recent.length) out.push(`<div class="qr-sep" style="--i:${i++}">${T('Недавние игры')}</div>`);
    for (const g of recent) {
      const playtimeTxt = played(g.playtimeMs);
      const sub = `${run ? T("Переключиться") : T("Запустить")}${playtimeTxt ? T` · наиграно ${playtimeTxt}` : ''}`;
      out.push(row({ key: `g-${g.id}`, action: 'switch', game: g.id, lead: thumb(g, false), title: esc(g.title), sub, cls: 'qr-row-game', i: i++ }));
    }
    if (!run && !recent.length) out.push(T`<div class="qr-row-sub" style="--i:${i++};padding:8px 22px">Недавних игр пока нет</div>`);
    els.home.innerHTML = out.join('');
    els.home.dataset.off = '0';
    els.home.style.transform = '';
    return true;
  }

  // ---------- tab 2: capture ----------

  function renderCapture(force) {
    const ctx = state.context || {};
    const run = ctx.running;
    const cap = ctx.capture || {};
    const rec = state.recording;
    const sig = JSON.stringify([run && [run.gameId, run.title, run.hero, run.cover], rec, cap.root || '']);
    if (!force && sig === state.capSig) return false;
    state.capSig = sig;
    const bg = run ? cssUrl(run.hero || run.cover) : '';
    let i = 0;
    const out = [];
    out.push(`<div class="qr-cap-card" style="--i:${i++};${bg ? esc(`background-image:${bg}`) : ''}">
      <span class="qr-rec"><span class="qr-rec-dot"></span><span class="qr-rec-time">00:00</span></span>
      <div class="qr-cap-info"><div class="qr-cap-title">${esc(run ? run.title : T("Игра не запущена"))}</div><div class="qr-cap-sub">${esc(cap.root ? T`Папка: ${cap.root}` : T("Нет доступной папки для сохранения"))}</div></div>
    </div>`);
    out.push(row({ key: 'shot', action: 'screenshot', icon: ICONS.capture, title: T("Сделать снимок экрана"), sub: T("Кадр игры без панели Quick Resume"), end: '<i class="qr-glyph g-triangle"></i>', i: i++, disabled: !run, why: T("Игра не запущена") }));
    out.push(row({ key: 'rec', action: 'record', icon: ICONS.record, title: rec ? T("Остановить запись") : T("Начать запись"), sub: cap.available ? T("Встроенная запись · до 5 минут") : T("Запись недоступна"), end: rec ? '<span class="qr-rec-time">00:00</span>' : '', cls: 'qr-row-rec', i: i++, disabled: !cap.available || !run, why: T("Игра не запущена") }));
    out.push(row({ key: 'clips', action: 'clips', icon: ICONS.replay, title: T("Скриншоты и видео"), sub: T("Просмотр сохранённых файлов"), end: '<i class="qr-glyph g-square"></i>', i: i++ }));
    els.capture.innerHTML = out.join('');
    els.capture.dataset.off = '0';
    els.capture.style.transform = '';
    tick();
    return true;
  }

  function applyRecording() {
    els.body.classList.toggle('qr-recording', Boolean(state.recording));
  }

  async function doScreenshot() {
    const run = state.context && state.context.running;
    if (!run) {toast(T("Игра не запущена"), '', 'error');return;}
    if (state.capturing) return;
    state.capturing = true;
    els.body.classList.add('qr-capturing');
    await nextFrames(2);
    const res = await req('capture:screenshot', { gameTitle: run.title }, 15000);
    els.body.classList.remove('qr-capturing');
    state.capturing = false;
    if (res.ok) {
      flash();
      toast(T("Снимок экрана сохранён"), res.path ? res.path.split(BS).join('/').split('/').pop() : '', 'success');
    } else {
      toast(T("Не удалось сделать снимок"), res.error || '', 'error');
    }
  }

  async function doRecord() {
    if (state.capturing) return;
    const run = state.context && state.context.running;
    if (!run) {toast(T("Игра не запущена"), '', 'error');return;}
    state.capturing = true;
    const want = !state.recording;
    const res = await req(want ? 'capture:record:start' : 'capture:record:stop', { gameTitle: run.title }, 10000);
    state.capturing = false;
    if (!res.ok) {toast(want ? T("Не удалось начать запись") : T("Не удалось остановить запись"), res.error || '', 'error');return;}
    state.recording = res.ok && want ? { since: res.since || Date.now() } : null;
    applyRecording();
    refreshCapture();
    if (state.recording) toast(T("Запись началась"), T`Максимум: ${Math.round((res.max || 300) / 60)} мин`, 'success');else
    toast(T("Запись сохранена"), T`Длительность: ${res.seconds || 0}с`, 'success');
  }

  async function doClips() {
    const run = state.context && state.context.running;
    const gameTitle = run ? run.title : '';
    const res = await req('capture:list', { game: gameTitle }, 10000);
    if (!res.ok || !res.items) {toast(T("Не удалось загрузить список"), res.error || '', 'error');return;}
    const shots = res.items.filter((x) => x.type === 'screenshot').length;
    const clips = res.items.length - shots;
    toast(T`Снимков: ${shots} · Видео: ${clips}`, T("Смотрите во вкладке «Мультимедиа» в лаунчере"), 'success');
  }

  function refreshCapture() {
    const k = currentKey();
    renderCapture(true);
    if (!state.sheet && state.tab === 'capture') collect(k);
  }

  // ---------- sheets: volume / notifications / search ----------

  function slider(target, v, muted, iconHtml) {
    return `<div class="qr-focus qr-slider${muted ? ' is-muted' : ''}" data-key="vol-${target}" data-slider="${target}" style="--v:${v}%">${iconHtml}<span class="qr-slider-track"><span class="qr-slider-fill"></span><span class="qr-slider-knob"></span></span><span class="qr-slider-val">${v}</span></div>`;
  }

  function volumeHtml() {
    const a = state.audio;
    if (!a) return T`<div class="qr-empty">${ICONS.volume}<span>Получаем состояние звука…</span></div>`;
    if (!a.ok) return `<div class="qr-empty">${ICONS.alert}<span>${esc(a.error || T("Не удалось получить громкость"))}</span></div>${row({ key: 'vol-retry', action: 'vol-retry', icon: ICONS.replay, title: T("Повторить") })}`;
    let h = T`<div class="qr-vol"><div class="qr-vol-label"><span>Общая громкость</span><span class="qr-vol-big${a.muted ? ' is-muted' : ''}" id="qr-vol-big">${a.volume}</span></div></div>`;
    h += slider('master', a.volume, a.muted, ICONS.volume);
    h += row({ key: 'vol-mute', action: 'mute', icon: ICONS.mute, title: T("Без звука"), sub: T("Отключить весь звук компьютера"), end: `<span class="qr-toggle${a.muted ? ' is-on' : ''}"></span>` });
    if (a.app) {
      h += T`<div class="qr-vol"><div class="qr-vol-label"><span>Громкость игры</span><span>${esc(a.app.name || '')}</span></div></div>`;
      h += slider('app', a.app.volume, a.app.muted, ICONS.gamepad);
    }
    return h;
  }

  async function loadAudio() {
    const res = await req('audio:get');
    state.audio = res.ok ? res : { ok: false, error: res.error };
    renderStatus();
    if (state.sheet === 'volume') {
      els.sheetSub.textContent = state.audio.ok && state.audio.device || '';
      renderSheet();
    }
  }

  function updateAudioUi() {
    const a = state.audio;
    if (!a || !a.ok) return;
    els.sheet.querySelectorAll('[data-slider]').forEach((el) => {
      const src = el.dataset.slider === 'app' ? a.app : a;
      if (!src) return;
      el.style.setProperty('--v', `${src.volume}%`);
      el.classList.toggle('is-muted', Boolean(src.muted));
      const val = el.querySelector('.qr-slider-val');
      if (val) val.textContent = String(src.volume);
    });
    const big = $('qr-vol-big');
    if (big) {big.textContent = String(a.volume);big.classList.toggle('is-muted', Boolean(a.muted));}
    const tg = els.sheet.querySelector('[data-key="vol-mute"] .qr-toggle');
    if (tg) tg.classList.toggle('is-on', Boolean(a.muted));
    renderStatus();
  }

  function adjustVolume(target, delta) {
    const a = state.audio;
    if (!a || !a.ok) return;
    const src = target === 'app' ? a.app : a;
    if (!src) return;
    const v = clamp(Math.round((src.volume + delta) / VOL_STEP) * VOL_STEP, 0, 100);
    if (v === src.volume) return;
    src.volume = v;
    if (src.muted && delta > 0) {src.muted = false;req('audio:mute', { target, muted: false });}
    updateAudioUi();
    clearTimeout(state.volTimers[target]);
    state.volTimers[target] = setTimeout(() => {req('audio:set', { target, volume: v });}, 90);
  }

  async function toggleMute() {
    const a = state.audio;
    if (!a || !a.ok) return;
    a.muted = !a.muted;
    updateAudioUi();
    const res = await req('audio:mute', { target: 'master', muted: a.muted });
    if (!res.ok) {a.muted = !a.muted;updateAudioUi();toast(T("Не удалось переключить звук"), res.error || '', 'error');}
  }

  function notifHtml() {
    const list = state.notifs;
    if (!list) return T`<div class="qr-empty">${ICONS.bell}<span>Загружаем уведомления…</span></div>`;
    if (!list.length) return T`<div class="qr-empty">${ICONS.bell}<span>Новых уведомлений нет</span></div>`;
    let h = row({ key: 'notif-clear', action: 'notif-clear', icon: ICONS.trash, title: T("Очистить все"), sub: T`Уведомлений: ${list.length}` });
    h += list.slice(0, 30).map((n, idx) => {
      const t = ['error', 'success', 'warn'].includes(n.type) ? n.type : 'info';
      const ic = t === 'error' || t === 'warn' ? ICONS.alert : t === 'success' ? ICONS.check : ICONS.info;
      return `<div class="qr-focus qr-row qr-notif t-${t}${n.read ? '' : ' is-new'}" data-key="n-${esc(n.id || idx)}"><span class="qr-row-ic">${ic}</span><span class="qr-row-text"><span class="qr-row-title">${esc(n.title)}</span>${n.text ? `<span class="qr-row-sub">${esc(n.text)}</span>` : ''}</span><span class="qr-notif-time">${esc(ago(n.at))}</span></div>`;
    }).join('');
    return h;
  }

  async function loadNotifs() {
    const res = await req('notifications:list');
    state.notifs = res.ok && Array.isArray(res.items) ? res.items : [];
    if (state.sheet === 'notifications') renderSheet();
    if (state.notifs.some((n) => !n.read)) req('notifications:read').then(() => setUnread(0));
  }

  async function clearNotifs() {
    const res = await req('notifications:clear');
    if (!res.ok) {toast(T("Не удалось очистить уведомления"), res.error || '', 'error');return;}
    state.notifs = [];
    setUnread(0);
    renderSheet(null);
  }

  function searchResults() {
    const q = state.query.trim().toLowerCase();
    if (!q || !state.library) return [];
    const scored = [];
    for (const g of state.library) {
      const t = String(g.title || '').toLowerCase();
      const at = t.indexOf(q);
      if (at < 0) continue;
      const wordStart = at === 0 || ' :-–'.includes(t[at - 1]);
      scored.push([at === 0 ? 0 : wordStart ? 1 : 2, t.length, g]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return scored.slice(0, 6).map((s) => s[2]);
  }

  function highlight(title, q) {
    const t = String(title || '');
    const at = q ? t.toLowerCase().indexOf(q.trim().toLowerCase()) : -1;
    if (at < 0) return esc(t);
    const len = q.trim().length;
    return `${esc(t.slice(0, at))}<b>${esc(t.slice(at, at + len))}</b>${esc(t.slice(at + len))}`;
  }

  function searchHtml() {
    const q = state.query;
    const runId = state.context && state.context.running ? state.context.running.gameId : null;
    const playerMode = state.textTarget === 'player';
    let h = playerMode ?
      `<div class="qr-search-field">${ICONS.search}<span class="qr-search-text">${T('Ввод в поле плеера')}</span></div><div class="qr-kbd">` :
      `<div class="qr-search-field">${ICONS.search}${q ? `<span class="qr-search-text">${esc(q)}</span><i class="qr-caret"></i>` : T("<i class=\"qr-caret\"></i><span class=\"qr-search-text is-placeholder\">Название игры</span>")}</div><div class="qr-kbd">`;
    KBD[state.kbd].forEach((line, r) => {
      Array.from(line).forEach((ch, c) => {h += `<div class="qr-focus qr-key" data-key="k-${r}-${c}" data-action="key" data-arg="${esc(ch)}">${esc(ch.toUpperCase())}</div>`;});
    });
    h += `<div class="qr-focus qr-key qr-key-w2" data-key="k-lang" data-action="lang">${state.kbd === 'ru' ? 'EN' : T("РУ")}</div>`;
    h += `<div class="qr-focus qr-key qr-key-w4" data-key="k-space" data-action="key" data-arg=" ">${ICONS.space}</div>`;
    h += `<div class="qr-focus qr-key qr-key-w2" data-key="k-back" data-action="backspace">${ICONS.backspace}</div>`;
    if (playerMode) h += `<div class="qr-focus qr-key qr-key-w3" data-key="k-enter" data-action="enter">${T('Ввод')}</div>`;
    h += T("<div class=\"qr-focus qr-key qr-key-w3\" data-key=\"k-clear\" data-action=\"clear\">Очистить</div></div><div class=\"qr-results\">");
    const note = (text) => `<div class="qr-row-sub" style="padding:12px 22px">${text}</div>`;
    if (playerMode) h += note(T('Текст вводится в активное поле плеера.'));
    else if (!state.library) h += note(T("Загружаем библиотеку…"));else
    if (!q.trim()) h += note(T`Введите название — в библиотеке игр: ${state.library.length}`);else
    {
      const list = searchResults();
      if (!list.length) h += note(T`Ничего не найдено по запросу «${esc(q.trim())}»`);
      for (const g of list) {
        const running = g.id === runId;
        h += row({ key: `r-${g.id}`, action: running ? 'resume' : 'switch', game: g.id, lead: thumb(g, running), title: highlight(g.title, q), sub: running ? T("<span class=\"qr-live\">Запущена</span>") : runId ? T("Переключиться на эту игру") : T("Запустить"), cls: 'qr-row-game' });
      }
    }
    return `${h}</div>`;
  }

  async function loadLibrary() {
    if (state.library) return;
    const res = await req('library:list');
    if (res.ok && Array.isArray(res.games)) state.library = res.games;else
    {
      const ctx = state.context || {};
      state.library = [ctx.running && { id: ctx.running.gameId, title: ctx.running.title, cover: ctx.running.cover }, ...(ctx.recent || [])].filter(Boolean);
    }
    if (state.sheet === 'search') renderSheet();
  }

  function setQuery(q) {
    state.query = q.slice(0, 40);
    renderSheet();
  }

  function typeKey(ch) {
    if (state.textTarget === 'player') {
      api.music('char', null, String(ch.charCodeAt(0)));
      return;
    }
    if (ch === ' ' && (!state.query || state.query.endsWith(' '))) return;
    setQuery(state.query + ch);
  }

  function backspace() {
    if (state.textTarget === 'player') {
      api.music('key:backspace');
      return;
    }
    if (state.query) setQuery(state.query.slice(0, -1));
  }

  function renderSheet(keepKey = currentKey()) {
    if (!state.sheet) return;
    let foot = '';
    if (state.sheet === 'volume') {
      els.sheetBody.innerHTML = volumeHtml();
      foot = hint('', '◀▶', T("Громкость")) + hint('g-cross', '', T("Выбрать")) + hint('g-circle', '', T("Назад"));
    } else if (state.sheet === 'notifications') {
      els.sheetBody.innerHTML = notifHtml();
      foot = hint('g-cross', '', T("Выбрать")) + hint('g-circle', '', T("Назад"));
    } else {
      els.sheetBody.innerHTML = searchHtml();
      foot = hint('g-cross', '', T("Ввести")) + hint('g-square', '', T("Стереть")) + hint('g-triangle', '', T("Пробел")) + hint('g-circle', '', T("Назад"));
    }
    els.sheetFoot.innerHTML = foot;
    collect(keepKey);
  }

  function openSheet(name) {
    if (!SHEETS[name]) return;
    state.sheetReturn = currentKey();
    state.sheet = name;
    els.sheetIcon.innerHTML = ICONS[SHEETS[name].icon];
    els.sheetTitle.textContent = SHEETS[name].title;
    els.sheetSub.textContent = '';
    els.sheetBody.dataset.off = '0';
    els.sheetBody.style.transform = '';
    els.sheet.classList.add('is-open');
    els.sheet.setAttribute('aria-hidden', 'false');
    els.body.classList.add('qr-sheet-open');
    renderSheet(null);
    if (name === 'volume') loadAudio();else
    if (name === 'notifications') loadNotifs();else
    loadLibrary();
  }

  function closeSheet() {
    if (!state.sheet) return;
    state.sheet = null;
    state.textTarget = '';
    els.sheet.classList.remove('is-open');
    els.sheet.setAttribute('aria-hidden', 'true');
    els.body.classList.remove('qr-sheet-open');
    collect(state.sheetReturn);
  }

  // ---------- focus & navigation ----------

  function currentKey() {
    const el = state.items[state.index];
    return el ? el.dataset.key || null : null;
  }

  function scopeEl() {
    return state.sheet ? els.sheet : pages[state.tab];
  }

  function collect(key) {
    state.items = Array.from(scopeEl().querySelectorAll('.qr-focus'));
    let idx = key ? state.items.findIndex((el) => el.dataset.key === key) : -1;
    if (idx < 0) idx = Math.max(0, state.items.findIndex((el) => el.getAttribute('aria-disabled') !== 'true'));
    setFocus(idx);
  }

  function setFocus(index) {
    document.querySelectorAll('.qr-focus.is-focused').forEach((el) => el.classList.remove('is-focused'));
    if (!state.items.length) {state.index = 0;return;}
    state.index = clamp(index, 0, state.items.length - 1);
    const el = state.items[state.index];
    el.classList.add('is-focused');
    ensureVisible(el);
  }

  /** Smoothly scrolls the list (transform) so the focused item stays in view. */
  function ensureVisible(el) {
    const inner = el.closest('.qr-scroll-inner');
    if (!inner || !inner.parentElement) return;
    const vh = inner.parentElement.clientHeight;
    const ir = inner.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const top = er.top - ir.top;
    const bottom = top + er.height;
    const pad = 18;
    let off = Number(inner.dataset.off || 0);
    if (top - off < pad) off = top - pad;else
    if (bottom - off > vh - pad) off = bottom - vh + pad;
    off = clamp(off, 0, Math.max(0, inner.scrollHeight - vh));
    inner.dataset.off = String(off);
    inner.style.transform = off ? `translateY(${-off}px)` : '';
  }

  function nearest(cur, dir, accept) {
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best = -1;
    let bestScore = Infinity;
    state.items.forEach((el, i) => {
      if (i === state.index || !accept(el)) return;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - ax;
      const dy = r.top + r.height / 2 - ay;
      let main;
      let cross;
      if (dir === 'up') {if (r.bottom > a.top + 4) return;main = -dy;cross = Math.abs(dx);} else
      if (dir === 'down') {if (r.top < a.bottom - 4) return;main = dy;cross = Math.abs(dx);} else
      if (dir === 'left') {if (r.right > a.left + 4) return;main = -dx;cross = Math.abs(dy);} else
      {if (r.left < a.right - 4) return;main = dx;cross = Math.abs(dy);}
      const score = main + cross * 2;
      if (score < bestScore) {bestScore = score;best = i;}
    });
    return best;
  }

  function move(dir) {
    const cur = state.items[state.index];
    if (!cur) return;
    if (cur.dataset.slider && (dir === 'left' || dir === 'right')) {
      adjustVolume(cur.dataset.slider, dir === 'right' ? VOL_STEP : -VOL_STEP);
      return;
    }
    // Stay inside the same block first (list, dock, keyboard), then jump to the nearest other one.
    const group = cur.closest(GROUPS);
    let best = nearest(cur, dir, (el) => el.closest(GROUPS) === group);
    if (best < 0) best = nearest(cur, dir, () => true);
    if (best >= 0) setFocus(best);
  }

  function renderMusic(key = currentKey()) {
    const services = { spotify: 'Spotify', soundcloud: 'SoundCloud' };
    const active = music.service;
    const track = music.track;
    const titles = { prev: T('Предыдущий трек'), toggle: T('Воспроизвести или приостановить'), next: T('Следующий трек') };
    const controls = Object.keys(titles).map(cmd => `<button class="qr-focus" data-key="${cmd}" data-action="music" data-arg="${cmd}" title="${titles[cmd]}">${cmd === 'toggle' ? track.playing ? ICONS.pause : ICONS.play : ICONS.next}</button>`).join('');
    const choice = Object.entries(services).map(([id, name]) => row({ key: id, action: 'music', arg: id, icon: ICONS[id], title: name,
      sub: id === active && music.shown ? T('Скрыть плеер') : T('Открыть плеер'), end: '›', cls: `qr-service ${id}` })).join('');
    const padRows = active ? row({ key: 'pad-cursor', action: 'music', arg: 'pad-cursor', icon: ICONS.gamepad,
      title: T('Курсор и клики'),
      sub: music.pad && music.mode === 'cursor' ? T('Активно · ○ выйти') : T('Двигать курсор, кликать, вводить текст'),
      end: music.pad && music.mode === 'cursor' ? '<span class="qr-live">ON</span>' : '›' }) +
      row({ key: 'pad-keys', action: 'music', arg: 'pad-keys', icon: ICONS.gamepad,
        title: T('Навигация Tab'),
        sub: music.pad && music.mode === 'keys' ? T('Активно · ○ выйти') : T('Переход по ссылкам и полям клавишей Tab'),
        end: music.pad && music.mode === 'keys' ? '<span class="qr-live">ON</span>' : '›' }) : '';
    const error = music.status === 'runtime' ? T('Не удалось запустить WebView2') : music.status === 'error' ? T('Плеер не загрузился. Проверьте соединение.') : '';
    const title = error || (music.status === 'loading' ? T('Загрузка плеера…') : track.title || services[active] || T('Моя музыка'));
    const subtitle = track.artist || (active && !error ? T('Сверните Quick Resume, чтобы слушать музыку во время игры.') : T('Войдите и выберите трек в плеере с помощью мыши и клавиатуры.'));
    $('qr-music').innerHTML = `<div class="qr-now ${active}"><div class="qr-wave">${Array.from({length: 44}, (_,i) => `<i style="height:${15 + 78 * Math.abs(Math.cos(i*.47)*Math.sin(i*2.2))}%"></i>`).join('')}</div>
      <strong>${esc(title)}</strong><span>${esc(subtitle)}</span>${active ? `<div class="qr-transport">${controls}</div>` : ''}</div>${choice}${padRows}` +
      (active ? row({key:'back',action:'music',arg:'back',title:T('Назад'),end:'←'}) + row({key:'reload',action:'music',arg:'reload',title:T('Перезагрузить плеер'),icon:ICONS.replay}) + row({key:'stop',action:'music',arg:'stop',title:T('Закрыть плеер'),icon:ICONS.close}) : '');
    if (state.tab === 'music') collect(key || 'spotify');
  }

  function setPad(mode) {
    // mode: 'cursor' (virtual mouse) | 'keys' (Tab navigation) | '' (off)
    music.pad = Boolean(mode);
    music.mode = mode || '';
    api.music(!mode ? 'pad:off' : mode === 'keys' ? 'pad:keys' : 'pad:cursor');
  }

  function musicAction(cmd) {
    if (cmd === 'pad-cursor' || cmd === 'pad-keys') {
      const mode = cmd === 'pad-keys' ? 'keys' : 'cursor';
      setPad(music.pad && music.mode === mode ? '' : mode);
      if (state.tab === 'music') renderMusic();
      return;
    }
    if (cmd === music.service && music.shown) cmd = 'hide';
    if (cmd === 'spotify' || cmd === 'soundcloud') {
      if (cmd !== music.service) Object.assign(music, { service: cmd, track: {}, status: 'loading' });
      music.shown = true;
    } else if (cmd === 'stop') { setPad(''); Object.assign(music, { service: '', shown: false, track: {}, status: '' }); }
    else if (cmd === 'hide') { setPad(''); music.shown = false; } else
    if (cmd === 'reload') music.status = 'loading';
    api.music(cmd, $('qr-panel').offsetLeft + $('qr-panel').offsetWidth);
    // The pane exists now: hand it the pad (also after a switch between services).
    if (cmd === 'spotify' || cmd === 'soundcloud') setPad('cursor');
    els.body.classList.toggle('with-player', music.shown);
    if (state.tab === 'music') renderMusic();
  }

  function moveInk() {
    const t = $('qr-tab-' + state.tab);
    els.ink.style.transform = `translateX(${t.offsetLeft + (t.offsetWidth - 40) / 2}px)`;
  }

  function setTab(tab) {
    if (!tabs.includes(tab)) return;
    if (tab !== 'music' && music.shown) musicAction('hide');
    if (state.tab !== tab) state.remembered[state.tab] = currentKey();
    state.tab = tab;
    els.body.dataset.tab = tab;
    const names = {home:'Quick Resume',capture:T('Захват и запись'),music:T('Музыка')};
    $('qr-heading').textContent = names[tab];
    for (const id of tabs) {
      const button = $('qr-tab-' + id);
      button.classList.toggle('is-active', tab === id);
      button.title = names[id];
      pages[id].inert = id !== tab;
    }
    if (tab === 'music') renderMusic('spotify');
    moveInk();
    const run = state.context && state.context.running;
    collect(state.remembered[tab] || (tab === 'home' ? run ? 'resume' : 'home' : tab === 'music' ? music.service || 'spotify' : 'shot'));
  }

  // ---------- actions ----------

  function press(el) {
    el.classList.add('is-pressed');
    setTimeout(() => el.classList.remove('is-pressed'), 130);
    if (el.classList.contains('qr-row') || el.classList.contains('qr-dock-btn')) {
      const r = document.createElement('span');
      r.className = 'qr-ripple';
      el.appendChild(r);
      setTimeout(() => r.remove(), 560);
    }
  }

  function launcherAction(action, gameId) {
    if (state.busy) return;
    // Closing the current game / switching is confirmed by the launcher itself (no double prompt).
    state.busy = true;
    api.action(action, gameId || null);
  }

  function activate() {
    const el = state.items[state.index];
    if (!el) return;
    if (el.getAttribute('aria-disabled') === 'true') {
      if (el.dataset.why) toast(el.dataset.why, '', 'error');
      return;
    }
    const action = el.dataset.action;
    if (!action) return;
    press(el);
    const arg = el.dataset.arg != null ? el.dataset.arg : null;
    const game = el.dataset.game || null;
    api.log({ level: 'info', message: 'action', action, gameId: game });
    if (action === 'resume' || action === 'home' || action === 'quit') launcherAction(action);else
    if (action === 'switch' && game) launcherAction('switch', game);else
    if (action === 'sheet') {state.textTarget = '';openSheet(arg);}else
    if (action === 'music') musicAction(arg);else
    if (action === 'screenshot') doScreenshot();else
    if (action === 'record') doRecord();else
    if (action === 'clips') doClips();else
    if (action === 'mute') toggleMute();else
    if (action === 'vol-retry') {state.audio = null;renderSheet(null);loadAudio();} else
    if (action === 'notif-clear') clearNotifs();else
    if (action === 'key') typeKey(arg || '');else
    if (action === 'backspace') backspace();else
    if (action === 'clear') setQuery('');else
    if (action === 'enter') api.music('key:enter');else
    if (action === 'lang') {state.kbd = state.kbd === 'ru' ? 'en' : 'ru';renderSheet();}
  }

  function back() {
    // The sheet is a modal on top of everything: B closes it first.
    if (state.sheet) return closeSheet();
    if (music.shown) return musicAction('hide');
    if (state.tab !== 'home') setTab('home');else
    if (state.open) api.dismiss();
  }

  function onButton(name) {
    if (name === 'cross') activate();else
    if (name === 'circle') back();else
    if (['l1','l2','r1','r2'].includes(name)) {
      if (!state.sheet) setTab(tabs[(tabs.indexOf(state.tab) + (name[0] === 'r' ? 1 : -1) + tabs.length) % tabs.length]);
    } else
    if (name === 'triangle') {if (state.sheet === 'search') typeKey(' ');else doScreenshot();} else
    if (name === 'square') {if (state.sheet === 'search') backspace();else doClips();}
  }

  // ---------- open / close ----------

  function applyContext(ctx) {
    if (ctx) state.context = ctx;
    if (ctx && ctx.language && window.XB && XB.I18n) {
      try { XB.I18n.setLang(ctx.language, { notify: false }); } catch { /* ignore */ }
    }
    const c = state.context || {};
    $('qr-player').textContent = c.profile?.name || '';
    renderGuide();
    if (c.capture && 'recording' in c.capture) {
      state.recording = c.capture.recording && c.capture.recording.since ? { since: c.capture.recording.since } : null;
    }
    if (Number.isFinite(c.unread)) setUnread(c.unread);
    applyRecording();
    renderAvatar();
    renderStatus();
  }

  function open(ctx) {
    $('qr-panel').setAttribute('aria-hidden', 'false');
    if (state.closeTimer) {clearTimeout(state.closeTimer);state.closeTimer = null;}
    applyContext(ctx);
    state.busy = false;
    state.capturing = false;
    state.primed = false;
    state.heldDir = null;
    if (state.sheet) {
      state.sheet = null;
      els.sheet.classList.remove('is-open');
      els.body.classList.remove('qr-sheet-open');
    }
    state.notifs = null;
    state.library = null;
    state.query = '';
    state.remembered = {};
    renderHome(true);
    renderCapture(true);
    state.tab = 'home';
    setTab('home');
    tick();
    loadAudio();
    els.body.classList.remove('qr-closing');
    if (!state.open) {
      state.open = true;
      // Next frames so the entrance animations run after the window became visible.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!state.open) return;
        els.body.classList.add('qr-open');
        moveInk();
      }));
    }
  }

  function close() {
    $('qr-panel').setAttribute('aria-hidden', 'true');
    if (music.shown) musicAction('hide');
    if (!state.open) {api.hidden();return;}
    state.open = false;
    state.heldDir = null;
    els.body.classList.add('qr-closing');
    els.body.classList.remove('qr-open');
    if (state.closeTimer) clearTimeout(state.closeTimer);
    state.closeTimer = setTimeout(() => {
      state.closeTimer = null;
      els.body.classList.remove('qr-closing');
      if (!state.open) api.hidden();
    }, CLOSE_ANIM_MS);
  }

  // ---------- controller input (forwarded by the launcher) ----------

  function dirFrom(msg) {
    const b = msg.b || {};
    if (b.left) return 'left';
    if (b.right) return 'right';
    if (b.up) return 'up';
    if (b.down) return 'down';
    const ax = Number(msg.lx) || 0;
    const ay = Number(msg.ly) || 0;
    if (Math.abs(ax) > STICK_DEADZONE || Math.abs(ay) > STICK_DEADZONE) {
      if (Math.abs(ax) >= Math.abs(ay)) return ax > 0 ? 'right' : 'left';
      return ay > 0 ? 'down' : 'up';
    }
    return null;
  }

  function handleDir(dir) {
    const now = Date.now();
    if (dir !== state.heldDir) {
      state.heldDir = dir;
      if (dir) {move(dir);state.nextRepeatAt = now + REPEAT_DELAY_MS;}
    } else if (dir && now >= state.nextRepeatAt) {
      move(dir);
      state.nextRepeatAt = now + REPEAT_RATE_MS;
    }
  }

  function padKey(name) {
    const key = name === 'left' ? 'shift-tab' : name === 'right' ? 'tab' : PAD_KEYS[name] || name;
    api.music('key:' + key);
  }

  /** Pad while the player pane is open: cursor mode drives the page like a mouse, keys mode sends keys. */
  function padInput(b, dir) {
    // The on-screen keyboard sheet is navigated by the normal guide logic.
    if (state.sheet) return;
    const pressed = (name) => {
      const v = Boolean(b[name]);
      const hit = v && !state.prev[name];
      state.prev[name] = v;
      return hit;
    };
    if (pressed('circle')) {
      setPad('');
      state.heldDir = null;
      renderMusic();
      return;
    }
    if (music.mode === 'keys') {
      for (const name of Object.keys(PAD_KEYS)) if (pressed(name)) padKey(name);
      if (dir !== state.heldDir) {
        state.heldDir = dir;
        if (dir) {padKey(dir);state.nextRepeatAt = Date.now() + REPEAT_DELAY_MS;}
      }
      return;
    }
    // Cursor mode: buttons act on the player page, the interval moves the cursor.
    if (pressed('cross')) api.music('click');
    if (pressed('triangle')) api.music('toggle');
    if (pressed('l1')) api.music('prev');
    if (pressed('r1')) api.music('next');
    for (const name of ['l2', 'r2']) state.prev[name] = Boolean(b[name]);
    if (pressed('square')) {
      // Gamepad keyboard: the overlay keys are sent to the focused field of the page.
      state.textTarget = 'player';
      state.query = '';
      openSheet('search');
      return;
    }
    state.heldDir = dir;
  }

  function onInput(msg) {
    if (!state.open || !msg) return;
    state.lastInput = msg;
    const b = msg.b || {};
    const dir = dirFrom(msg);
    if (!state.primed) {
      // Buttons/directions already held when the panel opened are not new presses.
      state.primed = true;
      BUTTONS.forEach((n) => {state.prev[n] = Boolean(b[n]);});
      state.prev.circle = Boolean(b.circle);
      state.heldDir = dir;
      state.nextRepeatAt = Date.now() + REPEAT_DELAY_MS;
      return;
    }
    if (music.pad && music.shown && !state.sheet) {padInput(b, dir);return;}
    for (const name of BUTTONS) {
      const v = Boolean(b[name]);
      const pressed = v && !state.prev[name];
      state.prev[name] = v;
      if (pressed) onButton(name);
    }
    handleDir(dir);
  }

  // The bridge may only report changes: keep repeating a held direction on our own clock.
  setInterval(() => {
    if (!state.open || !state.primed || !state.lastInput) return;
    if (music.pad && music.shown) {
      if (state.sheet) return;
      if (music.mode === 'cursor') {
        const msg = state.lastInput;
        const now = Date.now();
        let dx = 0;
        let dy = 0;
        if (state.heldDir === 'left') dx -= 22;else
        if (state.heldDir === 'right') dx += 22;else
        if (state.heldDir === 'up') dy -= 22;else
        if (state.heldDir === 'down') dy += 22;
        const ax = Number(msg.lx) || 0;
        const ay = Number(msg.ly) || 0;
        if (Math.abs(ax) > 0.25) dx += ax * 18;
        if (Math.abs(ay) > 0.25) dy += ay * 18;
        if (dx || dy) api.music('move', null, `${Math.round(dx)} ${Math.round(dy)}`);
        const b = msg.b || {};
        if ((b.l2 || b.r2) && now >= (state.scrollAt || 0)) {
          state.scrollAt = now + 150;
          api.music('scroll', null, b.l2 ? '-280' : '280');
        }
        return;
      }
      if ((state.heldDir === 'up' || state.heldDir === 'down') && Date.now() >= state.nextRepeatAt) {
        padKey(state.heldDir);
        state.nextRepeatAt = Date.now() + 140;
      }
      return;
    }
    if (!state.heldDir) return;
    handleDir(dirFrom(state.lastInput));
  }, 50);
  setInterval(tick, 1000);

  // ---------- messages from the overlay process ----------

  api.onMessage((msg) => {
    if (!msg || !msg.t) return;
    if (msg.t === 'music') {
      if (msg.track) music.track = msg.track;
      if (msg.status === 'unavailable') return toast(T('Выберите трек в плеере'), '', 'error');
      if (msg.status === 'hidden' || msg.status === 'runtime') {
        music.shown = false;
        music.pad = false;
        els.body.classList.remove('with-player');
      }
      if (msg.status === 'runtime') Object.assign(music, { service:'', track:{} });
      if (msg.status && msg.status !== 'hidden') music.status = msg.status;
      if (state.tab === 'music') renderMusic();
    } else if (msg.t === 'open') open(msg.context);else
    if (msg.t === 'close') close();else
    if (msg.t === 'input') onInput(msg.msg);else
    if (msg.t === 'context') {
      const k = currentKey();
      applyContext(msg.context || null);
      if (!state.open) return;
      const changed = renderHome(false) | renderCapture(false);
      if (changed && !state.sheet) collect(k);
    } else if (msg.t === 'notify' && msg.item) {
      setUnread(state.unread + 1);
      if (state.notifs) state.notifs.unshift(msg.item);
      if (state.sheet === 'notifications') renderSheet();else
      if (state.open && !msg.item.silent) toast(msg.item.title || T("Уведомление"), msg.item.text || '', msg.item.type === 'error' ? 'error' : 'success');
    } else if (msg.t === 'recording') {
      state.recording = msg.recording && msg.recording.since ? { since: msg.recording.since } : null;
      applyRecording();
      if (state.open) refreshCapture();
    }
  });

  // ---------- init ----------

  document.querySelectorAll('[data-icon]').forEach((el) => {el.innerHTML = ICONS[el.dataset.icon] || '';});
  els.tabHome.innerHTML = ICONS.guide;
  els.tabCapture.innerHTML = ICONS.capture;
  $('qr-tab-music').innerHTML = ICONS.music;
  document.addEventListener('click', e => {
    if (!state.open) return;
    const tab = e.target.closest('.qr-tab');
    if (tab && !state.sheet) return setTab(tab.dataset.tab);
    const index = state.items.indexOf(e.target.closest('.qr-focus'));
    if (index >= 0) {setFocus(index);activate();}
    else if (e.target === $('qr-scrim')) back();
  });
  $('qr-panel').addEventListener('wheel', e => {if (state.open && e.deltaY) move(e.deltaY > 0 ? 'down' : 'up');});
  renderGuide();
  renderStatus();
  moveInk();
  tick();
})();
