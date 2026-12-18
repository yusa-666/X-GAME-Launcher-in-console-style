'use strict';const { T } = require("./i18n");

const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, desktopCapturer, ipcMain, screen, session } = require('electron');

const MAX_RECORD_SEC = 300;
const START_TIMEOUT_MS = 8000;
const STOP_TIMEOUT_MS = 8000;
const MIN_FILE_BYTES = 1024;
const MEDIA_RE = /\.(png|jpg|jpeg|mp4|webm)$/i;
const VIDEO_RE = /\.(mp4|webm)$/i;
const PROFILES_DIR = 'profiles';

/*
 * Built-in capture (no NVIDIA, no ffmpeg):
 *   screenshots  desktopCapturer thumbnail at the full display resolution;
 *   video        hidden recorder window (src/renderer/recorder.html): MediaRecorder on the desktop stream
 *                plus system sound, chunks streamed here and written to disk, hard limit of 5 minutes.
 * Files go to <launcher folder>\Captures\<game>\. The folder helpers work in any process; CaptureEngine itself
 * runs in the Quick Resume process, whose window is excluded from capture, so only the game is in the frame.
 */

const errText = (err) => err && err.message ? err.message : String(err);

function captureRoots(appRoot, dataDir) {
  let base = appRoot || process.cwd();
  try {if (app.isPackaged) base = path.dirname(process.execPath);} catch {/* ignore */}
  const list = [path.join(base, 'Captures')];
  if (dataDir) list.push(path.join(dataDir, 'Captures'));
  try {list.push(path.join(app.getPath('userData'), 'Captures'));} catch {/* ignore */}
  return [...new Set(list)];
}

/** First writable capture folder (the launcher folder, unless it is read-only). */
function capturesRoot(appRoot, dataDir) {
  const roots = captureRoots(appRoot, dataDir);
  for (const dir of roots) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {/* try the next one */}
  }
  return roots[0];
}

function safeName(title) {
  return String(title || '').
  replace(/[<>:"\/\\|?*\x00-\x1f]+/g, ' ').
  replace(/\s+/g, ' ').
  replace(/[. ]+$/, '').
  trim().
  slice(0, 60) || 'X-GAME';
}

function stamp(now = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}-${p2(now.getMinutes())}-${p2(now.getSeconds())}`;
}

function gameDir(appRoot, dataDir, title, profileId = '') {
  const root = capturesRoot(appRoot, dataDir);
  const basePath = profileId ? path.join(root, PROFILES_DIR, safeName(profileId)) : root;
  const dir = path.join(basePath, safeName(title));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function uniqueBase(dir, name, exts) {
  let base = path.join(dir, name);
  for (let n = 2; exts.some((e) => fs.existsSync(base + e)); n += 1) base = path.join(dir, `${name} (${n})`);
  return base;
}

/** Every screenshot and clip, newest first. `game` and `profileId` filter the list. */
function listMedia(appRoot, dataDir, { game = '', profileId = '', includeLegacy = false } = {}) {
  const items = [];
  const seen = new Set();
  const only = game ? safeName(game).toLowerCase() : '';
  // Per-player folders: Captures\profiles\<id>\<game>\. Captures\<game>\ holds files made before profiles
  // existed; they belong to the first player (includeLegacy) so nothing disappears after the update.
  const bases = [];
  for (const root of captureRoots(appRoot, dataDir)) {
    if (profileId) bases.push(path.join(root, PROFILES_DIR, safeName(profileId)));
    if (!profileId || includeLegacy) bases.push(root);
  }
  for (const base of bases) {
    let dirs;
    try {dirs = fs.readdirSync(base, { withFileTypes: true });} catch {continue;}
    for (const d of dirs) {
      if (!d.isDirectory() || d.name.toLowerCase() === PROFILES_DIR) continue;
      if (only && d.name.toLowerCase() !== only) continue;
      const dir = path.join(base, d.name);
      let files;
      try {files = fs.readdirSync(dir);} catch {continue;}
      for (const f of files) {
        if (!MEDIA_RE.test(f)) continue;
        const full = path.join(dir, f);
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        let st;
        try {st = fs.statSync(full);} catch {continue;}
        if (!st.isFile() || st.size < MIN_FILE_BYTES) continue;
        items.push({
          id: Buffer.from(key, 'utf8').toString('base64url'),
          path: full,
          file: f,
          game: d.name,
          type: VIDEO_RE.test(f) ? 'video' : 'screenshot',
          size: st.size,
          at: st.mtimeMs
        });
      }
    }
  }
  return items.sort((a, b) => b.at - a.at);
}

class CaptureEngine extends EventEmitter {
  constructor({ appRoot = '', dataDir = '', getBounds = null, log = () => {}, profileId = '' } = {}) {
    super();
    this.appRoot = appRoot;
    this.dataDir = dataDir;
    this.getBounds = getBounds;
    this.log = log;
    this.profileId = profileId;
    this.win = null;
    this.winReady = null;
    this.rec = null;
    this.onEvent = this.onEvent.bind(this);
    this.onChunk = this.onChunk.bind(this);
    ipcMain.on('rec:event', this.onEvent);
    ipcMain.on('rec:chunk', this.onChunk);
  }

  root() {
    return capturesRoot(this.appRoot, this.dataDir);
  }

  display() {
    let b = null;
    try {b = this.getBounds ? this.getBounds() : null;} catch {b = null;}
    return b && screen.getDisplayMatching(b) || screen.getPrimaryDisplay();
  }

  pixels(d) {
    const scale = d.scaleFactor || 1;
    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    return { width: even(d.bounds.width * scale), height: even(d.bounds.height * scale) };
  }

  async source(d, withImage) {
    const thumbnailSize = withImage ? this.pixels(d) : { width: 0, height: 0 };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
    return sources.find((s) => String(s.display_id) === String(d.id)) || sources[0] || null;
  }

  // ---------- screenshot ----------

  /**
   * One frame from the same getDisplayMedia stream the video uses (thumbnails are black for fullscreen games).
   * The frame is read from the track itself (ImageCapture.grabFrame): a <video> in the hidden recorder window is
   * never painted, so drawing it gave black images. The first frames of a desktop capture can be black as well,
   * so several frames are tried and the brightest one is kept.
   */
  async streamFrame() {
    await this.ensureWindow();
    if (!this.win || this.win.isDestroyed()) return null;
    const { width, height } = this.pixels(this.display());
    const code = `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: ${width} }, height: { ideal: ${height} }, frameRate: { ideal: 30 } }, audio: false });
      const track = s.getVideoTracks()[0];
      let video = null;
      try {
        if (!track) return null;
        const cap = window.ImageCapture ? new ImageCapture(track) : null;
        const grab = async () => {
          if (cap) {
            try { return await cap.grabFrame(); } catch (e) { /* no frame yet */ }
          }
          if (!video) {
            video = document.createElement('video');
            video.muted = true; video.playsInline = true; video.srcObject = s;
            await video.play().catch(() => {});
          }
          if (!video.videoWidth) return null;
          return createImageBitmap(video).catch(() => null);
        };
        const probe = document.createElement('canvas');
        probe.width = 64; probe.height = 36;
        const pctx = probe.getContext('2d', { willReadFrequently: true });
        const score = (bmp) => {
          pctx.clearRect(0, 0, 64, 36);
          pctx.drawImage(bmp, 0, 0, 64, 36);
          const px = pctx.getImageData(0, 0, 64, 36).data;
          let sum = 0; let max = 0;
          for (let i = 0; i < px.length; i += 4) {
            const l = px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722;
            sum += l; if (l > max) max = l;
          }
          return { mean: sum / (px.length / 4), max };
        };
        let best = null; let bestMean = -1; let bestMax = 0;
        for (let i = 0; i < 10; i++) {
          const bmp = await grab();
          if (bmp && bmp.width) {
            const sc = score(bmp);
            if (sc.mean > bestMean) {
              if (best && best.close) best.close();
              best = bmp; bestMean = sc.mean; bestMax = sc.max;
            } else if (bmp.close) bmp.close();
            if (sc.max > 24 && sc.mean > 2) break;
          }
          await wait(i < 3 ? 60 : 120);
        }
        if (!best) return null;
        const c = document.createElement('canvas');
        c.width = best.width; c.height = best.height;
        c.getContext('2d').drawImage(best, 0, 0);
        if (best.close) best.close();
        return { url: c.toDataURL('image/png'), black: !(bestMax > 24 && bestMean > 2) };
      } finally {
        s.getTracks().forEach((t) => t.stop());
        if (video) video.srcObject = null;
      }
    })()`;
    const res = await Promise.race([
    Promise.resolve(this.win.webContents.executeJavaScript(code, true)).catch((err) => {
      this.log({ event: 'capture-shot-stream-error', error: errText(err) });
      return null;
    }),
    new Promise((r) => setTimeout(() => r(null), 10000))]
    );
    if (!res || typeof res.url !== 'string' || !res.url.startsWith('data:image/png;base64,')) return null;
    return { png: Buffer.from(res.url.slice(22), 'base64'), black: Boolean(res.black) };
  }

  /** True when a nativeImage is (almost) completely black. */
  isBlack(img) {
    try {
      const bmp = img.resize({ width: 64, height: 36 }).toBitmap();
      let sum = 0;let max = 0;
      for (let i = 0; i + 2 < bmp.length; i += 4) {
        const l = bmp[i + 2] * 0.2126 + bmp[i + 1] * 0.7152 + bmp[i] * 0.0722;
        sum += l;if (l > max) max = l;
      }
      return !(max > 24 && sum / (bmp.length / 4) > 2);
    } catch {
      return false;
    }
  }

  async screenshot(title) {
    try {
      let shot = null;
      try {shot = await this.streamFrame();} catch (err) {this.log({ event: 'capture-shot-stream-failed', error: errText(err) });}
      let png = shot && shot.png && shot.png.length > 1000 ? shot.png : null;
      if (!png || shot.black) {
        // Fallback: the desktopCapturer thumbnail (black for fullscreen games, fine for windowed ones and the desktop).
        const src = await this.source(this.display(), true).catch(() => null);
        const thumb = src && src.thumbnail && !src.thumbnail.isEmpty() ? src.thumbnail : null;
        if (thumb && (!png || !this.isBlack(thumb))) png = thumb.toPNG();
      }
      if (!png) return { ok: false, error: T("Windows не отдал изображение экрана") };
      if (shot && shot.black) this.log({ event: 'capture-shot-dark-frame' });
      const dir = gameDir(this.appRoot, this.dataDir, title, this.profileId);
      const file = uniqueBase(dir, `${safeName(title)} ${stamp()}`, ['.png']) + '.png';
      await fs.promises.writeFile(file, png);
      this.log({ event: 'capture-shot', file });
      this.emit('saved', { type: 'screenshot', title: String(title || ''), path: file, reason: 'user' });
      return { ok: true, path: file };
    } catch (err) {
      this.log({ event: 'capture-shot-failed', error: errText(err) });
      return { ok: false, error: errText(err) };
    }
  }

  // ---------- hidden recorder window ----------

  ensureWindow() {
    if (this.win && !this.win.isDestroyed() && this.winReady) return this.winReady;
    const ses = session.fromPartition('xpc-recorder');
    const allowed = (perm) => perm === 'media' || perm === 'display-capture';
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed(perm)));
    ses.setPermissionCheckHandler((_wc, perm) => allowed(perm));
    // Modern Electron does not capture desktops through getUserMedia: getDisplayMedia() in the recorder page
    // is answered here with the screen source and system sound ("loopback") of the display being captured.
    ses.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const src = await this.source(this.display(), false);
        if (!src) {callback({});return;}
        const opts = { video: src };
        if (request && request.audioRequested) opts.audio = 'loopback';
        callback(opts);
      } catch (err) {
        this.log({ event: 'capture-display-request-failed', error: errText(err) });
        callback({});
      }
    }, { useSystemPicker: false });
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 180,
      skipTaskbar: true,
      focusable: false,
      title: 'X-GAME Recorder',
      webPreferences: {
        preload: path.join(__dirname, 'recorder-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false,
        session: ses
      }
    });
    this.win = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.on('render-process-gone', () => this.fail(T("Модуль записи завершился")));
    win.on('closed', () => {
      if (this.win === win) {this.win = null;this.winReady = null;}
    });
    this.winReady = new Promise((resolve) => {
      win.webContents.once('did-finish-load', () => resolve(true));
      win.webContents.once('did-fail-load', () => resolve(false));
    });
    win.loadFile(path.join(this.appRoot, 'src', 'renderer', 'recorder.html'));
    return this.winReady;
  }

  send(msg) {
    try {if (this.win && !this.win.isDestroyed()) this.win.webContents.send('rec:cmd', msg);} catch {/* ignore */}
  }

  /** Runs a command inside the recorder page as a user gesture (required by getDisplayMedia). */
  gesture(code) {
    try {
      if (!this.win || this.win.isDestroyed()) return Promise.resolve();
      return Promise.resolve(this.win.webContents.executeJavaScript(code, true)).catch(() => {});
    } catch {
      return Promise.resolve();
    }
  }

  fromRecorder(event) {
    return Boolean(this.win && !this.win.isDestroyed() && event && event.sender === this.win.webContents);
  }

  onEvent(event, msg) {
    if (!this.fromRecorder(event) || !msg || !msg.t) return;
    const rec = this.rec;
    if (msg.t === 'log') {this.log({ event: 'capture-recorder', ...msg });return;}
    if (!rec) return;
    if (msg.t === 'started' && rec.startDone) rec.startDone({ ok: true, mime: String(msg.mime || ''), audio: Boolean(msg.audio) });else
    if (msg.t === 'error') this.fail(String(msg.error || T("Ошибка записи")));else
    if (msg.t === 'stopped' && rec.onStopped) rec.onStopped();
  }

  onChunk(event, data) {
    const rec = this.rec;
    if (!rec || !rec.stream || !this.fromRecorder(event) || !data) return;
    try {
      const buf = Buffer.from(data);
      rec.bytes += buf.length;
      rec.stream.write(buf);
    } catch (err) {
      this.fail(T`Не удалось записать файл: ${errText(err)}`);
    }
  }

  // ---------- video ----------

  async startRecording(title) {
    if (this.rec) return { ok: false, error: T("Запись уже идёт") };
    let d;
    let src;
    let base;
    try {
      d = this.display();
      src = await this.source(d, false);
      if (!src) return { ok: false, error: T("Не найден экран для записи") };
      base = uniqueBase(gameDir(this.appRoot, this.dataDir, title, this.profileId), `${safeName(title)} ${stamp()}`, ['.mp4', '.webm', '.rec.part']);
    } catch (err) {
      return { ok: false, error: errText(err) };
    }
    if (!(await this.ensureWindow())) return { ok: false, error: T("Не удалось открыть модуль записи") };
    if (this.rec) return { ok: false, error: T("Запись уже идёт") };

    const { width, height } = this.pixels(d);
    const fps = 60;
    const bitrate = Math.round(Math.min(40, Math.max(8, width * height * fps * 0.12 / 1e6))) * 1e6;
    const rec = {
      title: String(title || ''),
      base,
      part: base + '.rec.part',
      stream: fs.createWriteStream(base + '.rec.part'),
      bytes: 0,
      since: 0,
      mime: '',
      timer: null,
      startDone: null,
      onStopped: null,
      finishing: null
    };
    rec.stream.on('error', (err) => this.fail(T`Не удалось записать файл: ${errText(err)}`));
    this.rec = rec;

    const started = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: T("Запись не началась вовремя") }), START_TIMEOUT_MS);
      rec.startDone = (res) => {clearTimeout(timer);rec.startDone = null;resolve(res);};
      this.gesture(`window.__xpcRec && window.__xpcRec.start(${JSON.stringify({ width, height, fps, bitrate, audio: true })})`);
    });
    rec.startDone = null;
    if (!started.ok) {
      this.gesture('window.__xpcRec && window.__xpcRec.stop()');
      await this.finalize(rec, 'failed');
      return started;
    }
    rec.since = Date.now();
    rec.mime = started.mime;
    rec.timer = setTimeout(() => {this.stopRecording({ reason: 'limit' }).catch(() => {});}, MAX_RECORD_SEC * 1000);
    this.log({ event: 'capture-rec-start', file: rec.part, mime: rec.mime, audio: started.audio, width, height });
    this.emit('recording', { since: rec.since, title: rec.title, max: MAX_RECORD_SEC });
    return { ok: true, since: rec.since, max: MAX_RECORD_SEC, audio: started.audio };
  }

  async stopRecording({ reason = 'user' } = {}) {
    const rec = this.rec;
    if (!rec || !rec.since) return { ok: false, error: T("Запись не идёт") };
    if (rec.finishing) return rec.finishing;
    rec.finishing = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(), STOP_TIMEOUT_MS);
      rec.onStopped = () => {clearTimeout(timer);resolve();};
      this.gesture('window.__xpcRec && window.__xpcRec.stop()');
    }).then(() => this.finalize(rec, reason));
    return rec.finishing;
  }

  /** Closes the file: keeps it under its final extension, or deletes it when nothing usable was written. */
  finalize(rec, reason) {
    if (rec.done) return rec.done;
    clearTimeout(rec.timer);
    rec.onStopped = null;
    rec.done = new Promise((resolve) => {
      const stream = rec.stream;
      rec.stream = null;
      const close = (cb) => {try {stream.end(cb);} catch {cb();}};
      close(() => {
        if (this.rec === rec) this.rec = null;
        const seconds = rec.since ? Math.min(MAX_RECORD_SEC, Math.round((Date.now() - rec.since) / 1000)) : 0;
        let res;
        if (rec.bytes < MIN_FILE_BYTES || reason === 'failed') {
          fs.promises.unlink(rec.part).catch(() => {});
          res = { ok: false, error: rec.since ? T("Видео пустое — запись не сохранена") : T("Запись не началась") };
        } else {
          const file = rec.base + (/mp4/i.test(rec.mime) ? '.mp4' : '.webm');
          try {
            fs.renameSync(rec.part, file);
            res = { ok: true, path: file, seconds, reason, size: rec.bytes };
          } catch (err) {
            res = { ok: false, error: T`Не удалось сохранить видео: ${errText(err)}` };
          }
        }
        this.log({ event: 'capture-rec-end', reason, ...res });
        if (rec.since) this.emit('recording', null);
        if (res.ok) this.emit('saved', { type: 'video', title: rec.title, ...res });
        resolve(res);
      });
    });
    return rec.done;
  }

  fail(error) {
    const rec = this.rec;
    this.log({ event: 'capture-rec-error', error });
    if (!rec) return;
    if (rec.startDone) {rec.startDone({ ok: false, error });return;}
    if (rec.since) this.finalize(rec, 'error').catch(() => {});
  }

  status() {
    const rec = this.rec && this.rec.since ? this.rec : null;
    return {
      available: true,
      max: MAX_RECORD_SEC,
      root: this.root(),
      recording: rec ? { since: rec.since, title: rec.title, max: MAX_RECORD_SEC } : null
    };
  }

  /** Saves a running recording before the process exits; resolves within a few seconds at most. */
  async dispose() {
    try {if (this.rec && this.rec.since) await this.stopRecording({ reason: 'exit' });} catch {/* ignore */}
    ipcMain.removeListener('rec:event', this.onEvent);
    ipcMain.removeListener('rec:chunk', this.onChunk);
    try {if (this.win && !this.win.isDestroyed()) this.win.destroy();} catch {/* ignore */}
    this.win = null;
    this.winReady = null;
  }
}

module.exports = { CaptureEngine, capturesRoot, captureRoots, listMedia, safeName, MAX_RECORD_SEC };