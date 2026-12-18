/* X-GAME — hidden recorder: desktop video + system sound through MediaRecorder, chunks go to the main process. */
(() => {
  'use strict';

  const api = window.recorder;
  let stream = null;
  let recorder = null;
  let queue = Promise.resolve();

  const MIMES = [
  'video/mp4;codecs=avc1,opus',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'];


  const errText = (err) => err ? `${err.name || 'Error'}: ${err.message || err}` : 'Unknown error';

  // The screen source and loopback audio are chosen by the main process (session.setDisplayMediaRequestHandler).
  async function open(cmd) {
    const video = {
      width: { ideal: Number(cmd.width) || 1920 },
      height: { ideal: Number(cmd.height) || 1080 },
      frameRate: { ideal: Number(cmd.fps) || 60 }
    };
    if (cmd.audio) {
      try {
        return await navigator.mediaDevices.getDisplayMedia({ video, audio: true });
      } catch (err) {
        api.sendEvent({ t: 'log', message: 'audio-unavailable', error: errText(err) });
      }
    }
    return navigator.mediaDevices.getDisplayMedia({ video, audio: false });
  }

  function release() {
    if (stream) stream.getTracks().forEach((t) => {try {t.stop();} catch {/* ignore */}});
    stream = null;
    recorder = null;
  }

  async function start(cmd) {
    if (recorder) {api.sendEvent({ t: 'error', error: T("Запись уже идёт") });return;}
    try {
      stream = await open(cmd);
      const hasAudio = stream.getAudioTracks().length > 0;
      const mime = MIMES.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
      const opts = { videoBitsPerSecond: Number(cmd.bitrate) || 12e6 };
      if (mime) opts.mimeType = mime;
      if (hasAudio) opts.audioBitsPerSecond = 160000;
      const rec = new MediaRecorder(stream, opts);
      recorder = rec;
      queue = Promise.resolve();

      rec.ondataavailable = (evt) => {
        if (!evt.data || !evt.data.size) return;
        const blob = evt.data;
        // Keeps the chunks in order: arrayBuffer() is asynchronous.
        queue = queue.then(() => blob.arrayBuffer()).then((buf) => api.sendChunk(buf)).catch((err) => {
          api.sendEvent({ t: 'log', message: 'chunk-failed', error: errText(err) });
        });
      };
      rec.onstart = () => api.sendEvent({ t: 'started', mime: rec.mimeType || mime, audio: hasAudio });
      rec.onerror = (evt) => {
        api.sendEvent({ t: 'error', error: errText(evt && evt.error) });
        try {if (rec.state !== 'inactive') rec.stop();} catch {/* ignore */}
      };
      rec.onstop = () => {
        // "stopped" only after the last chunk has been sent.
        queue.then(() => {
          api.sendEvent({ t: 'stopped' });
          release();
        });
      };
      // The video track ends when the display goes away (resolution change, unplugged monitor).
      stream.getVideoTracks().forEach((t) => {t.onended = () => stop();});
      rec.start(1000);
    } catch (err) {
      release();
      api.sendEvent({ t: 'error', error: T`Не удалось захватить экран: ${errText(err)}` });
    }
  }

  function stop() {
    if (recorder && recorder.state !== 'inactive') {
      try {recorder.stop();return;} catch {/* ignore */}
    }
    release();
    api.sendEvent({ t: 'stopped' });
  }

  // Called from the main process through webContents.executeJavaScript(code, /* userGesture */ true):
  // getDisplayMedia() is refused with NotAllowedError without a user gesture.
  window.__xpcRec = {
    start: (cmd) => start(cmd || {}),
    stop: () => stop()
  };

  api.onCommand((msg) => {
    if (!msg || !msg.t) return;
    if (msg.t === 'stop') stop();
  });
})();