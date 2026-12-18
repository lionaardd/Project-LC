// Placeholder: verifica pipeline (render, touch, resize, versione). Da sostituire col gioco.
(() => {
  const cv = document.getElementById('game');
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  const touches = [];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  cv.addEventListener('pointerdown', e => {
    touches.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  });

  const platform = window.Capacitor?.isNativePlatform?.() ? 'APK' :
    (matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? 'PWA' : 'Browser';

  function frame(now) {
    ctx.fillStyle = '#111318';
    ctx.fillRect(0, 0, W, H);

    for (let i = touches.length - 1; i >= 0; i--) {
      const p = touches[i], age = (now - p.t) / 600;
      if (age >= 1) { touches.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20 + age * 60, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,196,0,${1 - age})`;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    const r = 40 + Math.sin(now / 400) * 8;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc400';
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText('PROJECT LC', W / 2, H / 2 - 90);
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillStyle = '#9aa0aa';
    ctx.fillText(`${platform} · ${window.GAME_VERSION}`, W / 2, H / 2 + 90);
    ctx.fillText('tocca lo schermo', W / 2, H / 2 + 112);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
