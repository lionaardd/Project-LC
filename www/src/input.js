// Doppia levetta (sinistra: movimento, destra: mira torcia), tocchi diegetici, tastiera + mouse.
export class Input {
  constructor(root, toCanvas) {
    this.root = root; this.toCanvas = toCanvas;
    this.onTap = null;
    this.mx = 0; this.my = 0; this.running = false;
    this.aim = { active: false, x: 0, y: 0 };
    this.mouse = { x: 0, y: 0, t: -1e9 };
    this.q = new Set(); this.keys = new Set(); this.pending = new Map();
    this.sticks = {
      L: { id: null, ox: 0, oy: 0, x: 0, y: 0, el: root.querySelector('#joyL') },
      R: { id: null, ox: 0, oy: 0, x: 0, y: 0, el: root.querySelector('#joyR') },
    };

    addEventListener('keydown', e => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (e.repeat) return;
      if (k === 'e' || k === ' ' || k === 'enter') this.q.add('action');
      if (k === 'f') this.q.add('torch');
      if (k === 'q') this.q.add('scan');
      if (k === 'g') this.q.add('hand');
      if (k === 'r') this.q.add('use');
      if (k >= '1' && k <= '4') this.q.add('slot' + (+k - 1));
      if (k === 'escape') this.q.add('exit');
    });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());

    root.addEventListener('pointerdown', e => this.down(e));
    root.addEventListener('pointermove', e => this.move(e));
    root.addEventListener('pointerup', e => this.up(e));
    root.addEventListener('pointercancel', e => this.up(e));
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.querySelector('[data-btn=exit]').addEventListener('pointerdown', e => { e.stopPropagation(); this.q.add('exit'); });
  }

  setVisible(v) {
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.root.classList.toggle('hidden', !v);
    this.root.classList.toggle('kb', !touch);
  }

  down(e) {
    e.preventDefault();
    const c = this.toCanvas(e.clientX, e.clientY);
    if (e.pointerType === 'mouse') { this.mouse = { x: c.x, y: c.y, t: performance.now() }; }
    const res = this.onTap ? this.onTap(c.x, c.y) : false;
    if (res && typeof res === 'object') { this.pending.set(e.pointerId, { res, t0: performance.now(), fired: false }); return; }
    if (res) return;
    if (e.pointerType === 'mouse') return;
    const st = e.clientX < innerWidth / 2 ? this.sticks.L : this.sticks.R;
    if (st.id !== null) return;
    Object.assign(st, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0, t0: performance.now(), maxD: 0, run: false });
    st.el.style.left = e.clientX + 'px';
    st.el.style.top = e.clientY + 'px';
    st.el.classList.add('on');
    st.el.firstElementChild.style.transform = 'translate(-50%,-50%)';
    try { this.root.setPointerCapture(e.pointerId); } catch (_) { }
  }

  move(e) {
    if (e.pointerType === 'mouse') {
      const c = this.toCanvas(e.clientX, e.clientY);
      this.mouse = { x: c.x, y: c.y, t: performance.now() };
      return;
    }
    for (const st of Object.values(this.sticks)) {
      if (st.id !== e.pointerId) continue;
      let dx = e.clientX - st.ox, dy = e.clientY - st.oy;
      const R = 46, d = Math.hypot(dx, dy);
      st.maxD = Math.max(st.maxD, d);
      // levetta sinistra: oltre l'anello esterno si corre
      const lim = st === this.sticks.L ? R * 1.55 : R;
      if (d > lim) { dx *= lim / d; dy *= lim / d; }
      const k = Math.min(1, R / Math.max(1, Math.hypot(dx, dy)));
      st.x = dx * k / R; st.y = dy * k / R;
      if (st === this.sticks.L) {
        const run = d > R * 1.3;
        if (run !== st.run) {
          st.run = run; st.el.classList.toggle('run', run);
          if (run) try { navigator.vibrate && navigator.vibrate(15); } catch (_) { }
        }
      }
      st.el.firstElementChild.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    }
  }

  up(e) {
    const pd = this.pending.get(e.pointerId);
    if (pd) { this.pending.delete(e.pointerId); if (!pd.fired) pd.res.tap(); }
    for (const st of Object.values(this.sticks)) {
      if (st.id !== e.pointerId) continue;
      // tocco rapido a destra senza trascinare = usa l'oggetto in mano (es. pala)
      if (st === this.sticks.R && performance.now() - st.t0 < 260 && st.maxD < 14) this.q.add('tapR');
      st.id = null; st.x = st.y = 0; st.run = false;
      st.el.classList.remove('on', 'run');
    }
  }

  poll() {
    // pressione lunga sugli slot = lascia l'oggetto
    for (const pd of this.pending.values()) {
      if (!pd.fired && performance.now() - pd.t0 > 450) {
        pd.fired = true; pd.res.hold();
        try { navigator.vibrate && navigator.vibrate(25); } catch (_) { }
      }
    }
    const L = this.sticks.L, R = this.sticks.R, k = this.keys;
    let x = L.x, y = L.y;
    if (k.has('a') || k.has('arrowleft')) x -= 1;
    if (k.has('d') || k.has('arrowright')) x += 1;
    if (k.has('w') || k.has('arrowup')) y -= 1;
    if (k.has('s') || k.has('arrowdown')) y += 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    this.mx = x; this.my = y;
    // corsa: levetta tirata fino in fondo, oppure Shift
    this.running = k.has('shift') || (L.id !== null && L.run);
    this.aim.active = R.id !== null && Math.hypot(R.x, R.y) > 0.25;
    this.aim.x = R.x; this.aim.y = R.y;
  }

  get mouseRecent() { return performance.now() - this.mouse.t < 4000; }

  consume(n) {
    if (this.q.has(n)) { this.q.delete(n); return true; }
    return false;
  }

  clear() { this.q.clear(); }
}
