/* X-GAME — «Мультимедиа»: screenshots and clips made by the built-in capture (captures gallery). */
(function () {
  const XB = window.XB = window.XB || {};
  const icon = (n, c) => XB.icon(n, c);
  const glyph = (n) => XB.glyph(n);
  const Sound = () => XB.Sound || XB.sound;
  const App = () => XB.App;
  const xbox = () => window.xbox;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const FILTERS = [['all', T("Все")], ['screenshot', T("Скриншоты")], ['video', T("Видео")]];
  const VIEW = 'media-view';
  const SEEK_SEC = 10;

  const p2 = (n) => String(n).padStart(2, '0');

  const fmtSize = (bytes) => {
    const b = Number(bytes) || 0;
    if (b < 1024) return T`${b} Б`;
    if (b < 1024 * 1024) return T`${(b / 1024).toFixed(0)} КБ`;
    if (b < 1024 * 1024 * 1024) return T`${(b / 1024 / 1024).toFixed(1)} МБ`;
    return T`${(b / 1024 / 1024 / 1024).toFixed(2)} ГБ`;
  };

  const fmtDate = (at) => {
    const d = new Date(Number(at) || Date.now());
    return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };

  const fmtTime = (sec) => {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    return h ? `${h}:${p2(m)}:${p2(s % 60)}` : `${m}:${p2(s % 60)}`;
  };

  const baseUrl = (u) => String(u || '').split('#')[0];
  const finiteDuration = (v) => v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;

  /** Unloads a <video> so Windows releases the file (a playing or preloaded video keeps it locked). */
  const unloadVideo = (v) => {
    try {v.pause();v.removeAttribute('src');v.load();} catch {/* ignore */}
  };

  /**
   * MediaRecorder files carry no duration in their header: Chromium reports Infinity, so the progress bar and
   * seeking do not work. Seeking far past the end makes the decoder scan the file and report the real length.
   */
  const fixDuration = (v) => new Promise((resolve) => {
    if (finiteDuration(v)) {resolve();return;}
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      v.removeEventListener('durationchange', check);
      v.removeEventListener('timeupdate', check);
      v.__fixing = false;
      try {v.currentTime = 0;} catch {/* ignore */}
      resolve();
    };
    const check = () => {if (finiteDuration(v)) finish();};
    v.__fixing = true;
    v.addEventListener('durationchange', check);
    v.addEventListener('timeupdate', check);
    try {v.currentTime = 1e101;} catch {finish();return;}
    setTimeout(finish, 3000);
  });

  const Media = {
    loading: false,
    pending: false,
    deleting: false,

    state() {
      const S = App().S;
      if (!S.media) S.media = { items: [], root: '', loaded: false, error: '' };
      return S.media;
    },

    filter() {
      return App().S.mediaFilter || 'all';
    },

    /** Items shown for the active filter, newest first (the order comes from the main process). */
    visible() {
      const f = this.filter();
      const items = this.state().items || [];
      return f === 'all' ? items : items.filter((m) => m.type === f);
    },

    item(id) {
      return (this.state().items || []).find((m) => m.id === id) || null;
    },

    /** The item shown after `id` disappears: the next one, or the previous one at the end of the list. */
    neighbour(id) {
      const list = this.visible();
      const idx = list.findIndex((m) => m.id === id);
      if (idx < 0) return null;
      return list[idx + 1] || list[idx - 1] || null;
    },

    dropLocal(id) {
      const st = this.state();
      st.items = (st.items || []).filter((m) => m.id !== id);
    },

    /** Loads the list from the main process; re-renders the tab when it is open. */
    async refresh() {
      if (this.loading) {this.pending = true;return;}
      this.loading = true;
      let res;
      try {res = await xbox().media.list();} catch (err) {res = { ok: false, items: [], error: err && err.message ? err.message : String(err) };}
      this.loading = false;
      const S = App().S;
      const prev = this.state();
      S.media = {
        items: res && res.ok ? res.items || [] : prev.items,
        root: res && res.ok ? res.root || '' : prev.root,
        loaded: true,
        error: res && res.ok ? '' : res && res.error || T("Не удалось загрузить список")
      };
      if (S.tab === 'media') App().refreshBase();
      if (this.pending) {this.pending = false;this.refresh();}
    },

    /** Called when a new capture appears or one is deleted. */
    onChanged(info) {
      if (info && info.removed) {
        const next = this.neighbour(info.removed);
        this.dropLocal(info.removed);
        this.showAfterRemove(info.removed, next && next.id);
      }
      this.refresh();
    },

    /** Unloads every <video> (grid thumbnails and the viewer) that reads this file. */
    releaseFile(url) {
      const target = baseUrl(url);
      if (!target) return;
      document.querySelectorAll('video').forEach((v) => {
        if (baseUrl(v.getAttribute('src') || v.currentSrc) === target) unloadVideo(v);
      });
    },

    // ---------- tab view ----------

    cardHtml(m) {
      const isVideo = m.type === 'video';
      const thumb = isVideo ?
      `<video class="media-thumb" src="${esc(m.url)}#t=0.1" preload="metadata" muted playsinline tabindex="-1"></video>` :
      `<img class="media-thumb" src="${esc(m.url)}" alt="" loading="lazy" decoding="async">`;
      const badge = isVideo ? T
      `<span class="media-badge media-badge-video">${icon('play')}<span>Видео</span></span>` : T
      `<span class="media-badge">${icon('image')}<span>Снимок</span></span>`;
      return `<button type="button" class="media-card" data-focus="media-${esc(m.id)}" data-action="mediaOpen" data-arg="${esc(m.id)}">
        <span class="media-art">${thumb}${badge}</span>
        <span class="media-meta"><span class="media-game">${esc(m.game || 'X-GAME')}</span><span class="media-sub"><span>${esc(fmtDate(m.at))}</span><span>${esc(fmtSize(m.size))}</span></span></span>
      </button>`;
    },

    html() {
      const m = this.state();
      const f = this.filter();
      const items = m.items || [];
      const counts = { all: items.length, screenshot: 0, video: 0 };
      for (const it of items) counts[it.type] = (counts[it.type] || 0) + 1;
      const chips = FILTERS.map(([id, label]) => `<button type="button" class="filter-chip${f === id ? ' active' : ''}" data-focus="media-filter-${id}" data-action="mediaFilter" data-arg="${id}"><span>${esc(label)}</span><span class="count">${counts[id] || 0}</span></button>`).join('');
      const list = this.visible();
      let body;
      if (!m.loaded) {
        body = T`<div class="cleanup-loading"><span class="spinner"></span><span>Загружаем медиафайлы…</span></div>`;
      } else if (m.error && !items.length) {
        body = T`<div class="empty"><span class="ic">${icon('alert')}</span><div class="empty-title">Не удалось загрузить медиафайлы</div><div class="empty-text">${esc(m.error)}</div></div>`;
      } else if (!list.length) {
        const all = !items.length;
        const title = all ? T("Здесь пока пусто") : f === 'video' ? T("Видео пока нет") : f === 'screenshot' ? T("Скриншотов пока нет") : T("Ничего не найдено");
        const text = all ? T("Во время игры нажмите Share на геймпаде, откройте вкладку «Захват» и сделайте снимок экрана или начните запись. Всё сохранённое появится здесь.") : T("Переключите фильтр, чтобы увидеть остальные файлы.");


        body = `<div class="empty"><span class="ic">${icon('image')}</span><div class="empty-title">${title}</div><div class="empty-text">${text}</div></div>`;
      } else {
        body = `<div class="media-grid">${list.map((it) => this.cardHtml(it)).join('')}</div>`;
      }
      return T`<div class="page-head">
          <div><h1 class="page-title">Мультимедиа</h1><div class="page-sub">${items.length ? T`${items.length} файлов · скриншоты ${counts.screenshot} · видео ${counts.video}` : T("Скриншоты и видеозаписи игр")}</div></div>
          <div class="page-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-focus="media-refresh" data-action="mediaRefresh">${icon('refresh')}<span>Обновить</span></button>
            <button type="button" class="btn btn-ghost btn-sm" data-focus="media-folder" data-action="mediaFolder">${icon('folder')}<span>Открыть папку</span></button>
          </div>
        </div>
        <div class="filter-row">${chips}</div>
        ${body}`;
    },

    // ---------- viewer overlay ----------

    viewerHtml(p) {
      const list = this.visible();
      const idx = list.findIndex((m) => m.id === p.id);
      const m = idx >= 0 ? list[idx] : this.item(p.id);
      if (!m) {
        return T`<div class="mv-backdrop" data-action="mediaClose"></div>
        <div class="mv-stage"><div class="mv-empty"><div class="empty-title">Файл больше не доступен</div><div class="mv-foot"><button type="button" class="btn btn-primary" data-focus="mv-close" data-action="mediaClose" data-autofocus>Закрыть</button></div></div></div>`;
      }
      const isVideo = m.type === 'video';
      const media = isVideo ?
      `<video class="mv-media mv-video" src="${esc(m.url)}" preload="auto" playsinline></video>` :
      `<img class="mv-media mv-image" src="${esc(m.url)}" alt="" decoding="async">`;
      const many = list.length > 1;
      const count = many && idx >= 0 ? `<span class="mv-pos">${idx + 1} / ${list.length}</span>` : '';
      const player = isVideo ?
      `<div class="mv-player">
            <span class="mv-time" data-mv-time>0:00</span>
            <div class="mv-progress" data-mv-progress><div class="mv-progress-fill" data-mv-fill></div></div>
            <span class="mv-time mv-time-end" data-mv-dur>--:--</span>
          </div>` :
      '';
      const videoBtns = isVideo ? T
      `<button type="button" class="btn btn-ghost mv-btn" data-focus="mv-back" data-action="mediaSeek" data-arg="-${SEEK_SEC}"><span>−${SEEK_SEC} с</span></button>
            <button type="button" class="btn btn-soft mv-btn mv-play" data-focus="mv-play" data-action="mediaPlay" data-autofocus><span class="mv-ic-play">${icon('play')}</span><span class="mv-ic-pause"></span><span data-mv-play-label>Воспроизвести</span></button>
            <button type="button" class="btn btn-ghost mv-btn" data-focus="mv-fwd" data-action="mediaSeek" data-arg="${SEEK_SEC}"><span>+${SEEK_SEC} с</span></button>
            <span class="mv-sep"></span>` :
      '';
      return T`<div class="mv-backdrop" data-action="mediaClose"></div>
        <div class="mv-stage">
          <div class="mv-head">
            <div class="mv-titles"><div class="mv-title">${esc(m.game || 'X-GAME')}</div><div class="mv-sub">${esc(m.file || '')} · ${esc(fmtDate(m.at))} · ${esc(fmtSize(m.size))}${isVideo ? T(" · видео") : T(" · скриншот")}</div></div>
            ${count}
          </div>
          <div class="mv-frame mv-loading">
            ${media}
            <div class="mv-status"><span class="spinner"></span><span>Загрузка…</span></div>
            <div class="mv-error">${icon('alert')}<span>Не удалось открыть файл</span></div>
          </div>
          ${player}
          <div class="mv-foot">
            ${videoBtns}
            <button type="button" class="btn btn-ghost mv-btn" data-focus="mv-prev" data-action="mediaPrev"${many ? '' : ' aria-disabled="true"'}>${icon('play', 'mv-ic-flip')}<span>Предыдущее</span></button>
            <button type="button" class="btn btn-ghost mv-btn" data-focus="mv-next" data-action="mediaNext"${many ? '' : ' aria-disabled="true"'}><span>Следующее</span>${icon('play')}</button>
            <span class="mv-spacer"></span>
            <button type="button" class="btn btn-danger mv-btn" data-focus="mv-delete" data-action="mediaDelete">${icon('trash')}<span>Удалить</span></button>
            <button type="button" class="btn btn-primary mv-btn" data-focus="mv-close" data-action="mediaClose"${isVideo ? '' : ' data-autofocus'}>${glyph('circle')}<span>Закрыть</span></button>
          </div>
        </div>`;
    },

    afterViewer(root) {
      root.classList.remove('mv-playing');
      const frame = root.querySelector('.mv-frame');
      if (!frame) return;
      const loaded = () => frame.classList.remove('mv-loading');
      const failed = () => {frame.classList.remove('mv-loading');frame.classList.add('mv-failed');};

      const img = root.querySelector('img.mv-media');
      if (img) {
        if (img.complete && img.naturalWidth) loaded();else
        {
          img.addEventListener('load', loaded, { once: true });
          img.addEventListener('error', failed, { once: true });
        }
        return;
      }

      const v = root.querySelector('video.mv-media');
      if (!v) return;
      const timeEl = root.querySelector('[data-mv-time]');
      const durEl = root.querySelector('[data-mv-dur]');
      const fill = root.querySelector('[data-mv-fill]');
      const bar = root.querySelector('[data-mv-progress]');
      const label = root.querySelector('[data-mv-play-label]');
      const update = () => {
        if (v.__fixing) return;
        const d = finiteDuration(v);
        const t = Math.min(v.currentTime || 0, d || Infinity);
        if (fill) fill.style.transform = `scaleX(${d ? Math.min(1, t / d) : 0})`;
        if (timeEl) timeEl.textContent = fmtTime(t);
        if (durEl) durEl.textContent = d ? fmtTime(d) : '--:--';
        const playing = !v.paused && !v.ended;
        root.classList.toggle('mv-playing', playing);
        if (label) label.textContent = playing ? T("Пауза") : v.ended ? T("Сначала") : T("Воспроизвести");
      };
      ['timeupdate', 'play', 'pause', 'ended', 'durationchange', 'seeked'].forEach((e) => v.addEventListener(e, update));
      v.addEventListener('error', () => {if (v.getAttribute('src')) failed();});
      v.addEventListener('click', () => this.togglePlay());
      if (bar) {
        bar.addEventListener('click', (e) => {
          const d = finiteDuration(v);
          if (!d) return;
          const r = bar.getBoundingClientRect();
          v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d;
        });
      }
      v.addEventListener('loadedmetadata', async () => {
        await fixDuration(v);
        if (!v.isConnected || !v.getAttribute('src')) return;
        loaded();
        update();
        v.play().catch(() => update());
      }, { once: true });
    },

    viewerVideo() {
      const inst = XB.Overlays.instance(VIEW);
      return inst ? inst.root.querySelector('video.mv-media') : null;
    },

    togglePlay() {
      const v = this.viewerVideo();
      if (!v || v.__fixing) return;
      Sound().play('select');
      if (v.paused || v.ended) {
        if (v.ended) v.currentTime = 0;
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    },

    seek(delta) {
      const v = this.viewerVideo();
      if (!v || v.__fixing) return;
      const d = finiteDuration(v);
      if (!d) return;
      Sound().play('select');
      v.currentTime = Math.max(0, Math.min(d - 0.05, (v.currentTime || 0) + delta));
    },

    stopPlayback() {
      const inst = XB.Overlays.instance(VIEW);
      if (!inst) return;
      inst.root.querySelectorAll('video').forEach(unloadVideo);
    },

    initialKey(id) {
      const m = this.item(id);
      return m && m.type === 'video' ? 'mv-play' : 'mv-close';
    },

    openViewer(id) {
      Sound().play('select');
      XB.Overlays.open(VIEW, { id }, this.initialKey(id));
    },

    closeViewer() {
      if (!XB.Overlays.instance(VIEW)) return;
      this.stopPlayback();
      XB.Overlays.close(VIEW);
    },

    show(id) {
      const inst = XB.Overlays.instance(VIEW);
      if (!inst) return;
      this.stopPlayback();
      inst.params.id = id;
      XB.Overlays.rerender(VIEW, this.initialKey(id));
    },

    /** After a file is deleted the viewer moves to its neighbour, or closes when nothing is left. */
    showAfterRemove(removedId, nextId) {
      const inst = XB.Overlays.instance(VIEW);
      if (!inst || inst.params.id !== removedId) return;
      if (nextId && this.item(nextId)) this.show(nextId);else
      this.closeViewer();
    },

    step(delta) {
      const inst = XB.Overlays.instance(VIEW);
      if (!inst) return;
      const list = this.visible();
      const idx = list.findIndex((m) => m.id === inst.params.id);
      if (idx < 0 || list.length < 2) return;
      const next = list[(idx + delta + list.length) % list.length];
      Sound().play('select');
      this.show(next.id);
    },

    async remove(m) {
      if (this.deleting) return;
      this.deleting = true;
      const next = this.neighbour(m.id);
      // A video that is shown or preloaded keeps the file open: Windows refuses to delete it then.
      this.releaseFile(m.url);
      await wait(150);
      let res;
      try {res = await xbox().media.remove(m.id);} catch (err) {res = { ok: false, error: err && err.message ? err.message : String(err) };}
      this.deleting = false;
      if (res && res.ok) {
        this.dropLocal(m.id);
        this.showAfterRemove(m.id, next && next.id);
        App().toast(T("Файл удалён"), 'success');
      } else {
        Sound().play('error');
        App().toast(T("Не удалось удалить файл"), 'error', res && res.error || '');
        if (XB.Overlays.instance(VIEW)) XB.Overlays.rerender(VIEW, 'mv-delete');
      }
      this.refresh();
    }
  };

  XB.Media = Media;

  XB.Views = Object.assign(XB.Views || {}, {
    mediaHTML() {return Media.html();}
  });

  const Actions = {
    mediaFilter(arg, el) {
      App().S.mediaFilter = String(arg || 'all');
      Sound().play('select');
      if (el) el.blur();
      App().refreshBase();
    },

    mediaRefresh() {
      Sound().play('select');
      Media.refresh();
    },

    async mediaFolder() {
      const res = await xbox().media.openFolder();
      if (!res || !res.ok) {
        Sound().play('error');
        App().toast(T("Не удалось открыть папку"), 'error', res && res.error || '');
      }
    },

    mediaOpen(arg) {
      if (!Media.item(String(arg || ''))) return;
      Media.openViewer(String(arg));
    },

    mediaPrev() {Media.step(-1);},
    mediaNext() {Media.step(1);},
    mediaPlay() {Media.togglePlay();},
    mediaSeek(arg) {Media.seek(Number(arg) || 0);},

    mediaClose() {
      Sound().play('back');
      Media.closeViewer();
    },

    async mediaDelete() {
      const inst = XB.Overlays.instance(VIEW);
      if (!inst || Media.deleting) return;
      const m = Media.item(inst.params.id);
      if (!m) {Media.closeViewer();return;}
      const v = Media.viewerVideo();
      if (v && !v.paused) v.pause();
      const ok = await XB.Overlays.confirm({
        title: m.type === 'video' ? T("Удалить видео?") : T("Удалить скриншот?"),
        message: T`«${m.file}» будет перемещён в корзину Windows.`,
        confirmLabel: T("Удалить"),
        cancelLabel: T("Отмена"),
        danger: true
      });
      if (!ok) return;
      await Media.remove(m);
    }
  };

  XB.Actions = Object.assign(XB.Actions || {}, Actions);

  XB.Overlays.specs[VIEW] = {
    render: (_root, p) => Media.viewerHtml(p),
    className: 'media-viewer-layer',
    onBack() {Media.closeViewer();return true;},
    afterRender(root, inst) {Media.afterViewer(root, inst);}
  };
})();