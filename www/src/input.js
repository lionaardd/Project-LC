export class Input {
  constructor(root) {
    this.root = root;
    this.mx = 0; this.my = 0; this.running = false;
    this.q = new Set(); this.keys = new Set(); this.btnPtr = new Map();
    this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.base = root.querySelector('#joy');
    this.knob = root.querySelector('#knob');
    this.touchRun = false;

    addEventListener('keydown', e => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (e.repeat) return;
      if (k === 'e' || k === ' ' || k === 'enter') this.q.add('action');
      if (k === 'f') this.q.add('torch');
      if (k === 'q') this.q.add('scan');
      if (k === 'escape') this.q.add('exit');
    });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => { this.keys.clear(); this.touchRun = false; });

    root.addEventListener('pointerdown', e => this.down(e));
    root.addEventListener('pointermove', e => this.move(e));
    root.addEventListener('pointerup', e => this.up(e));
    root.addEventListener('pointercancel', e => this.up(e));
    root.addEventListener('contextmenu', e => e.preventDefault());
  }

  setVisible(v) {
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.root.classList.toggle('hidden', !v);
    this.root.classList.toggle('kb', !touch);
  }

  down(e) {
    e.preventDefault();
    const b = e.target.closest('[data-btn]');
    if (b) {
      const n = b.dataset.btn;
      b.classList.add('on');
      this.btnPtr.set(e.pointerId, b);
      if (n === 'run') this.touchRun = true; else this.q.add(n);
      try { b.setPointerCapture(e.pointerId); } catch (_) { }
      return;
    }
    if (this.joy.id === null && e.clientX < innerWidth * 0.6) {
      Object.assign(this.joy, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 });
      this.base.style.left = e.clientX + 'px';
      this.base.style.top = e.clientY + 'px';
      this.base.classList.add('on');
      this.knob.style.transform = 'translate(-50%,-50%)';
      try { this.root.setPointerCapture(e.pointerId); } catch (_) { }
    }
  }

  move(e) {
    if (e.pointerId !== this.joy.id) return;
    let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
    const R = 46, d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    this.joy.x = dx / R; this.joy.y = dy / R;
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  up(e) {
    if (e.pointerId === this.joy.id) {
      this.joy.id = null; this.joy.x = this.joy.y = 0;
      this.base.classList.remove('on');
    }
    const b = this.btnPtr.get(e.pointerId);
    if (b) {
      this.btnPtr.delete(e.pointerId);
      b.classList.remove('on');
      if (b.dataset.btn === 'run') this.touchRun = false;
    }
  }

  poll() {
    let x = this.joy.x, y = this.joy.y;
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft')) x -= 1;
    if (k.has('d') || k.has('arrowright')) x += 1;
    if (k.has('w') || k.has('arrowup')) y -= 1;
    if (k.has('s') || k.has('arrowdown')) y += 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    this.mx = x; this.my = y;
    this.running = this.touchRun || k.has('shift');
  }

  consume(n) {
    if (this.q.has(n)) { this.q.delete(n); return true; }
    return false;
  }

  clear() { this.q.clear(); }
}
