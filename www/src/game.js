import { generate, T, MW, MH, SHIP, CONSOLE, WALL, tileAt, bfs, los, monsterPass } from './map.js';
import { SCRAP, START_QUOTA, DAY_LEN } from './data.js';
import { audio } from './audio.js';

const WALK = 34, RUN = 56, STAM = 2.6, NET_DT = 1 / 15, R = 2.9;
const SCAN_CD = 5, SCAN_DUR = 3.2, SCAN_R = 130, SCARE_LEN = 1.7, REACH = 16;
const LAMP_R = { fluo: 66, sodium: 60, emerg: 56, exit: 30 };
const W_ST = 0, I_ST = 1, C_ST = 2; // wander / investigate / chase
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const lerpA = (a, b, k) => a + angDiff(a, b) * k;
const pan = dx => Math.max(-1, Math.min(1, dx / 90));

export class Game {
  constructor(o) {
    this.isHost = o.isHost; this.net = o.net; this.localId = o.localId;
    this.r = o.renderer; this.input = o.input;
    this.STAM = STAM; this.DAY_LEN = DAY_LEN; this.SCARE_LEN = SCARE_LEN;
    this.time = 0; this.scan = null; this.scare = 0; this.prompt = null; this.litT = null;
    this.players = new Map(); this.items = []; this.monsters = []; this.map = null;
    this.day = 1; this.quota = START_QUOTA; this.total = 0; this.gain = 0; this.cycle = 0;
    this.phase = 'wait'; this.clock = 0; this.phaseT = 0; this.msg = ''; this.banner = ''; this.bannerT = 0;
    this.netT = 0; this.outEv = []; this.noises = []; this.floats = [];
    this.scanCd = 0; this.launchArm = 0; this.spect = null;
    this.fear = 0; this.hbT = 0; this.shake = 0; this.hint = ''; this.lostAll = false;
    this.setRoster(o.roster || []);
    audio.ambientStart();
  }

  get me() { return this.players.get(this.localId); }

  // ---------- giocatori ----------
  setRoster(roster) {
    for (const r of roster) {
      const p = this.players.get(r.id);
      if (p) p.name = r.name; else this.addPlayer(r.id, r.name);
    }
    for (const id of [...this.players.keys()]) if (!roster.some(r => r.id === id)) this.removePlayer(id);
  }

  addPlayer(id, name) {
    const p = {
      id, name, x: 0, y: 0, a: -Math.PI / 2, tx: 0, ty: 0, ta: 0, torch: false, run: false, moving: false,
      alive: true, carry: -1, bat: 100, stam: STAM, exh: false, inShip: true, anim: 0, stepAcc: 0,
    };
    if (this.map) {
      const sp = this.map.spawns[this.players.size % this.map.spawns.length];
      p.x = p.tx = sp.x; p.y = p.ty = sp.y;
    }
    this.players.set(id, p);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (this.isHost && p.carry >= 0) { const it = this.items[p.carry]; it.state = 0; it.x = p.x; it.y = p.y; }
    this.players.delete(id);
    if (this.spect === id) this.spect = null;
  }

  inShip(p) {
    const t = tileAt(this.map, Math.floor(p.x / T), Math.floor(p.y / T));
    return t === SHIP || t === CONSOLE;
  }

  viewTarget() {
    const me = this.me;
    if (me && me.alive) return me;
    const s = this.players.get(this.spect);
    if (s && s.alive) return s;
    for (const p of this.players.values()) if (p.alive) { this.spect = p.id; return p; }
    return me || { x: 0, y: 0 };
  }

  cycleSpect() {
    const alive = [...this.players.values()].filter(p => p.alive && p.id !== this.localId);
    if (!alive.length) return;
    const i = alive.findIndex(p => p.id === this.spect);
    this.spect = alive[(i + 1) % alive.length].id;
  }

  // ---------- giorno ----------
  dayMsg() {
    return { t: 'day', seed: this.map.seed, day: this.day, quota: this.quota, total: this.total, cycle: this.cycle, ids: [...this.players.keys()] };
  }

  startDay() {
    const d = {
      t: 'day', seed: (Math.random() * 2 ** 31) | 0, day: this.day, quota: this.quota, total: this.total,
      cycle: this.cycle, ids: [...this.players.keys()],
    };
    this.applyDay(d);
    this.monsters = this.map.monsters.map((s, i) => ({
      id: i, x: s.x, y: s.y, a: 0, st: W_ST, path: null, pi: 0, repath: 0, wait: 1 + Math.random() * 3,
      tgt: null, lost: 0, lx: 0, ly: 0, gx: 0, gy: 0, anim: 0, sndT: 1 + Math.random() * 2, growlT: 0,
    }));
    if (this.net) this.net.broadcast(d);
  }

  applyDay(d) {
    this.day = d.day; this.quota = d.quota; this.total = d.total; this.cycle = d.cycle;
    this.gain = 0; this.clock = 0; this.phase = 'play'; this.msg = ''; this.lostAll = false;
    this.map = generate(d.seed, d.cycle * 3 + d.day);
    this.items = this.map.items.map(i => ({ ...i }));
    this.r.buildBase(this.map);
    this.computeLit();
    this.scan = null; this.scare = 0;
    if (!this.isHost) this.monsters = [];
    let k = 0;
    for (const id of d.ids || [...this.players.keys()]) {
      const p = this.players.get(id);
      if (!p) continue;
      const sp = this.map.spawns[k++ % this.map.spawns.length];
      Object.assign(p, { x: sp.x, y: sp.y, tx: sp.x, ty: sp.y, alive: true, carry: -1, bat: 100, stam: STAM, torch: false, inShip: true, a: -Math.PI / 2 });
    }
    this.banner = d.day === 1 && d.cycle === 0 ? 'RACCOGLI ROTTAMI E PORTALI ALLA NAVE'
      : d.day === 1 ? `QUOTA RAGGIUNTA! NUOVA QUOTA ${d.quota}$` : `GIORNO ${d.day} - QUOTA ${d.total}/${d.quota}$`;
    this.bannerT = 5;
    this.spect = null;
    this.input.clear();
  }

  // celle illuminate dalle lampade: lì i mostri ti vedono da più lontano
  computeLit() {
    const m = this.map, lit = new Uint8Array(MW * MH);
    for (const l of m.lamps) {
      if (l.type === 'exit') continue;
      const r = LAMP_R[l.type] * 0.7, tr = Math.ceil(r / T), lx = Math.floor(l.x / T), ly = Math.floor(l.y / T);
      for (let ty = ly - tr; ty <= ly + tr; ty++) for (let tx = lx - tr; tx <= lx + tr; tx++) {
        if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) continue;
        const cx = tx * T + 4, cy = ty * T + 4;
        if (Math.hypot(cx - l.x, cy - l.y) <= r && los(m, l.x, l.y, cx, cy)) lit[ty * MW + tx] = 1;
      }
    }
    this.litT = lit;
  }

  isLit(p) { return !!this.litT && this.litT[Math.floor(p.y / T) * MW + Math.floor(p.x / T)] === 1; }

  beginLeave(msg, lost = false) {
    if (this.phase !== 'play') return;
    this.phase = 'leaving'; this.phaseT = 3.5; this.msg = msg; this.lostAll = lost;
    this.emit({ e: 'horn' });
  }

  finishDay() {
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (!this.inShip(p)) {
        p.alive = false;
        if (p.carry >= 0) { this.items[p.carry].state = 0; p.carry = -1; }
      } else if (p.carry >= 0) {
        const it = this.items[p.carry];
        it.state = 2; this.gain += it.value; p.carry = -1;
      }
    }
    if (this.lostAll) this.gain = 0;
    this.total += this.gain;
    this.msg = (this.lostAll ? `GIORNO ${this.day}: ROTTAMI PERSI` : `GIORNO ${this.day}: +${this.gain}$`) + `\nTOTALE ${this.total}/${this.quota}$`;
    this.gain = 0;
    this.phase = 'summary'; this.phaseT = 5;
  }

  nextDay() {
    if (this.day >= 3) {
      if (this.total >= this.quota) {
        this.total -= this.quota;
        this.quota = Math.round(this.quota * 1.6 / 10) * 10;
        this.cycle++; this.day = 1;
        this.startDay();
      } else {
        this.phase = 'gameover'; this.phaseT = 7;
        this.msg = `QUOTA MANCATA\n${this.total}/${this.quota}$\nSEI LICENZIATO`;
      }
    } else { this.day++; this.startDay(); }
  }

  clockStr() {
    const mins = 8 * 60 + Math.floor(Math.min(this.clock, DAY_LEN) / DAY_LEN * 96) * 10;
    return String(Math.floor(mins / 60) % 24).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  }

  // ---------- azioni ----------
  actionFor(p) {
    if (!p || !p.alive || this.phase !== 'play') return null;
    if (p.carry >= 0) {
      const n = SCRAP[this.items[p.carry].type].n;
      return p.inShip ? { k: 'dep', label: `DEPOSITA ${n}` } : { k: 'drop', label: `LASCIA ${n}` };
    }
    let best = null, bd = REACH;
    for (const it of this.items) {
      if (it.state !== 0) continue;
      const d = Math.hypot(it.x - p.x, it.y - p.y);
      if (d < bd) { bd = d; best = it; }
    }
    if (best) return { k: 'pick', id: best.id, label: `PRENDI ${SCRAP[best.type].n}` };
    if (dist(p, this.map.console) < 18)
      return { k: 'launch', label: this.launchArm > 0 ? 'ANCORA PER DECOLLARE' : 'DECOLLA' };
    return null;
  }

  doAction(p, forced) {
    const a = forced || this.actionFor(p);
    if (!a) return;
    if (a.k === 'launch' && this.launchArm <= 0) { this.launchArm = 2.5; audio.ui(); return; }
    if (this.isHost) this.handleAction(p.id, a);
    else this.net.send({ t: 'act', k: a.k, id: a.id, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  }

  handleAction(pid, a) {
    const p0 = this.players.get(pid);
    if (!p0 || !p0.alive || this.phase !== 'play') return;
    // per i remoti usa l'ultima posizione ricevuta (non quella interpolata)
    if (pid !== this.localId) { p0.x = p0.tx; p0.y = p0.ty; p0.inShip = this.inShip(p0); }
    const p = p0;
    if (a.k === 'pick') {
      const it = this.items[a.id];
      if (p.carry >= 0 || !it || it.state !== 0 || Math.hypot(it.x - p.x, it.y - p.y) > 18) return;
      it.state = 1; p.carry = it.id;
      this.emit({ e: 'pick', x: p.x, y: p.y });
    } else if (a.k === 'drop') {
      if (p.carry < 0) return;
      const it = this.items[p.carry];
      it.state = 0; it.x = p.x + Math.cos(p.a) * 4; it.y = p.y + 2; p.carry = -1;
      this.noises.push({ x: p.x, y: p.y, r: 55 });
      this.emit({ e: 'drop', x: p.x, y: p.y });
    } else if (a.k === 'dep') {
      if (p.carry < 0 || !this.inShip(p)) return;
      const it = this.items[p.carry];
      it.state = 2; p.carry = -1; this.gain += it.value;
      this.emit({ e: 'dep', v: it.value, x: p.x, y: p.y });
    } else if (a.k === 'launch') {
      if (dist(p, this.map.console) > 22) return;
      this.beginLeave('LA NAVE DECOLLA');
    }
  }

  kill(p) {
    if (!p.alive) return;
    p.alive = false;
    if (p.carry >= 0) { const it = this.items[p.carry]; it.state = 0; it.x = p.x; it.y = p.y; p.carry = -1; }
    this.emit({ e: 'death', id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
  }

  // ---------- eventi ----------
  emit(e) {
    this.onEvent(e);
    if (this.net) this.outEv.push(e);
  }

  onEvent(e) {
    const L = this.viewTarget();
    const near = (x, y, r) => { const d = Math.hypot(x - L.x, y - L.y); return d < r ? 1 - d / r : 0; };
    switch (e.e) {
      case 'death': {
        const p = this.players.get(e.id);
        if (p) { p.alive = false; p.x = p.tx = e.x; p.y = p.ty = e.y; p.carry = -1; }
        if (e.id === this.localId) {
          this.scare = SCARE_LEN; this.shake = 1;
          audio.jumpscare();
          try { navigator.vibrate && navigator.vibrate([300, 60, 500]); } catch (_) { }
        }
        else { const v = near(e.x, e.y, 220); if (v) audio.death(0.15 + v * 0.5); }
        break;
      }
      case 'dep':
        this.floats.push({ text: `+${e.v}$`, x: e.x, y: e.y - 10, t: 1.6 });
        if (near(e.x, e.y, 120)) audio.deposit();
        break;
      case 'pick': { const v = near(e.x, e.y, 100); if (v) audio.pickup(0.05 + v * 0.1, pan(e.x - L.x)); break; }
      case 'drop': { const v = near(e.x, e.y, 160); if (v) audio.clang(v * 0.5, pan(e.x - L.x)); break; }
      case 'horn': audio.horn(); this.shake = 0.6; break;
      case 'alert': {
        const m = this.monsters[e.i];
        if (m) { const v = near(m.x, m.y, 160); if (v) audio.screech(0.2 + v * 0.6, pan(m.x - L.x)); }
        break;
      }
    }
  }

  // ---------- rete ----------
  snapshot() {
    const ps = [];
    for (const p of this.players.values())
      ps.push([p.id, Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.a * 100) / 100,
        (p.torch ? 1 : 0) | (p.run ? 2 : 0) | (p.moving ? 4 : 0) | (p.alive ? 8 : 0) | (p.inShip ? 16 : 0), p.carry, p.bat | 0]);
    const s = {
      t: 's', ph: this.phase, ck: Math.round(this.clock * 10) / 10, msg: this.msg, g: this.gain, tot: this.total,
      ms: this.monsters.map(m => [Math.round(m.x), Math.round(m.y), m.st, Math.round(m.a * 100) / 100]),
      it: this.items.map(i => [i.state, Math.round(i.x), Math.round(i.y)]), ps,
    };
    if (this.outEv.length) { s.ev = this.outEv; this.outEv = []; }
    return s;
  }

  onClientMsg(pid, m) {
    const p = this.players.get(pid);
    if (!p) return;
    if (m.t === 'st') {
      if (!p.alive || this.phase !== 'play') return;
      p.tx = m.x; p.ty = m.y; p.ta = m.a; p.bat = m.bat;
      p.torch = !!(m.fl & 1); p.run = !!(m.fl & 2); p.moving = !!(m.fl & 4);
    } else if (m.t === 'act') {
      if (p.alive && typeof m.x === 'number') { p.tx = m.x; p.ty = m.y; }
      this.handleAction(pid, m);
    }
  }

  onHostMsg(m) {
    if (m.t === 'day') this.applyDay(m);
    else if (m.t === 's') this.applySnap(m);
  }

  applySnap(s) {
    if (!this.map) return;
    if (s.ph !== this.phase && s.ph === 'leaving') this.shake = 0.6;
    this.phase = s.ph; this.clock = s.ck; this.msg = s.msg; this.gain = s.g; this.total = s.tot;
    for (const [id, x, y, a, fl, carry, bat] of s.ps) {
      let p = this.players.get(id);
      if (!p) p = this.addPlayer(id, '?');
      p.alive = !!(fl & 8); p.carry = carry;
      if (id === this.localId) continue;
      p.tx = x; p.ty = y; p.ta = a; p.bat = bat;
      p.torch = !!(fl & 1); p.run = !!(fl & 2); p.moving = !!(fl & 4); p.inShip = !!(fl & 16);
    }
    s.ms.forEach(([x, y, st, a], i) => {
      let m = this.monsters[i];
      if (!m) m = this.monsters[i] = { id: i, x, y, a, anim: 0, sndT: 1 + Math.random(), growlT: 0 };
      m.tx = x; m.ty = y; m.st = st; m.ta = a;
    });
    this.monsters.length = s.ms.length;
    s.it.forEach(([st, x, y], i) => {
      const it = this.items[i];
      if (!it) return;
      it.state = st;
      if (st === 0) { it.x = x; it.y = y; }
    });
    if (s.ev) for (const e of s.ev) this.onEvent(e);
  }

  // ---------- movimento ----------
  solid(x, y, mon) {
    const t = tileAt(this.map, Math.floor(x / T), Math.floor(y / T));
    return t === WALL || (mon && t !== 0);
  }

  blocked(x, y, mon) {
    return this.solid(x - R, y - R, mon) || this.solid(x + R, y - R, mon) || this.solid(x - R, y + R, mon) || this.solid(x + R, y + R, mon);
  }

  move(e, dx, dy, mon) {
    let moved = false;
    if (!this.blocked(e.x + dx, e.y, mon)) { e.x += dx; moved = true; }
    if (!this.blocked(e.x, e.y + dy, mon)) { e.y += dy; moved = true; }
    return moved;
  }

  // ---------- loop ----------
  update(dt) {
    if (this.phase === 'wait') { this.r.draw(this); return; }
    const me = this.me;
    if (me) this.updateLocal(me, dt);

    for (const p of this.players.values()) {
      if (p === me) continue;
      const k = Math.min(1, dt * 12);
      if (p.alive) {
        const ox = p.x, oy = p.y;
        p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.a = lerpA(p.a, p.ta, k);
        p.anim += Math.hypot(p.x - ox, p.y - oy);
        if (this.isHost && this.map) p.inShip = this.inShip(p);
      }
    }
    if (!this.isHost) {
      const k = Math.min(1, dt * 10);
      for (const m of this.monsters) {
        m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k; m.a = lerpA(m.a, m.ta, k);
        m.anim += dt * (m.st === C_ST ? 2 : 1);
      }
    }

    if (this.isHost) this.sim(dt);

    this.netT += dt;
    if (this.net && this.netT >= NET_DT) {
      this.netT = 0;
      if (this.isHost) this.net.broadcast(this.snapshot());
      else if (me) this.net.send({
        t: 'st', x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, a: Math.round(me.a * 100) / 100,
        fl: (me.torch ? 1 : 0) | (me.run ? 2 : 0) | (me.moving ? 4 : 0), bat: me.bat | 0,
      });
    }

    this.sounds(dt);
    this.time += dt;
    this.scare = Math.max(0, this.scare - dt);
    this.scanCd = Math.max(0, this.scanCd - dt);
    this.updateScan(dt);
    this.launchArm = Math.max(0, this.launchArm - dt);
    this.bannerT = Math.max(0, this.bannerT - dt);
    this.shake = this.phase === 'leaving' ? 0.5 : Math.max(0, this.shake - dt);
    for (const f of this.floats) { f.t -= dt; f.y -= dt * 8; }
    this.floats = this.floats.filter(f => f.t > 0);

    this.prompt = null;
    if (me && me.alive) {
      const a = this.actionFor(me);
      if (a && a.k === 'pick') { const it = this.items[a.id]; this.prompt = { k: 'pick', x: it.x, y: it.y, label: a.label.replace('PRENDI ', '') }; }
      else if (a && a.k === 'launch') this.prompt = { k: 'launch', x: this.map.console.x, y: this.map.console.y, label: a.label };
    }

    this.r.draw(this);
  }

  updateLocal(p, dt) {
    const inp = this.input;
    if (inp.consume('torch') && p.alive) this.toggleTorch(p);
    if (inp.consume('scan') && p.alive) this.startScan();
    if (inp.consume('hand') && p.alive && p.carry >= 0) this.doAction(p, this.handAction(p));
    const act = inp.consume('action');
    if (!p.alive) { p.moving = false; if (act) this.cycleSpect(); return; }
    if (this.phase !== 'play') { p.moving = false; p.run = false; return; }

    let mx = inp.mx, my = inp.my;
    const mag = Math.hypot(mx, my);
    p.moving = mag > 0.15;
    if (p.stam <= 0) p.exh = true;
    if (p.exh && p.stam > 1) p.exh = false;
    p.run = inp.running && p.moving && !p.exh;
    p.stam = p.run ? Math.max(0, p.stam - dt) : Math.min(STAM, p.stam + dt * (p.moving ? 0.45 : 0.9));
    if (p.moving) {
      const w = p.carry >= 0 ? SCRAP[this.items[p.carry].type].w : 0;
      const sp = (p.run ? RUN : WALK) * (1 - w * 0.45) * Math.min(1, mag);
      mx /= mag; my /= mag;
      const ox = p.x, oy = p.y;
      this.move(p, mx * sp * dt, my * sp * dt, false);
      const d = Math.hypot(p.x - ox, p.y - oy);
      p.anim += d; p.stepAcc += d;
      if (p.stepAcc > (p.run ? 11 : 9)) { p.stepAcc = 0; audio.step(p.run ? 0.2 : 0.1, 0); }
    }
    // mira: levetta destra > mouse > direzione di marcia
    if (inp.aim.active) p.a = lerpA(p.a, Math.atan2(inp.aim.y, inp.aim.x), Math.min(1, dt * 18));
    else if (inp.mouseRecent) {
      const sx = p.x - this.r.cx, sy = p.y - 3 - this.r.cy;
      p.a = lerpA(p.a, Math.atan2(inp.mouse.y - sy, inp.mouse.x - sx), Math.min(1, dt * 18));
    } else if (p.moving) p.a = lerpA(p.a, Math.atan2(my, mx), Math.min(1, dt * 10));
    p.inShip = this.inShip(p);
    if (p.torch) p.bat = Math.max(0, p.bat - dt * 0.9);
    if (p.inShip) p.bat = Math.min(100, p.bat + dt * 12);
    if (act) this.doAction(p);
  }

  toggleTorch(p) { p.torch = !p.torch; audio.torch(); }

  handAction(p) {
    if (p.carry < 0) return null;
    return { k: this.inShip(p) ? 'dep' : 'drop' };
  }

  startScan() {
    if (this.scanCd > 0 || this.phase !== 'play') return;
    this.scanCd = SCAN_CD;
    this.scan = { t: 0, r: 0, left: SCAN_DUR };
    for (const it of this.items) it.scanned = false;
    for (const m of this.monsters) m.scanned = false;
    audio.scanEerie();
  }

  updateScan(dt) {
    const s = this.scan;
    if (!s) return;
    s.t += dt; s.left -= dt;
    s.r = Math.min(1, s.t / 0.8) * SCAN_R;
    const o = this.viewTarget();
    for (const it of this.items) if (!it.scanned && it.state === 0 && Math.hypot(it.x - o.x, it.y - o.y) <= s.r) { it.scanned = true; audio.ping(0.05); }
    for (const m of this.monsters) if (!m.scanned && Math.hypot(m.x - o.x, m.y - o.y) <= s.r) m.scanned = true;
    if (s.left <= 0) this.scan = null;
  }

  // tocco sullo schermo (coordinate canvas): hotbar, oggetti nel mondo, console
  tap(x, y) {
    const me = this.me;
    if (!me || this.phase === 'wait') return false;
    const sl = this.r.slots, inR = r => r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
    if (!me.alive) {
      if (this.scare > 0) return true;
      if (y > 20) { this.cycleSpect(); return true; }
      return false;
    }
    if (inR(sl.torch)) { this.toggleTorch(me); return true; }
    if (inR(sl.scan)) { this.startScan(); return true; }
    if (inR(sl.hand)) { if (me.carry >= 0) this.doAction(me, this.handAction(me)); return true; }
    if (this.phase !== 'play') return false;
    const wx = x + this.r.cx, wy = y + this.r.cy;
    // oggetto toccato (entro portata)
    let best = null, bd = 13;
    for (const it of this.items) {
      if (it.state !== 0 || Math.hypot(it.x - me.x, it.y - me.y) > REACH + 4) continue;
      const d = Math.hypot(it.x - wx, it.y - wy);
      if (d < bd) { bd = d; best = it; }
    }
    if (best && me.carry < 0) { this.doAction(me, { k: 'pick', id: best.id }); return true; }
    const c = this.map.console;
    if (Math.hypot(c.x - wx, c.y - wy) < 14 && dist(me, c) < 22) {
      this.doAction(me, { k: 'launch', label: '' });
      return true;
    }
    return false;
  }

  sim(dt) {
    if (this.phase === 'play') {
      this.clock += dt;
      for (const p of this.players.values())
        if (p.carry >= 0) { const it = this.items[p.carry]; it.x = p.x; it.y = p.y; }
      this.updateMonsters(dt);
      if (this.clock >= DAY_LEN) this.beginLeave('MEZZANOTTE: LA NAVE PARTE');
      else if (this.players.size && ![...this.players.values()].some(p => p.alive)) this.beginLeave('EQUIPAGGIO PERDUTO', true);
    } else if (this.phase === 'leaving') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.finishDay();
    } else if (this.phase === 'summary') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.nextDay();
    } else if (this.phase === 'gameover') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.day = 1; this.cycle = 0; this.quota = START_QUOTA; this.total = 0; this.startDay(); }
    }
  }

  // ---------- mostri (solo host) ----------
  pathTo(m, x, y) {
    const sx = Math.floor(m.x / T), sy = Math.floor(m.y / T);
    let tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (!monsterPass(tileAt(this.map, tx, ty))) {
      let found = false;
      for (let r = 1; r <= 2 && !found; r++)
        for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r; dx++)
          if (monsterPass(tileAt(this.map, tx + dx, ty + dy))) { tx += dx; ty += dy; found = true; break; }
    }
    m.path = bfs(this.map, sx, sy, tx, ty, monsterPass);
    m.pi = 0;
  }

  moveToward(m, tx, ty, sp, dt) {
    const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy);
    if (d < 1) return true;
    const s = Math.min(d, sp * dt);
    m.a = Math.atan2(dy, dx);
    this.move(m, dx / d * s, dy / d * s, true);
    return d < 3;
  }

  follow(m, sp, dt) {
    if (!m.path || m.pi >= m.path.length) return true;
    const [tx, ty] = m.path[m.pi];
    if (this.moveToward(m, tx * T + 4, ty * T + 4, sp, dt)) m.pi++;
    return m.pi >= m.path.length;
  }

  updateMonsters(dt) {
    const map = this.map;
    const prey = [...this.players.values()].filter(p => p.alive && !p.inShip);
    const heard = [];
    for (const p of prey) {
      if (!p.moving) continue;
      let r = p.run ? 80 : 22;
      if (p.carry >= 0) r += SCRAP[this.items[p.carry].type].w * 40;
      heard.push({ x: p.x, y: p.y, r });
    }
    for (const n of this.noises) heard.push(n);
    this.noises = [];

    for (const m of this.monsters) {
      m.anim += dt * (m.st === C_ST ? 2 : 1);
      let seen = null, sd = 1e9;
      for (const p of prey) {
        const d = dist(m, p);
        if (d > 110) continue;
        const ang = Math.abs(angDiff(p.a, Math.atan2(m.y - p.y, m.x - p.x)));
        const lit = p.torch && p.bat > 0 && d < 105 && ang < 0.5;
        const chasing = m.st === C_ST && m.tgt === p.id && d < 75;
        const inLight = d < 95 && this.isLit(p);
        if ((d < 50 || lit || chasing || inLight) && los(map, m.x, m.y, p.x, p.y) && d < sd) { sd = d; seen = p; }
      }
      if (seen) {
        if (m.st !== C_ST) this.emit({ e: 'alert', i: m.id });
        m.st = C_ST; m.tgt = seen.id; m.lx = seen.x; m.ly = seen.y; m.lost = 0;
      } else if (m.st === C_ST) {
        m.lost += dt;
        if (m.lost > 2.5) { m.st = I_ST; m.gx = m.lx; m.gy = m.ly; m.path = null; m.wait = 0; m.repath = 0; }
      }
      if (m.st !== C_ST) for (const n of heard) {
        if (Math.hypot(n.x - m.x, n.y - m.y) < n.r) {
          m.st = I_ST; m.gx = n.x; m.gy = n.y; m.wait = 0;
          if (m.repath > 0.3) m.repath = 0.3;
          break;
        }
      }

      m.repath -= dt;
      if (m.st === C_ST) {
        const tx = seen ? seen.x : m.lx, ty = seen ? seen.y : m.ly;
        if (seen && sd < 26) this.moveToward(m, tx, ty, 46, dt);
        else {
          if (m.repath <= 0 || !m.path) { this.pathTo(m, tx, ty); m.repath = 0.4; }
          if (this.follow(m, 46, dt) && !seen) m.lost = 99;
        }
      } else if (m.st === I_ST) {
        if (m.repath <= 0 || !m.path) {
          this.pathTo(m, m.gx, m.gy); m.repath = 1;
          if (!m.path) m.st = W_ST;
        }
        if (m.path && this.follow(m, 30, dt)) {
          m.wait += dt;
          if (m.wait > 2.5) { m.st = W_ST; m.path = null; m.wait = 1; }
        }
      } else {
        if (m.wait > 0) m.wait -= dt;
        else if (!m.path) {
          const rooms = map.rooms, rm = rooms[1 + Math.floor(Math.random() * (rooms.length - 1))];
          this.pathTo(m, (rm.x + rm.w / 2) * T, (rm.y + rm.h / 2) * T);
          if (!m.path) m.wait = 1;
        } else if (this.follow(m, 18, dt)) { m.path = null; m.wait = 1 + Math.random() * 4; }
      }

      for (const p of prey) if (p.alive && dist(m, p) < 6) this.kill(p);
    }
  }

  // ---------- audio posizionale ----------
  sounds(dt) {
    const L = this.viewTarget();
    if (!L || !this.map) return;
    for (const p of this.players.values()) {
      if (p === this.me || !p.alive || !p.moving) continue;
      p.stepAcc += dt * (p.run ? RUN : WALK);
      if (p.stepAcc > (p.run ? 11 : 9)) {
        p.stepAcc = 0;
        const d = dist(p, L);
        if (d < 150) audio.step((1 - d / 150) * (p.run ? 0.18 : 0.09), pan(p.x - L.x));
      }
    }
    let fear = 0;
    if (this.phase === 'play') for (const m of this.monsters) {
      const d = dist(m, L);
      m.sndT -= dt;
      if (m.sndT <= 0) {
        m.sndT = m.st === C_ST ? 0.18 + Math.random() * 0.2 : 0.8 + Math.random() * 1.8;
        if (d < 170) audio.skitter(Math.pow(1 - d / 170, 1.6) * 0.55, pan(m.x - L.x), m.st === C_ST);
      }
      if (m.st === C_ST) {
        m.growlT -= dt;
        if (m.growlT <= 0) { m.growlT = 2 + Math.random() * 2; if (d < 170) audio.growl((1 - d / 170) * 0.5, pan(m.x - L.x)); }
      }
      if (m.st >= I_ST && d < 110) fear = Math.max(fear, 1 - d / 110);
      else if (d < 45) fear = Math.max(fear, (1 - d / 45) * 0.6);
    }
    this.fear += (fear - this.fear) * Math.min(1, dt * 3);
    if (this.fear > 0.05 && L.alive) {
      this.hbT -= dt;
      if (this.hbT <= 0) { this.hbT = 1.1 - this.fear * 0.7; audio.heartbeat(0.15 + this.fear * 0.35); }
    }
  }

  destroy() { audio.ambientStop(); }
}
