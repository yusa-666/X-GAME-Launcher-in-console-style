/* X-GAME — boot entry point and the startup particle vortex. */
(function () {
  const XB = window.XB || {};

  /** Dust spiralling into the sphere; stops as soon as the splash is gone. */
  function startParticles(bootEl) {
    const canvas = bootEl.querySelector('.boot-particles');
    if (!canvas || !canvas.getContext) return () => {};
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = 1;
    let h = 1;
    const resize = () => {
      const r = bootEl.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    const parts = [];
    for (let i = 0; i < 240; i++) {
      parts.push({
        a: Math.random() * Math.PI * 2,   // angle on the disc
        r: 0.08 + Math.random() * 0.95,   // orbit radius factor
        s: 0.2 + Math.random() * 0.9,     // angular speed
        z: Math.random(),                // depth: size and brightness
        wob: Math.random() * Math.PI * 2 // per-particle wobble phase
      });
    }
    const t0 = performance.now();
    let last = t0;
    let raf = 0;
    const frame = (now) => {
      const t = (now - t0) / 1000;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.min(w, h) * 0.46;
      // The drift gathers for ~2.4 s as the rings converge, then holds a slow orbit.
      const gather = Math.min(1, Math.max(0, (t - 0.1) / 2.3));
      const ease = gather * gather * (3 - 2 * gather);
      const appear = Math.min(1, t / 1);
      for (const p of parts) {
        p.a += p.s * dt * (0.25 + ease * 1.5);
        const rr = maxR * p.r * (1 - 0.5 * ease) + Math.sin(t * 0.6 + p.wob) * 6;
        const x = cx + Math.cos(p.a) * rr;
        const y = cy + Math.sin(p.a) * rr * 0.6;
        const size = 0.5 + p.z * 1.7;
        const alpha = (0.08 + p.z * 0.5) * appear;
        ctx.fillStyle = `rgba(${150 + Math.round(p.z * 90)},${220 + Math.round(p.z * 35)},${150 + Math.round(p.z * 70)},${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }

  function startBootFx() {
    const bootEl = document.getElementById('boot');
    const appEl = document.getElementById('app');
    if (!bootEl || !appEl) return;
    const stop = startParticles(bootEl);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      stop();
      obs.disconnect();
    };
    const obs = new MutationObserver(() => {
      if (!appEl.classList.contains('booting')) finish();
    });
    obs.observe(appEl, { attributes: true, attributeFilter: ['class'] });
    setTimeout(finish, 12000);
  }

  function start() {
    startBootFx();
    if (!window.XB || !XB.App || typeof XB.App.init !== 'function') {
      console.error('[xbox] App core is not loaded');
      return;
    }
    Promise.resolve().
    then(() => XB.App.init()).
    catch((err) => {
      console.error('[xbox] init failed', err);
      const b = document.querySelector('.boot-text');
      if (b) b.textContent = T("Ошибка запуска: ") + (err && err.message ? err.message : String(err));
      const boot = document.getElementById('boot');
      if (boot) boot.classList.add('boot-error');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });else
  start();
})();
