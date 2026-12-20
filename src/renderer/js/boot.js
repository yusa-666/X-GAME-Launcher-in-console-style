/* X-GAME — boot entry point and the startup sequence.
 *
 * Phases (NOVA-style): the X-GAME emblem fades in on black, a short
 * photosensitivity warning appears, then a canvas particle field with a
 * golden beam and a blue bloom carries the splash into the home screen.
 * All visuals and sounds are synthesized locally. */
(function () {
  const XB = window.XB || {};
  const TIMELINE = { warning: 2050, particles: 4350, reveal: 6900 };
  const Sound = () => XB.Sound || XB.sound;

  function reducedMotion() {
    return Boolean(window.matchMedia) && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function playBoot(root) {
    const warning = T("Предупреждение о фоточувствительности: заставка содержит вспышки и движущиеся частицы.");
    root.innerHTML = `
      <div class="boot-scene">
        <div class="boot-logo">
          <img class="boot-emblem" src="../../assets/icon.png" alt="">
          <div class="boot-word">X-GAME</div>
        </div>
        <div class="boot-warning">${warning}</div>
        <canvas class="boot-canvas"></canvas>
        <div class="boot-beam"></div>
        <div class="boot-bloom"></div>
      </div>`;
    root.dataset.phase = 'logo';

    const canvas = root.querySelector('.boot-canvas');
    const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
    let raf = 0;
    let fx = null;
    const timers = [];
    let done = false;

    const stopFx = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (fx && fx.onResize) window.removeEventListener('resize', fx.onResize);
      fx = null;
    };

    const finish = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      timers.length = 0;
      stopFx();
    };

    function startFx() {
      if (!ctx || fx || reducedMotion()) return;
      const state = { w: 0, h: 0, dpr: 1, t0: performance.now(), last: performance.now(), motes: [], bokeh: [] };
      const resize = () => {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        state.w = root.clientWidth || window.innerWidth;
        state.h = root.clientHeight || window.innerHeight;
        state.dpr = dpr;
        canvas.width = Math.max(1, Math.floor(state.w * dpr));
        canvas.height = Math.max(1, Math.floor(state.h * dpr));
      };
      resize();
      state.onResize = resize;
      window.addEventListener('resize', resize);

      const rand = (a, b) => a + Math.random() * (b - a);
      const palette = [
        [255, 214, 130], [255, 214, 130], [255, 214, 130], [255, 244, 220],
        [255, 244, 220], [255, 178, 84], [143, 212, 255]
      ];
      for (let i = 0; i < 170; i++) {
        const c = palette[(Math.random() * palette.length) | 0];
        state.motes.push({
          x: Math.random(), y: Math.random(), z: rand(0.35, 1), r: rand(1.2, 5.2),
          vx: rand(0.018, 0.075), vy: rand(-0.06, -0.016), sway: rand(0.5, 2.2),
          phase: rand(0, Math.PI * 2), c, a: rand(0.35, 0.95), twinkle: rand(0.6, 2.4)
        });
      }
      for (let i = 0; i < 16; i++) {
        const c = Math.random() < 0.72 ? [255, 208, 120] : [150, 210, 255];
        state.bokeh.push({
          x: rand(-0.05, 1.05), y: rand(-0.05, 1.05), r: rand(18, 78),
          c, a: rand(0.05, 0.16), vx: rand(0.004, 0.02), vy: rand(-0.016, -0.004)
        });
      }

      const frame = (now) => {
        if (!fx) return;
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - state.last) / 1000);
        state.last = now;
        const elapsed = now - state.t0;
        const duration = TIMELINE.reveal - TIMELINE.particles + 700;
        const w = state.w;
        const h = state.h;
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const u = Math.min(w, h) / 1080;

        const k = Math.min(1, elapsed / duration);
        const bgGrad = ctx.createRadialGradient(w * 0.74, h * 0.58, 0, w * 0.74, h * 0.58, Math.max(w, h) * 0.85);
        bgGrad.addColorStop(0, `rgba(28,78,178,${0.16 + 0.34 * k})`);
        bgGrad.addColorStop(0.45, `rgba(16,34,92,${0.1 + 0.22 * k})`);
        bgGrad.addColorStop(1, 'rgba(3,6,16,0)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // diagonal golden beam
        ctx.save();
        ctx.translate(w * 0.52, h * 0.48);
        ctx.rotate(-0.52);
        const beamW = Math.max(w, h) * 1.5;
        const beamH = h * (0.14 + 0.04 * Math.sin(elapsed / 700));
        const bg = ctx.createLinearGradient(0, -beamH, 0, beamH);
        bg.addColorStop(0, 'rgba(255,205,110,0)');
        bg.addColorStop(0.38, 'rgba(255,214,130,0.10)');
        bg.addColorStop(0.5, 'rgba(255,244,214,0.42)');
        bg.addColorStop(0.62, 'rgba(255,214,130,0.10)');
        bg.addColorStop(1, 'rgba(255,205,110,0)');
        ctx.fillStyle = bg;
        ctx.fillRect(-beamW / 2, -beamH, beamW, beamH * 2);
        const core = ctx.createLinearGradient(-beamW / 2, 0, beamW / 2, 0);
        core.addColorStop(0, 'rgba(255,244,214,0)');
        core.addColorStop(0.5, 'rgba(255,248,228,0.5)');
        core.addColorStop(1, 'rgba(255,244,214,0)');
        ctx.strokeStyle = core;
        ctx.lineWidth = Math.max(1.5, 2.4 * u);
        ctx.beginPath();
        ctx.moveTo(-beamW / 2, 0);
        ctx.lineTo(beamW / 2, 0);
        ctx.stroke();
        ctx.restore();

        // bokeh orbs
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const b of state.bokeh) {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.y < -0.15) { b.y = 1.12; b.x = rand(-0.05, 1.05); }
          if (b.x > 1.15) b.x = -0.1;
          const px = b.x * w;
          const py = b.y * h;
          const rr = b.r * u;
          const g = ctx.createRadialGradient(px, py, 0, px, py, rr);
          g.addColorStop(0, `rgba(${b.c[0]},${b.c[1]},${b.c[2]},${b.a})`);
          g.addColorStop(0.6, `rgba(${b.c[0]},${b.c[1]},${b.c[2]},${b.a * 0.45})`);
          g.addColorStop(1, `rgba(${b.c[0]},${b.c[1]},${b.c[2]},0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, rr, 0, Math.PI * 2);
          ctx.fill();
        }

        // golden sparks / motes
        for (const m of state.motes) {
          m.x += m.vx * dt * (0.6 + m.z);
          m.y += (m.vy + Math.sin(now / 900 + m.phase) * 0.008 * m.sway) * dt * (0.6 + m.z);
          if (m.x > 1.06) { m.x = -0.06; m.y = Math.random(); }
          if (m.y < -0.08) { m.y = 1.06; m.x = Math.random(); }
          const px = m.x * w;
          const py = m.y * h;
          const rr = m.r * u * (0.6 + m.z * 0.7);
          const tw = 0.72 + 0.28 * Math.sin(now / 1000 * m.twinkle + m.phase);
          const [r, g2, b2] = m.c;
          const grd = ctx.createRadialGradient(px, py, 0, px, py, rr * 4.2);
          grd.addColorStop(0, `rgba(${r},${g2},${b2},${m.a * tw})`);
          grd.addColorStop(0.28, `rgba(${r},${g2},${b2},${m.a * tw * 0.55})`);
          grd.addColorStop(1, `rgba(${r},${g2},${b2},0)`);
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(px, py, rr * 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(${Math.min(255, r + 30)},${Math.min(255, g2 + 24)},${Math.min(255, b2 + 20)},${0.85 * tw})`;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.8, rr * 0.55), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // cool blue bloom that swells at the end
        const bloomStart = duration - 1100;
        const bt = Math.max(0, Math.min(1, (elapsed - bloomStart) / 1100));
        const bloom = bt * bt * (3 - 2 * bt);
        if (bloom > 0.001) {
          const cx = w * 0.7;
          const cy = h * 0.58;
          const R = Math.max(w, h) * (0.28 + 0.72 * bloom);
          const bl = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
          bl.addColorStop(0, `rgba(126,198,255,${0.46 * bloom})`);
          bl.addColorStop(0.35, `rgba(44,118,235,${0.36 * bloom})`);
          bl.addColorStop(0.72, `rgba(16,62,170,${0.2 * bloom})`);
          bl.addColorStop(1, 'rgba(8,30,96,0)');
          ctx.fillStyle = bl;
          ctx.fillRect(0, 0, w, h);
        }
      };

      fx = state;
      state.last = performance.now();
      state.t0 = state.last;
      raf = requestAnimationFrame(frame);
    }

    timers.push(setTimeout(() => { if (!done) root.dataset.phase = 'warning'; }, TIMELINE.warning));
    timers.push(setTimeout(() => {
      if (done) return;
      root.dataset.phase = 'particles';
      startFx();
      try { Sound().play('boot'); } catch { /* ignore */ }
    }, TIMELINE.particles));
    timers.push(setTimeout(() => { if (!done) root.dataset.phase = 'reveal'; }, TIMELINE.reveal));

    // The splash ends when the app leaves the booting state (app-core owns the timing).
    const appEl = document.getElementById('app');
    const obs = new MutationObserver(() => {
      if (!appEl.classList.contains('booting')) {
        obs.disconnect();
        finish();
      }
    });
    obs.observe(appEl, { attributes: true, attributeFilter: ['class'] });
  }

  function start() {
    const bootEl = document.getElementById('boot');
    if (bootEl) playBoot(bootEl);
    if (!window.XB || !XB.App || typeof XB.App.init !== 'function') {
      console.error('[xbox] App core is not loaded');
      return;
    }
    Promise.resolve().
    then(() => XB.App.init()).
    catch((err) => {
      console.error('[xbox] init failed', err);
      const b = document.querySelector('.boot-warning');
      if (b) b.textContent = T("Ошибка запуска: ") + (err && err.message ? err.message : String(err));
      const boot = document.getElementById('boot');
      if (boot) boot.classList.add('boot-error');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });else
  start();
})();
