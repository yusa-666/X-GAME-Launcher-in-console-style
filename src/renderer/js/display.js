/* X-GAME — screen resolution and refresh rate (Settings → Interface), with a 10-second confirmation. */
(function () {
  const XB = window.XB = window.XB || {};
  const icon = (n, c) => XB.icon(n, c);
  const App = () => XB.App;
  const Sound = () => XB.Sound || XB.sound;
  const api = () => window.xbox.display;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const LAYER = 'display-confirm';
  const res = (m) => `${m.w}×${m.h}`;

  const Display = {
    info: null,
    loading: false,
    error: '',
    sel: null, // { w, h, hz } chosen in the card, applied with «Применить»
    timer: null,

    rerender(key) {
      if (App().S.tab === 'settings') App().refreshBase(key);
    },

    async load() {
      if (this.loading) return;
      this.loading = true;
      let r;
      try {r = await api().list();} catch (err) {r = { ok: false, error: String(err && err.message || err) };}
      this.loading = false;
      if (r && r.ok) {
        this.info = r;
        this.error = '';
        if (!this.sel) this.sel = { ...r.current };
      } else {
        this.error = r && r.error || T("Не удалось получить режимы экрана");
      }
      this.rerender();
    },

    resolutions() {
      const seen = new Set();
      return (this.info && this.info.modes || []).filter((m) => {const k = res(m);if (seen.has(k)) return false;seen.add(k);return true;});
    },

    rates(w, h) {
      return [...new Set((this.info && this.info.modes || []).filter((m) => m.w === w && m.h === h).map((m) => m.hz))].sort((a, b) => b - a);
    },

    cardHTML() {
      if (!this.info && !this.loading && !this.error) setTimeout(() => this.load(), 0);
      const head = T`<div class="set-card-title">${icon('monitor')}<span>Разрешение и частота экрана</span></div>
        <div class="set-card-sub">Новый режим применяется сразу. Если не подтвердить его за 10 секунд, вернётся прежний — даже если изображение пропало.</div>`;
      if (!this.info) {
        const body = this.error ? T
        `<div class="set-note">${esc(this.error)}</div><div class="set-actions"><button type="button" class="btn btn-soft" data-focus="set-disp-retry" data-action="displayReload">${icon('refresh')}<span>Повторить</span></button></div>` : T("<div class=\"cleanup-loading\"><span class=\"spinner\"></span><span>Получаем режимы монитора…</span></div>");

        return `<div class="set-card">${head}${body}</div>`;
      }
      const cur = this.info.current;
      const sel = this.sel || cur;
      const resChips = this.resolutions().map((m) => `<button type="button" class="filter-chip${m.w === sel.w && m.h === sel.h ? ' active' : ''}" data-focus="set-disp-r-${m.w}x${m.h}" data-action="displayPickRes" data-arg="${m.w}x${m.h}"><span>${res(m)}</span>${m.w === cur.w && m.h === cur.h ? T("<span class=\"count\">сейчас</span>") : ''}</button>`).join('');
      const hzChips = this.rates(sel.w, sel.h).map((hz) => T`<button type="button" class="filter-chip${hz === sel.hz ? ' active' : ''}" data-focus="set-disp-hz-${hz}" data-action="displayPickHz" data-arg="${hz}"><span>${hz} Гц</span></button>`).join('');
      const changed = sel.w !== cur.w || sel.h !== cur.h || sel.hz !== cur.hz;
      return T`<div class="set-card">${head}
        <div class="set-row"><div class="set-row-text"><div class="set-row-title">Текущий режим</div><div class="set-row-desc">${res(cur)} · ${cur.hz} Гц</div></div></div>
        <div class="set-row"><div class="set-row-text"><div class="set-row-title">Разрешение</div></div></div>
        <div class="filter-row" style="flex-wrap:wrap">${resChips}</div>
        <div class="set-row"><div class="set-row-text"><div class="set-row-title">Частота обновления</div></div></div>
        <div class="filter-row" style="flex-wrap:wrap">${hzChips}</div>
        <div class="set-actions" style="padding-top:.4rem">
          <button type="button" class="btn ${changed ? 'btn-primary' : 'btn-soft'}" data-focus="set-disp-apply" data-action="displayApply"${changed ? '' : ' aria-disabled="true"'}>${icon('check')}<span>Применить ${esc(res(sel))} · ${sel.hz} Гц</span></button>
          <button type="button" class="btn btn-ghost" data-focus="set-disp-reload" data-action="displayReload">${icon('refresh')}<span>Обновить список</span></button>
        </div>
      </div>`;
    },

    // ---------- confirmation (10 s countdown, the main process reverts on its own as well) ----------

    startCountdown(deadline) {
      clearInterval(this.timer);
      const tick = () => {
        const inst = XB.Overlays.instance(LAYER);
        if (!inst) {clearInterval(this.timer);return;}
        const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        const el = inst.root.querySelector('[data-disp-left]');
        if (el) el.textContent = String(left);
        const bar = inst.root.querySelector('[data-disp-bar]');
        if (bar) bar.style.transform = `scaleX(${Math.max(0, (deadline - Date.now()) / 10000)})`;
        if (left <= 0) clearInterval(this.timer);
      };
      tick();
      this.timer = setInterval(tick, 200);
    },

    closeConfirm() {
      clearInterval(this.timer);
      if (XB.Overlays.instance(LAYER)) XB.Overlays.close(LAYER);
    },

    onReverted(p) {
      const wasOpen = Boolean(XB.Overlays.instance(LAYER));
      this.closeConfirm();
      if (this.info && p && p.mode) this.info.current = p.mode;
      if (p && p.mode) this.sel = { ...p.mode };
      if (wasOpen || p && p.reason === 'timeout') App().toast(T("Прежний режим экрана восстановлен"), 'info', p && p.reason === 'timeout' ? T("Изменения не были подтверждены за 10 секунд") : '');
      this.rerender('set-disp-apply');
    }
  };

  XB.Display = Display;

  XB.Overlays.specs[LAYER] = {
    className: 'modal-layer',
    render: (_root, p) => T`<div class="modal-backdrop"></div>
      <div class="modal modal-sm">
        <div class="modal-head"><div><h2>Сохранить этот режим экрана?</h2><p class="modal-sub">${esc(res(p.mode))} · ${p.mode.hz} Гц. Прежний режим (${esc(res(p.previous))} · ${p.previous.hz} Гц) вернётся через <b data-disp-left>10</b> с.</p></div></div>
        <div style="height:.3rem;margin:0 1.4rem;border-radius:999px;background:rgba(255,255,255,.12);overflow:hidden"><div data-disp-bar style="height:100%;background:var(--focus);transform-origin:0 50%;transition:transform .2s linear"></div></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-focus="disp-revert" data-action="displayRevert">Вернуть прежний</button>
          <button type="button" class="btn btn-primary" data-focus="disp-keep" data-action="displayConfirm" data-autofocus>Сохранить</button>
        </div>
      </div>`,
    onBack() {XB.Actions.displayRevert();return true;}
  };

  XB.Actions = Object.assign(XB.Actions || {}, {
    displayReload() {Sound().play('select');Display.info = null;Display.sel = null;Display.error = '';Display.load();},

    displayPickRes(arg) {
      const [w, h] = String(arg || '').split('x').map(Number);
      const rates = Display.rates(w, h);
      if (!rates.length) return;
      const keep = Display.sel && rates.includes(Display.sel.hz) ? Display.sel.hz : rates[0];
      Display.sel = { w, h, hz: keep };
      Sound().play('select');
      Display.rerender(`set-disp-r-${w}x${h}`);
    },

    displayPickHz(arg) {
      if (!Display.sel) return;
      Display.sel = { ...Display.sel, hz: Number(arg) };
      Sound().play('select');
      Display.rerender(`set-disp-hz-${Number(arg)}`);
    },

    async displayApply() {
      const sel = Display.sel;
      const cur = Display.info && Display.info.current;
      if (!sel || !cur || sel.w === cur.w && sel.h === cur.h && sel.hz === cur.hz) return;
      Sound().play('select');
      let r;
      try {r = await api().apply(sel);} catch (err) {r = { ok: false, error: String(err && err.message || err) };}
      if (!r || !r.ok) {
        Sound().play('error');
        App().toast(T("Не удалось сменить режим экрана"), 'error', r && r.error || '');
        return;
      }
      if (r.unchanged) return;
      Display.info.current = r.mode;
      XB.Overlays.open(LAYER, { mode: r.mode, previous: r.previous }, 'disp-keep');
      Display.startCountdown(r.deadline || Date.now() + 10000);
    },

    async displayConfirm() {
      Display.closeConfirm();
      const r = await api().confirm().catch(() => null);
      if (r && r.ok) {
        Sound().play('select');
        App().toast(T`Режим экрана сохранён: ${res(r.mode)} · ${r.mode.hz} Гц`, 'success');
      } else {
        App().toast(T("Время подтверждения истекло"), 'info', T("Прежний режим уже восстановлен"));
      }
      Display.rerender('set-disp-apply');
    },

    async displayRevert() {
      Sound().play('back');
      Display.closeConfirm();
      await api().revert().catch(() => null);
    }
  });

  window.addEventListener('DOMContentLoaded', () => {
    try {window.xbox.on('display:reverted', (p) => Display.onReverted(p));} catch {/* ignore */}
  });
})();