import { generate, T, MW, MH, FLOOR, SHIP, CONSOLE, WALL, tileAt, bfs, los, solidT, EXT } from './map.js';
import { SCRAP, TOOLS, START_QUOTA, DAY_LEN, BODY_W, HEAVY_W, BODY_FINE } from './data.js';
import { audio } from './audio.js';
import { INTRO_FULL, INTRO_SHORT_FROM, FIRED_LEN } from './scenes.js';
import { makeMonster, updateMonsters, updateHazards, hitMonster, KINDS, A_NONE, A_LATCH, A_LUNGE, A_RECOVER, C_ST, I_ST, angDiff } from './monsters.js';
const MODES = ['', 'ceil', 'head', 'crawl', 'roam', 'crank', 'pop', 'idle', 'rage', 'hunt'];

const WALK = 34, RUN = 56, STAM = 2.6, NET_DT = 1 / 15, R = 2.9;
const SCAN_CD = 5, SCAN_DUR = 3.2, SCAN_R = 130, SCARE_LEN = 1.7, REACH = 16, SWING_CD = 0.7;
const LAMP_R = { fluo: 66, sodium: 60, emerg: 56, exit: 30 };
const START_CREDITS = 60;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerpA = (a, b, k) => a + angDiff(a, b) * k;
const pan = dx => Math.max(-1, Math.min(1, dx / 90));
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
// bit dello stato giocatore
const F = { torch: 1, run: 2, moving: 4, alive: 8, inShip: 16, latched: 32, talk: 64, walkie: 128, tumble: 256, swing: 512, flea: 1024 };

export class Game {
  constructor(o) {
    this.isHost = o.isHost; this.net = o.net; this.localId = o.localId;
    this.r = o.renderer; this.input = o.input; this.onTerminal = o.onTerminal || (() => { });
    this.netDt = o.netDt || NET_DT; this.snapN = 0; this.itSent = [];
    this.STAM = STAM; this.DAY_LEN = DAY_LEN; this.SCARE_LEN = SCARE_LEN;
    this.time = 0; this.scan = null; this.scare = 0; this.prompt = null; this.litT = null;
    this.hurtT = 0; this.parts = []; this.splats = [];
    this.clips = new Map(); this.clipSeq = 0; this.mimicSpawned = false;
    this.monPass = (t, idx) => {
      if (t !== FLOOR) return false;
      const di = this.map.doorAt[idx];
      return di < 0 || this.map.doors[di].type !== 'button' || this.map.doors[di].target === 1;
    };
    this.players = new Map(); this.items = []; this.monsters = []; this.map = null;
    this.day = 1; this.quota = START_QUOTA; this.total = 0; this.gain = 0; this.cycle = 0; this.credits = START_CREDITS;
    this.phase = 'wait'; this.clock = 0; this.phaseT = 0; this.msg = ''; this.banner = ''; this.bannerT = 0;
    this.netT = 0; this.outEv = []; this.noises = []; this.floats = [];
    this.scanCd = 0; this.launchArm = 0; this.spect = null;
    this.fear = 0; this.hbT = 0; this.brT = 0; this.shake = 0; this.lostAll = false;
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
      alive: true, bat: 100, stam: STAM, exh: false, inShip: true, anim: 0, stepAcc: 0,
      hp: 100, latched: -1, struggle: 0, inv: [-1, -1, -1, -1], slot: 0, walkie: false, talk: false,
      tumble: 0, kvx: 0, kvy: 0, swingT: 0, swingCd: 0, drip: 0, flea: false,
    };
    if (this.map) {
      const sp = this.map.spawns[this.players.size % this.map.spawns.length];
      p.x = p.tx = sp.x; p.y = p.ty = sp.y;
      if (this.isHost) this.giveTool(p, 'torch');
    }
    this.players.set(id, p);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (this.isHost) this.dropAll(p);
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

  // ---------- oggetti e inventario ----------
  itemW(it) { return it.kind === 's' ? SCRAP[it.type].w : it.kind === 't' ? TOOLS[it.type].w : BODY_W; }
  heavy(it) { return !!it && this.itemW(it) >= HEAVY_W; }
  itemName(it) { return it.kind === 's' ? SCRAP[it.type].n : it.kind === 't' ? TOOLS[it.type].n : 'CORPO DI ' + (this.players.get(it.type)?.name || '???'); }
  held(p) { const id = p.inv[p.slot]; return id >= 0 ? this.items[id] : null; }
  twoHanded(p) { return this.heavy(this.held(p)); }
  invItems(p) { return p.inv.filter(id => id >= 0 && this.items[id]).map(id => this.items[id]); }
  torchItem(p) { return this.invItems(p).find(it => it.kind === 't' && (it.type === 'torch' || it.type === 'pro')) || null; }
  hasTool(p, type) { return this.invItems(p).some(it => it.kind === 't' && it.type === type); }
  torchOn(p) { return p.alive && p.torch && p.bat > 0 && !!this.torchItem(p); }
  // la torcia illumina col fascio solo se la tieni in mano, altrimenti fa un alone fioco
  torchHeld(p) { const h = this.held(p); return !!h && h.kind === 't' && (h.type === 'torch' || h.type === 'pro'); }
  freeSlot(p) { if (p.inv[p.slot] < 0) return p.slot; return p.inv.indexOf(-1); }
  loadW(p) { return this.invItems(p).reduce((s, it) => s + this.itemW(it), 0); }

  newItem(o) {
    const it = { id: this.items.length, kind: 's', type: 0, value: 0, x: 0, y: 0, state: 0, bat: 100, owner: -1, ...o };
    this.items.push(it);
    return it;
  }

  giveTool(p, type, bat = 100) {
    const s = p.inv.indexOf(-1);
    if (s < 0) return null;
    const it = this.newItem({ kind: 't', type, state: 1, owner: p.id, bat, x: p.x, y: p.y });
    p.inv[s] = it.id;
    if (type === 'torch' || type === 'pro') p.bat = bat;
    return it;
  }

  dropAll(p) {
    p.inv.forEach((id, s) => {
      if (id < 0 || !this.items[id]) return;
      const it = this.items[id], a = Math.random() * Math.PI * 2;
      if (it.kind === 't' && (it.type === 'torch' || it.type === 'pro')) it.bat = p.bat;
      it.state = 0; it.owner = -1; it.x = p.x + Math.cos(a) * 5; it.y = p.y + Math.sin(a) * 4;
      p.inv[s] = -1;
    });
    p.torch = false; p.walkie = false;
  }

  slide(it, dx, dy) {
    const steps = 8;
    for (let k = 0; k < steps; k++) {
      const nx = it.x + dx / steps, ny = it.y + dy / steps;
      if (this.solid(nx, it.y)) dx = 0; else it.x = nx;
      if (this.solid(it.x, ny)) dy = 0; else it.y = ny;
    }
  }

  // ---------- voci registrate per il mimo ----------
  addClip(pid, id, data, sr = 16000) {
    if (!this.clips.has(pid)) this.clips.set(pid, []);
    const arr = this.clips.get(pid);
    arr.push({ id, data, sr });
    if (arr.length > 8) arr.shift();
  }

  spawnMimic() {
    const pids = [...this.clips.keys()].filter(pid => this.clips.get(pid).length && this.players.has(pid));
    if (!pids.length) return;
    const rooms = this.map.rooms.slice(1).sort(() => Math.random() - 0.5);
    for (const rm of rooms) {
      const x = (rm.x + Math.floor(rm.w / 2)) * T + 4, y = (rm.y + Math.floor(rm.h / 2)) * T + 4;
      if ([...this.players.values()].some(p => Math.hypot(p.x - x, p.y - y) < 200)) continue;
      const m = makeMonster({ kind: 'mimic', x, y, skin: pids[Math.floor(Math.random() * pids.length)] }, this.monsters.length);
      this.monsters.push(m);
      this.mimicSpawned = true;
      return;
    }
  }

  // ---------- giorno ----------
  dayMsg() {
    return { t: 'day', seed: this.map.seed, day: this.day, quota: this.quota, total: this.total, cycle: this.cycle, ids: [...this.players.keys()] };
  }

  startDay() {
    // gli attrezzi dei sopravvissuti passano al giorno dopo
    const keep = new Map();
    for (const p of this.players.values()) {
      const tools = p.alive && this.map ? this.invItems(p).filter(it => it.kind === 't').map(it => ({ type: it.type, bat: it.type === 'torch' || it.type === 'pro' ? p.bat : it.bat })) : [];
      keep.set(p.id, tools);
    }
    const d = {
      t: 'day', seed: (Math.random() * 2 ** 31) | 0, day: this.day, quota: this.quota, total: this.total,
      cycle: this.cycle, ids: [...this.players.keys()],
    };
    this.applyDay(d);
    for (const p of this.players.values()) {
      for (const tl of keep.get(p.id) || []) this.giveTool(p, tl.type, Math.max(tl.bat, 0));
      if (!this.torchItem(p)) this.giveTool(p, 'torch');
      const tor = this.torchItem(p); if (tor) p.bat = Math.max(p.bat, 100);
    }
    this.monsters = this.map.monsters.map((s, i) => makeMonster(s, i));
    this.mimicSpawned = false; this.itSent = []; this.snapN = 0;
    if (this.net) this.net.broadcast(d);
  }

  applyDay(d) {
    this.day = d.day; this.quota = d.quota; this.total = d.total; this.cycle = d.cycle;
    this.gain = 0; this.clock = 0; this.phase = 'intro'; this.msg = ''; this.lostAll = false;
    this.introT = 0; this.introOff = d.day === 1 ? 0 : INTRO_SHORT_FROM; this.introLen = INTRO_FULL - this.introOff;
    if (this.introSnd) this.introSnd.stop(0.1);
    this.introSnd = audio.play('descent', 0.9, 0, 1, this.introOff);
    this.map = generate(d.seed, d.cycle * 3 + d.day);
    this.items = this.map.items.map(i => ({ ...i, kind: 's', bat: 0, owner: -1 }));
    this.r.buildBase(this.map);
    this.computeLit();
    this.scan = null; this.scare = 0; this.hurtT = 0; this.parts = []; this.splats = [];
    if (!this.isHost) this.monsters = [];
    let k = 0;
    for (const id of d.ids || [...this.players.keys()]) {
      const p = this.players.get(id);
      if (!p) continue;
      const sp = this.map.spawns[k++ % this.map.spawns.length];
      Object.assign(p, {
        x: sp.x, y: sp.y, tx: sp.x, ty: sp.y, alive: true, stam: STAM, torch: false, inShip: true, a: -Math.PI / 2,
        hp: 100, latched: -1, struggle: 0, inv: [-1, -1, -1, -1], walkie: false, tumble: 0, flea: false,
      });
    }
    this.banner = d.day === 1 && d.cycle === 0 ? 'RACCOGLI ROTTAMI E PORTALI ALLA NAVE'
      : d.day === 1 ? `QUOTA RAGGIUNTA! NUOVA QUOTA ${d.quota}$` : `GIORNO ${d.day} - QUOTA ${d.total}/${d.quota}$`;
    this.bannerT = 0;
    this.spect = null;
    this.input.clear();
  }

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

  inFacility(p) { return tileAt(this.map, Math.floor(p.x / T), Math.floor(p.y / T)) === FLOOR; }
  ambient() { return Math.max(0.08, 0.8 - 0.72 * Math.min(1, this.clock / DAY_LEN)); }

  isLit(p) { return !!this.litT && this.litT[Math.floor(p.y / T) * MW + Math.floor(p.x / T)] === 1; }

  beginPlay() {
    if (this.phase !== 'intro') return;
    this.phase = 'play'; this.bannerT = 5;
    if (this.introT < this.introLen - 0.3 && this.introSnd) this.introSnd.stop(0.4);
  }

  beginLeave(msg, lost = false) {
    if (this.phase !== 'play') return;
    this.phase = 'leaving'; this.phaseT = 3.5; this.msg = msg; this.lostAll = lost;
    this.emit({ e: 'horn' });
  }

  finishDay() {
    let deaths = 0, recovered = 0;
    for (const p of this.players.values()) {
      if (p.alive && !this.inShip(p)) { p.alive = false; this.dropAll(p); }
      if (!p.alive) { deaths++; continue; }
      p.inv.forEach((id, s) => {
        const it = this.items[id];
        if (!it) return;
        if (it.kind === 's') { it.state = 2; this.gain += it.value; this.credits += it.value; p.inv[s] = -1; }
        else if (it.kind === 'b') { recovered++; it.state = 2; p.inv[s] = -1; }
      });
    }
    for (const it of this.items) if (it.kind === 'b' && it.state === 0 && this.inShip(it)) recovered++;
    if (this.lostAll) { this.credits -= this.gain; this.gain = 0; }
    const fine = Math.max(0, deaths - recovered) * BODY_FINE;
    this.credits = Math.max(0, this.credits - fine);
    this.total += this.gain;
    this.msg = (this.lostAll ? `GIORNO ${this.day}: ROTTAMI PERSI` : `GIORNO ${this.day}: +${this.gain}$`) +
      `\nTOTALE ${this.total}/${this.quota}$` + (fine ? `\nMULTA CORPI NON RECUPERATI: -${fine}` : '') + `\nCREDITI ${this.credits}`;
    this.gain = 0;
    this.phase = 'summary'; this.phaseT = 5.5;
  }

  nextDay() {
    if (this.day >= 3) {
      if (this.total >= this.quota) {
        this.total -= this.quota;
        this.quota = Math.round(this.quota * 1.6 / 10) * 10;
        this.cycle++; this.day = 1;
        this.startDay();
      } else {
        this.phase = 'gameover'; this.phaseT = FIRED_LEN;
        this.msg = `QUOTA MANCATA: ${this.total}/${this.quota}$`;
        this.emit({ e: 'fired' });
      }
    } else { this.day++; this.startDay(); }
  }

  clockStr() {
    const mins = 8 * 60 + Math.floor(Math.min(this.clock, DAY_LEN) / DAY_LEN * 96) * 10;
    return String(Math.floor(mins / 60) % 24).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  }

  // ---------- azioni ----------
  nearestItem(p, range = REACH) {
    let best = null, bd = range;
    for (const it of this.items) {
      if (it.state !== 0) continue;
      const d = Math.hypot(it.x - p.x, it.y - p.y);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  actionFor(p) {
    if (!p || !p.alive || this.phase !== 'play' || p.latched >= 0) return null;
    const best = this.nearestItem(p);
    if (best && !this.twoHanded(p) && this.freeSlot(p) >= 0) return { k: 'pick', id: best.id, label: this.itemName(best) };
    const db = this.nearButton(p);
    if (db) return { k: 'btn', id: db.id, label: db.target ? 'CHIUDI' : 'APRI' };
    if (dist(p, this.map.console) < 18) return { k: 'term', label: 'TERMINALE' };
    return null;
  }

  nearButton(p) {
    let best = null, bd = 18;
    for (const d of this.map.doors) {
      if (!d.btn) continue;
      const dd = Math.hypot(d.btn.x - p.x, d.btn.y - p.y);
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  }

  doorOccupied(d) {
    const inCell = e => d.cells.some(([x, y]) => Math.abs(e.x - (x * T + 4)) < 7 && Math.abs(e.y - (y * T + 4)) < 7);
    for (const p of this.players.values()) if (p.alive && inCell(p)) return true;
    for (const m of this.monsters) if (!m.dead && inCell(m)) return true;
    return false;
  }

  send(a) {
    const p = this.me;
    if (!p) return;
    if (this.isHost) this.handleAction(p.id, a);
    else this.net.send({ t: 'act', ...a, x: r1(p.x), y: r1(p.y), sl: p.slot });
  }

  doAction(p, forced) {
    const a = forced || this.actionFor(p);
    if (!a) return;
    if (a.k === 'term') { this.onTerminal(); return; }
    if (a.k === 'pick') {
      // previsione locale dello slot (l'host fa lo stesso calcolo)
      const s = this.freeSlot(p);
      if (s >= 0) p.slot = s;
    }
    this.send({ k: a.k, id: a.id });
  }

  // tocco/uso dello slot attivo
  useSlot(i) {
    const p = this.me;
    if (!p || !p.alive || this.phase !== 'play') return;
    if (i !== p.slot) {
      if (this.twoHanded(p)) { this.float('MANI OCCUPATE'); return; }
      p.slot = i; audio.ui();
      return;
    }
    const it = this.held(p);
    if (!it) return;
    if (it.kind === 't') {
      if (it.type === 'torch' || it.type === 'pro') this.toggleTorch(p);
      else if (it.type === 'walkie') { p.walkie = !p.walkie; audio.radio(p.walkie); }
      else if (it.type === 'shovel') this.swing(p);
    } else if (p.inShip && it.kind === 's') this.send({ k: 'dep', slot: i });
  }

  dropSlot(i) {
    const p = this.me;
    if (!p || !p.alive || p.inv[i] < 0) return;
    const it = this.items[p.inv[i]];
    this.send({ k: p.inShip && it && it.kind === 's' ? 'dep' : 'drop', slot: i });
  }

  swing(p) {
    if (p.swingCd > 0 || !p.alive) return;
    // mira assistita: si gira verso il bersaglio più vicino davanti a sé
    let best = null, bd = 26;
    for (const t of [...this.monsters.filter(m => !m.dead && !(m.kind === 'flea' && m.mode === 'ceil')), ...[...this.players.values()].filter(q => q !== p && q.alive)]) {
      const d = dist(t, p);
      if (d < bd && Math.abs(angDiff(p.a, Math.atan2(t.y - p.y, t.x - p.x))) < 1.4) { bd = d; best = t; }
    }
    if (best) p.a = Math.atan2(best.y - p.y, best.x - p.x);
    p.swingCd = SWING_CD; p.swingT = 0.25;
    audio.swing();
    this.send({ k: 'swing', a: r2(p.a) });
  }

  buy(type) { this.send({ k: 'buy', tool: type }); }
  launch() { this.send({ k: 'launch' }); }

  handleAction(pid, a) {
    const p = this.players.get(pid);
    if (!p || !p.alive || this.phase !== 'play') return;
    if (a.k === 'mash') { if (p.latched >= 0) p.struggle += this.monsters[p.latched]?.kind === 'flea' ? 0.07 : 0.13; return; }
    if (pid !== this.localId) {
      if (typeof a.x === 'number') { p.x = p.tx = a.x; p.y = p.ty = a.y; }
      if (typeof a.sl === 'number') p.slot = a.sl;
      p.inShip = this.inShip(p);
    }
    if (a.k === 'pick') {
      const it = this.items[a.id];
      const s = this.freeSlot(p);
      if (!it || it.state !== 0 || s < 0 || this.twoHanded(p) || Math.hypot(it.x - p.x, it.y - p.y) > 20) return;
      it.state = 1; it.owner = p.id; p.inv[s] = it.id; p.slot = s;
      if (it.kind === 't' && (it.type === 'torch' || it.type === 'pro') && this.invItems(p).filter(x => x.kind === 't' && (x.type === 'torch' || x.type === 'pro')).length === 1) p.bat = it.bat;
      this.emit({ e: 'pick', x: Math.round(p.x), y: Math.round(p.y), w: this.heavy(it) ? 1 : 0 });
    } else if (a.k === 'drop' || a.k === 'dep') {
      const s = typeof a.slot === 'number' ? a.slot : p.slot, id = p.inv[s], it = this.items[id];
      if (!it) return;
      p.inv[s] = -1;
      if (a.k === 'dep' && it.kind === 's' && this.inShip(p)) {
        it.state = 2; this.gain += it.value; this.credits += it.value;
        this.emit({ e: 'dep', v: it.value, x: Math.round(p.x), y: Math.round(p.y) });
        return;
      }
      if (it.kind === 't' && (it.type === 'torch' || it.type === 'pro')) { it.bat = p.bat; if (!this.torchItem(p)) p.torch = false; }
      if (it.kind === 't' && it.type === 'walkie' && !this.hasTool(p, 'walkie')) p.walkie = false;
      it.state = 0; it.owner = -1; it.x = p.x + Math.cos(p.a) * 5; it.y = p.y + 2;
      if (this.solid(it.x, it.y)) { it.x = p.x; it.y = p.y; }
      if (this.heavy(it)) this.noises.push({ x: p.x, y: p.y, r: 60 });
      this.emit({ e: 'drop', x: Math.round(p.x), y: Math.round(p.y), w: this.heavy(it) ? 1 : 0, b: it.kind === 'b' ? 1 : 0 });
    } else if (a.k === 'swing') {
      const h = this.held(p);
      if (!h || h.kind !== 't' || h.type !== 'shovel') return;
      p.a = a.a ?? p.a;
      const kx = Math.cos(p.a), ky = Math.sin(p.a);
      let hit = false;
      for (const m of this.monsters) {
        if (m.dead || (m.kind === 'flea' && m.mode === 'ceil')) continue;
        const d = dist(m, p), ang = Math.abs(angDiff(p.a, Math.atan2(m.y - p.y, m.x - p.x)));
        if ((d < 18 && ang < 1.0) || (m.latch >= 0 && d < 20 && m.latch !== p.id)) hit = hitMonster(this, m, 1, kx * 10, ky * 10) || hit;
      }
      for (const q of this.players.values()) {
        if (q === p || !q.alive) continue;
        const d = dist(q, p), ang = Math.abs(angDiff(p.a, Math.atan2(q.y - p.y, q.x - p.x)));
        if (d < 16 && ang < 0.9) { this.damage(q, 12, kx * 16, ky * 16); hit = true; }
      }
      this.noises.push({ x: p.x, y: p.y, r: hit ? 50 : 25 });
      this.emit({ e: 'swing', x: Math.round(p.x), y: Math.round(p.y), id: p.id, h: hit ? 1 : 0 });
    } else if (a.k === 'buy') {
      const tl = TOOLS[a.tool];
      if (!tl || !this.inShip(p) || this.credits < tl.price) return;
      this.credits -= tl.price;
      const c = this.map.console, ang = Math.random() * Math.PI;
      this.newItem({ kind: 't', type: a.tool, x: c.x + Math.cos(ang) * 10, y: c.y + 10 + Math.sin(ang) * 6, bat: 100 });
      this.emit({ e: 'buy', n: tl.n });
    } else if (a.k === 'btn') {
      const d = this.map.doors[a.id];
      if (!d || !d.btn || Math.hypot(d.btn.x - p.x, d.btn.y - p.y) > 24) return;
      if (d.target === 1 && this.doorOccupied(d)) return;
      d.target = d.target ? 0 : 1;
      this.emit({ e: 'door', id: d.id, o: d.target, b: 1 });
    } else if (a.k === 'launch') {
      if (!this.inShip(p)) return;
      this.beginLeave('LA NAVE DECOLLA');
    }
  }

  kill(p) {
    if (!p.alive) return;
    p.alive = false; p.hp = 0;
    if (p.latched >= 0) {
      const m = this.monsters[p.latched];
      if (m && m.latch === p.id) { m.latch = -1; m.atk = A_RECOVER; m.atkT = 1.5; if (m.kind === 'flea') { m.mode = 'crawl'; m.atk = A_NONE; } }
      p.latched = -1;
    }
    this.dropAll(p);
    this.newItem({ kind: 'b', type: p.id, x: p.x, y: p.y });
    this.emit({ e: 'death', id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
  }

  latch(m, p) {
    m.atk = A_LATCH; m.latch = p.id; m.biteT = 0.6;
    p.latched = m.id; p.struggle = 0;
    this.emit({ e: 'latch', i: m.id, id: p.id });
  }

  release(m, freed) {
    const p = this.players.get(m.latch);
    if (p) { p.latched = -1; p.struggle = 0; }
    m.latch = -1; m.atk = A_RECOVER; m.atkT = freed ? 2.6 : 1; m.cd = 2.5; m.stunAway = freed;
    m.st = 0; m.path = null;
    if (freed && p) {
      m.fx = p.x; m.fy = p.y;
      this.move(m, Math.cos(p.a) * 14, Math.sin(p.a) * 14, true);
      this.emit({ e: 'free', i: m.id, id: p.id });
    }
  }

  damage(p, dmg, kx, ky) {
    if (!p.alive) return;
    p.hp = Math.max(0, p.hp - dmg);
    this.emit({ e: 'hit', id: p.id, d: dmg, kx: Math.round(kx), ky: Math.round(ky), x: Math.round(p.x), y: Math.round(p.y) });
    if (p.hp <= 0) this.kill(p);
  }

  float(text, col) { const v = this.viewTarget(); this.floats.push({ text, x: v.x, y: v.y - 18, t: 1.4, col }); }

  // ---------- eventi ----------
  emit(e) {
    this.onEvent(e);
    if (this.net) this.outEv.push(e);
  }

  onEvent(e) {
    const L = this.viewTarget();
    const near = (x, y, r) => { const d = Math.hypot(x - L.x, y - L.y); return d < r ? 1 - d / r : 0; };
    const mon = this.monsters[e.i];
    switch (e.e) {
      case 'death': {
        const p = this.players.get(e.id);
        if (p) { p.alive = false; p.x = p.tx = e.x; p.y = p.ty = e.y; p.latched = -1; }
        this.bleed(e.x, e.y - 4, 22, 0, 0);
        if (e.id === this.localId) {
          this.scare = SCARE_LEN; this.shake = 1;
          audio.jumpscare();
          try { navigator.vibrate && navigator.vibrate([300, 60, 500]); } catch (_) { }
        } else { const v = near(e.x, e.y, 220); if (v) audio.death(0.15 + v * 0.5); }
        break;
      }
      case 'dep':
        this.floats.push({ text: `+${e.v}$`, x: e.x, y: e.y - 10, t: 1.6 });
        if (near(e.x, e.y, 120)) audio.deposit();
        break;
      case 'pick': { const v = near(e.x, e.y, 100); if (v) audio.pickup(0.05 + v * 0.1, pan(e.x - L.x)); break; }
      case 'drop': { const v = near(e.x, e.y, 160); if (v) e.b ? audio.thud(v * 0.8, pan(e.x - L.x)) : audio.clang(v * (e.w ? 0.8 : 0.4), pan(e.x - L.x)); break; }
      case 'horn': audio.horn(); this.shake = 0.6; break;
      case 'buy': this.float(`ACQUISTATO: ${e.n}`); audio.deposit(); break;
      case 'hit': {
        const v = near(e.x, e.y, 180);
        this.bleed(e.x, e.y - 4, e.d > 10 ? 14 : 6, e.kx, e.ky);
        if (e.id === this.localId) {
          const me = this.me, k = Math.hypot(e.kx, e.ky);
          if (me && me.alive) {
            if (k >= 18) { me.tumble = 0.6; me.kvx = e.kx / 0.35; me.kvy = e.ky / 0.35; }
            else for (let s = 0; s < 6; s++) this.move(me, e.kx / 6, e.ky / 6, false);
          }
          this.hurtT = 0.5; this.shake = Math.max(this.shake, e.d > 10 ? 0.9 : 0.5);
          this.addSplats(e.d);
          audio.hit(e.d > 10 ? 0.9 : 0.6);
          try { navigator.vibrate && navigator.vibrate(e.d > 10 ? 120 : 50); } catch (_) { }
        } else if (v) audio.hit(v * 0.6, pan(e.x - L.x));
        break;
      }
      case 'latch': {
        if (e.id === this.localId) { audio.grab(1); this.shake = 1; try { navigator.vibrate && navigator.vibrate([80, 40, 80, 40, 200]); } catch (_) { } }
        else if (mon) { const v = near(mon.x, mon.y, 180); if (v) audio.grab(v * 0.7, pan(mon.x - L.x)); }
        break;
      }
      case 'flea': {
        if (e.id === this.localId) { audio.grab(1); this.shake = 0.8; try { navigator.vibrate && navigator.vibrate([200, 50, 200]); } catch (_) { } }
        else if (mon) { const v = near(mon.x, mon.y, 150); if (v) audio.grab(v * 0.5, pan(mon.x - L.x)); }
        break;
      }
      case 'free': if (mon) { const v = near(mon.x, mon.y, 150); if (v) audio.screech(v * 0.5, pan(mon.x - L.x)); } break;
      case 'windup': if (mon) { const v = near(mon.x, mon.y, 150); if (v) audio.growl(0.3 + v * 0.5, pan(mon.x - L.x)); } break;
      case 'alert': if (mon) { const v = near(mon.x, mon.y, 160); if (v) audio.screech(0.2 + v * 0.6, pan(mon.x - L.x)); } break;
      case 'creak': if (mon) { const v = near(mon.x, mon.y, 140); if (v) audio.creak(v, pan(mon.x - L.x)); } break;
      case 'mhit': { const v = near(e.x, e.y, 150); this.bleed(e.x, e.y, 6, 0, 0, true); if (v) audio.thud(v, pan(e.x - L.x)); break; }
      case 'mdeath': { const v = near(e.x, e.y, 180); this.bleed(e.x, e.y, 16, 0, 0, true); if (mon) mon.dead = true; if (v) audio.screech(v * 0.7, pan(e.x - L.x)); break; }
      case 'clank': { const v = near(e.x, e.y, 150); if (v) audio.clang(v, pan(e.x - L.x)); break; }
      case 'swing': {
        const v = near(e.x, e.y, 150), sp = this.players.get(e.id);
        if (sp && e.id !== this.localId) sp.swingT = 0.25;
        if (v && e.id !== this.localId) audio.swing(v);
        if (e.h) {
          if (v) audio.thud(v, pan(e.x - L.x));
          const a = sp ? sp.a : 0, hx = e.x + Math.cos(a) * 12, hy = e.y - 3 + Math.sin(a) * 10;
          this.floats.push({ text: 'BONK!', x: hx, y: hy - 8, t: 0.8, col: 0xff3cbeff });
          for (let k = 0; k < 8; k++) { const b = Math.random() * Math.PI * 2; this.parts.push({ x: hx, y: hy, z: 4, vx: Math.cos(b) * 40, vy: Math.sin(b) * 30, vz: 30, t: 0, spark: true }); }
        }
        break;
      }
      case 'mclick': { const mi = this.map.mines[e.i]; if (mi) { mi.st = 1; const v = near(mi.x, mi.y, 120); if (v) audio.mineClick(v); } break; }
      case 'boom': {
        const mi = this.map.mines[e.i]; if (mi) mi.st = 2;
        const v = near(e.x, e.y, 400);
        audio.boom(Math.max(0.15, v));
        this.shake = Math.max(this.shake, 0.4 + v * 1.2);
        this.flash = 0.15 * (0.3 + v);
        this.r.scorch(e.x, e.y);
        this.bleed(e.x, e.y, 0);
        break;
      }
      case 'tbeep': { const v = near(e.x, e.y, 200); if (v) audio.tbeep(v); break; }
      case 'fired': audio.fired(); break;
      case 'snap': { const v = near(e.x, e.y, 200); if (v) audio.snapNeck(Math.max(0.3, v), pan(e.x - L.x)); break; }
      case 'rustle': if (mon) { const v = near(mon.x, mon.y, 140); if (v) audio.rustle(v, pan(mon.x - L.x)); } break;
      case 'hiss': if (mon) { const v = near(mon.x, mon.y, 160); if (v) audio.hiss(0.3 + v * 0.7, pan(mon.x - L.x)); } break;
      case 'chirp': if (mon) { const v = near(mon.x, mon.y, 150); if (v) audio.chirp(v, pan(mon.x - L.x), !!e.a); } break;
      case 'crank': break;
      case 'pop': if (mon) { const v = near(mon.x, mon.y, 300); audio.boing(Math.max(0.2, v), pan(mon.x - L.x)); audio.shriek(0.2 + v * 0.7, pan(mon.x - L.x), 1.25); this.shake = Math.max(this.shake, v); } break;
      case 'shy': if (mon) { const v = near(mon.x, mon.y, 300); audio.shriek(e.id === this.localId ? 1 : 0.15 + v * 0.6, pan(mon.x - L.x), 0.7); if (e.id === this.localId) { this.shake = 1; try { navigator.vibrate && navigator.vibrate([400, 100, 400]); } catch (_) { } } } break;
      case 'mimic': {
        if (!mon) break;
        const arr = this.clips.get(e.pid) || [...this.clips.values()].flat();
        const clip = arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null;
        const me = this.me, d = Math.hypot(mon.x - L.x, mon.y - L.y);
        if (clip && d < 190) {
          const muff = me && me.alive && !los(this.map, L.x, L.y, mon.x, mon.y);
          mon.talkT = audio.playClip(clip, Math.pow(1 - d / 190, 1.3) * (muff ? 0.5 : 1), pan(mon.x - L.x), muff);
        }
        break;
      }
      case 'door': {
        const d = this.map.doors[e.id];
        if (!d) break;
        if (!this.isHost) d.target = e.o;
        const v = near(d.x, d.y, 160);
        if (v) {
          if (d.type === 'button') audio.doorSlide(v, pan(d.x - L.x));
          else if (e.o) audio.doorPush(v, pan(d.x - L.x)); else audio.doorSlam(v * 0.7, pan(d.x - L.x));
        }
        if (e.b && v) audio.button();
        break;
      }
    }
  }

  // ---------- rete ----------
  pflags(p) {
    return (p.torch ? F.torch : 0) | (p.run ? F.run : 0) | (p.moving ? F.moving : 0) | (p.alive ? F.alive : 0) |
      (p.inShip ? F.inShip : 0) | (p.latched >= 0 ? F.latched : 0) | (p.talk ? F.talk : 0) | (p.walkie ? F.walkie : 0) |
      (p.tumble > 0 ? F.tumble : 0) | (p.swingT > 0 ? F.swing : 0) | (p.latched >= 0 && this.monsters[p.latched]?.kind === 'flea' ? F.flea : 0);
  }

  snapshot() {
    const ps = [];
    for (const p of this.players.values())
      ps.push([p.id, r1(p.x), r1(p.y), r2(p.a), this.pflags(p), p.bat | 0, Math.ceil(p.hp), Math.round(p.struggle * 100), ...p.inv, p.slot]);
    const s = {
      t: 's', ph: this.phase, ck: r1(this.clock), pt: r1(this.phaseT), msg: this.msg, g: this.gain, tot: this.total, cr: this.credits,
      ms: this.monsters.map(m => [Math.round(m.x), Math.round(m.y), m.st, r2(m.a), m.atk, KINDS.indexOf(m.kind), m.dead ? 1 : 0,
        Math.max(0, MODES.indexOf(m.mode)), m.stun > 0 ? 1 : 0, m.moving ? 1 : 0, m.skin ?? -1]),
      ds: this.map.doors.map(d => d.target),
      mi: this.map.mines.map(m => m.st),
      tu: this.map.turrets.map(t => [r2(t.a), t.st]),
      dk: this.map.seed, il: this.items.length, ps,
    };
    // oggetti: solo quelli cambiati, e ogni 2 s tutti
    const full = this.snapN++ % 20 === 0, it = [];
    this.items.forEach((i, k) => {
      const row = [k, i.state, Math.round(i.x), Math.round(i.y), i.kind, i.type, i.value, i.bat | 0, i.owner];
      const key = row.join(',');
      if (full || this.itSent[k] !== key) { it.push(row); this.itSent[k] = key; }
    });
    s.it = it;
    return s;
  }

  onClientMsg(pid, m) {
    const p = this.players.get(pid);
    if (!p) return;
    if (m.t === 'st') {
      if (!p.alive || this.phase !== 'play') return;
      p.tx = m.x; p.ty = m.y; p.ta = m.a; p.bat = m.bat;
      p.torch = !!(m.fl & F.torch); p.run = !!(m.fl & F.run); p.moving = !!(m.fl & F.moving);
      p.talk = !!(m.fl & F.talk); p.walkie = !!(m.fl & F.walkie) && this.hasTool(p, 'walkie');
      p.tumble = m.fl & F.tumble ? 0.1 : 0; p.swingT = m.fl & F.swing ? 0.1 : 0;
      if (typeof m.sl === 'number' && !this.twoHanded(p)) p.slot = m.sl;
    } else if (m.t === 'act') this.handleAction(pid, m);
  }

  onHostMsg(m) {
    if (m.t === 'day') this.applyDay(m);
    else if (m.t === 's') this.applySnap(m);
    else if (m.t === 'e') { if (this.map && m.dk === this.map.seed) for (const e of m.ev) this.onEvent(e); }
  }

  applySnap(s) {
    if (!this.map || (s.dk !== undefined && s.dk !== this.map.seed)) return;
    if (s.ph !== this.phase && s.ph === 'leaving') this.shake = 0.6;
    if (this.phase === 'intro' && s.ph === 'play') this.beginPlay();
    if (s.ph === 'gameover' && this.phase !== 'gameover') this.firedT = 0;
    this.phase = s.ph; this.clock = s.ck; this.phaseT = s.pt; this.msg = s.msg; this.gain = s.g; this.total = s.tot; this.credits = s.cr;
    // oggetti (possono comparire nuovi: acquisti, corpi)
    for (const [i, st, x, y, kind, type, value, bat, owner] of s.it) {
      let it = this.items[i];
      if (!it) it = this.items[i] = { id: i, x, y };
      Object.assign(it, { state: st, kind, type, value, bat, owner });
      if (st === 0 || st === 4) { it.x = x; it.y = y; }
    }
    if (s.il !== undefined) { for (let i = 0; i < s.il; i++) if (!this.items[i]) this.items[i] = { id: i, state: 3, kind: 's', type: 0, x: 0, y: 0 }; this.items.length = s.il; }
    const me = this.me;
    for (const row of s.ps) {
      const [id, x, y, a, fl, bat, hp, str] = row, inv = row.slice(8, 12), slot = row[12];
      let p = this.players.get(id);
      if (!p) p = this.addPlayer(id, '?');
      const hadTorch = p === me && !!this.torchItem(p);
      p.alive = !!(fl & F.alive); p.hp = hp; p.struggle = str / 100; p.latched = fl & F.latched ? 1 : -1; p.flea = !!(fl & F.flea);
      p.inv = inv;
      if (id === this.localId) {
        if (!hadTorch && this.torchItem(p)) p.bat = this.torchItem(p).bat || 100;
        if (p.inv[p.slot] < 0 && p.inv.some(v => v >= 0) && this.lastInv && this.lastInv[p.slot] >= 0) { /* l'oggetto è stato depositato/lasciato */ }
        this.lastInv = inv.slice();
        if (!this.hasTool(p, 'walkie')) p.walkie = false;
        if (!this.torchItem(p)) p.torch = false;
        continue;
      }
      p.tx = x; p.ty = y; p.ta = a; p.bat = bat; p.slot = slot;
      p.torch = !!(fl & F.torch); p.run = !!(fl & F.run); p.moving = !!(fl & F.moving); p.inShip = !!(fl & F.inShip);
      p.talk = !!(fl & F.talk); p.walkie = !!(fl & F.walkie); p.tumble = fl & F.tumble ? 0.1 : 0; p.swingT = fl & F.swing ? 0.2 : 0;
    }
    s.ms.forEach(([x, y, st, a, atk, ki, dead, mode, stun, moving, skin], i) => {
      let m = this.monsters[i];
      if (!m) m = this.monsters[i] = { id: i, x, y, a, anim: 0, sndT: 1 + Math.random(), growlT: 0, talkT: 0 };
      Object.assign(m, { tx: x, ty: y, st, ta: a, atk, kind: KINDS[ki], dead: !!dead, stun: stun ? 1 : 0, mode: MODES[mode], moving: !!moving, skin });
    });
    this.monsters.length = s.ms.length;
    if (s.ds) s.ds.forEach((t, i) => { const d = this.map.doors[i]; if (d) d.target = t; });
    if (s.mi) s.mi.forEach((st, i) => { const m = this.map.mines[i]; if (m) m.st = st; });
    if (s.tu) s.tu.forEach(([a, st], i) => { const t = this.map.turrets[i]; if (t) { t.ta = a; t.st = st; } });
  }

  // ---------- movimento ----------
  solid(x, y, mon) {
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    const t = tileAt(this.map, tx, ty);
    if (solidT(t) || (mon && t !== 0)) return true;
    const di = this.map.doorAt[ty * MW + tx];
    return di >= 0 && this.map.doors[di].open < 0.6;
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
    if (me && this.isHost) me.flea = me.latched >= 0 && this.monsters[me.latched]?.kind === 'flea';
    if (me) this.updateLocal(me, dt);

    for (const p of this.players.values()) {
      // scie di sangue: chi è ferito gocciola, più è grave più sanguina
      if (p.alive && p.hp < 75 && this.map && this.phase === 'play') {
        const sev = 1 - p.hp / 75;
        p.drip += dt * (0.6 + sev * 3) * (p.moving ? (p.run ? 2.2 : 1.4) : 0.35);
        if (p.drip >= 1) {
          p.drip = 0;
          this.r.decal(p.x + (Math.random() - 0.5) * 4, p.y + 2 + Math.random() * 2, sev > 0.5 ? 3 : 2);
        }
      }
      if (p === me) continue;
      const k = Math.min(1, dt * 12);
      if (p.alive) {
        const ox = p.x, oy = p.y;
        p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.a = lerpA(p.a, p.ta, k);
        p.anim += Math.hypot(p.x - ox, p.y - oy);
        if (this.isHost && this.map) p.inShip = this.inShip(p);
      }
      if (this.isHost) { p.tumble = Math.max(0, p.tumble - dt); p.swingT = Math.max(0, p.swingT - dt); }
    }
    // i corpi trascinati seguono chi li tiene
    for (const p of this.players.values()) for (const id of p.inv) {
      const it = this.items[id];
      if (it && it.state === 1) { it.x = p.x; it.y = p.y; }
    }
    if (!this.isHost) {
      const k = Math.min(1, dt * 10);
      for (const m of this.monsters) {
        const km = m.atk === A_LUNGE || m.atk === A_LATCH ? 1 : k;
        m.x += (m.tx - m.x) * km; m.y += (m.ty - m.y) * km; m.a = lerpA(m.a, m.ta, k);
        m.anim += dt * (m.st === C_ST ? 2 : 1);
      }
      for (const t of this.map ? this.map.turrets : []) if (t.ta !== undefined) t.a = lerpA(t.a, t.ta, k);
    }

    if (this.map) this.updateDoors(dt);
    if (this.isHost) this.sim(dt);
    this.updateParts(dt);
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.flash = Math.max(0, (this.flash || 0) - dt);
    for (const sp of this.splats) sp.t -= dt * (me && me.hp > 60 ? 0.6 : 0.12);
    this.splats = this.splats.filter(sp => sp.t > 0);

    if (this.net && this.isHost && this.outEv.length && this.map) { this.net.broadcast({ t: 'e', dk: this.map.seed, ev: this.outEv }); this.outEv = []; }
    this.netT += dt;
    if (this.net && this.netT >= this.netDt) {
      this.netT = 0;
      if (this.isHost) this.net.broadcast(this.snapshot());
      else if (me) this.net.send({ t: 'st', x: r1(me.x), y: r1(me.y), a: r2(me.a), fl: this.pflags(me), bat: me.bat | 0, sl: me.slot });
    }

    this.sounds(dt);
    this.time += dt;
    if (this.phase === 'intro') this.introT += dt;
    if (this.phase === 'gameover') this.firedT = (this.firedT || 0) + dt;
    this.scare = Math.max(0, this.scare - dt);
    this.scanCd = Math.max(0, this.scanCd - dt);
    this.updateScan(dt);
    this.bannerT = Math.max(0, this.bannerT - dt);
    this.shake = this.phase === 'leaving' ? 0.5 : Math.max(0, this.shake - dt);
    for (const f of this.floats) { f.t -= dt; f.y -= dt * 8; }
    this.floats = this.floats.filter(f => f.t > 0);

    this.prompt = null;
    if (me && me.alive && this.phase === 'play') {
      const a = this.actionFor(me);
      if (a && a.k === 'pick') { const it = this.items[a.id]; this.prompt = { k: 'pick', x: it.x, y: it.y, label: a.label, heavy: this.heavy(it) }; }
      else if (a && a.k === 'term') this.prompt = { k: 'term', x: this.map.console.x, y: this.map.console.y, label: a.label };
      else if (a && a.k === 'btn') { const d = this.map.doors[a.id]; this.prompt = { k: 'btn', x: d.btn.x, y: d.btn.y, label: a.label }; }
    }

    this.r.draw(this);
  }

  updateLocal(p, dt) {
    const inp = this.input;
    if (inp.consume('torch') && p.alive) {
      const ti = p.inv.findIndex(id => id >= 0 && this.items[id]?.kind === 't' && ['torch', 'pro'].includes(this.items[id].type));
      if (ti >= 0) { if (p.slot !== ti && !this.twoHanded(p)) p.slot = ti; this.toggleTorch(p); }
    }
    if (inp.consume('scan') && p.alive) this.startScan();
    for (let i = 0; i < 4; i++) if (inp.consume('slot' + i)) this.useSlot(i);
    if (inp.consume('use')) this.useSlot(p.slot);
    if (inp.consume('tapR')) { const h = this.held(p); if (h && h.kind === 't' && h.type === 'shovel') this.swing(p); }
    if (inp.consume('hand')) this.dropSlot(p.slot);
    const act = inp.consume('action');
    p.swingCd = Math.max(0, p.swingCd - dt); p.swingT = Math.max(0, p.swingT - dt);
    if (!p.alive) { p.moving = false; if (act) this.cycleSpect(); return; }
    if (p.latched >= 0 && (act || inp.consume('mash'))) this.mash();
    if (this.phase !== 'play') { p.moving = false; p.run = false; return; }

    // capriola: sbalzato via, niente controllo
    if (p.tumble > 0) {
      p.tumble -= dt;
      this.move(p, p.kvx * dt, p.kvy * dt, false);
      p.kvx *= Math.pow(0.02, dt); p.kvy *= Math.pow(0.02, dt);
      p.moving = false; p.run = false;
      p.inShip = this.inShip(p);
      return;
    }

    let mx = inp.mx, my = inp.my;
    const mag = Math.hypot(mx, my);
    p.moving = mag > 0.15;
    if (p.stam <= 0) p.exh = true;
    if (p.exh && p.stam > 1) p.exh = false;
    const hurt = p.hp < 35;
    p.run = inp.running && p.moving && !p.exh && !this.twoHanded(p);
    p.stam = p.run ? Math.max(0, p.stam - dt * (hurt ? 1.6 : 1)) : Math.min(STAM, p.stam + dt * (p.moving ? 0.45 : 0.9));
    if (p.moving) {
      const load = Math.min(0.6, this.loadW(p) * 0.5);
      // zoppia: sotto 35 di salute l'andatura va a strappi
      const limp = hurt ? 0.65 + 0.35 * Math.abs(Math.sin(p.anim * 0.35)) : 1;
      const sp = (p.run ? RUN : WALK) * (1 - load) * Math.min(1, mag) * (p.latched >= 0 ? 0.3 : 1) * limp;
      mx /= mag; my /= mag;
      const ox = p.x, oy = p.y;
      this.move(p, mx * sp * dt, my * sp * dt, false);
      const d = Math.hypot(p.x - ox, p.y - oy);
      p.anim += d; p.stepAcc += d;
      if (p.stepAcc > (p.run ? 11 : 9)) { p.stepAcc = 0; audio.step(p.run ? 0.2 : 0.1, 0); }
    }
    if (inp.aim.active) p.a = lerpA(p.a, Math.atan2(inp.aim.y, inp.aim.x), Math.min(1, dt * 18));
    else if (inp.mouseRecent) {
      const sx = p.x - this.r.cx, sy = p.y - 3 - this.r.cy;
      p.a = lerpA(p.a, Math.atan2(inp.mouse.y - sy, inp.mouse.x - sx), Math.min(1, dt * 18));
    } else if (p.moving) p.a = lerpA(p.a, Math.atan2(my, mx), Math.min(1, dt * 10));
    p.inShip = this.inShip(p);
    const tor = this.torchItem(p);
    if (p.torch && tor) p.bat = Math.max(0, p.bat - dt * (this.torchHeld(p) ? TOOLS[tor.type].drain : 0.3));
    if (p.inShip && tor) p.bat = Math.min(100, p.bat + dt * 12);
    if (act && p.latched < 0) this.doAction(p);
  }

  mash() {
    const me = this.me;
    if (!me || me.latched < 0) return;
    audio.struggle(0.25);
    this.shake = Math.max(this.shake, 0.3);
    if (this.isHost) this.handleAction(this.localId, { k: 'mash' });
    else { me.struggle = Math.min(1, me.struggle + 0.1); this.net.send({ t: 'act', k: 'mash' }); }
  }

  // ---------- porte ----------
  updateDoors(dt) {
    let dirty = false;
    const me = this.me;
    for (const d of this.map.doors) {
      if (d.type === 'push') {
        if (this.isHost) {
          let near = false;
          for (const p of this.players.values()) if (p.alive && Math.abs(p.x - d.x) < 10 && Math.abs(p.y - d.y) < 10) near = true;
          for (const m of this.monsters) if (!m.dead && m.mode !== 'ceil' && Math.abs(m.x - d.x) < 11 && Math.abs(m.y - d.y) < 11) near = true;
          if (near) { if (!d.target) { d.target = 1; this.emit({ e: 'door', id: d.id, o: 1 }); } d.t = 2.2; }
          else if (d.target) { d.t -= dt; if (d.t <= 0) { d.target = 0; this.emit({ e: 'door', id: d.id, o: 0 }); } }
        } else if (me && me.alive && Math.abs(me.x - d.x) < 10 && Math.abs(me.y - d.y) < 10) d.target = 1;
      }
      const sp = d.type === 'push' ? 5 : 2.2, was = d.open < 0.5;
      d.open += Math.sign(d.target - d.open) * Math.min(Math.abs(d.target - d.open), sp * dt);
      if ((d.open < 0.5) !== was) dirty = true;
    }
    if (dirty) { this.r.doorsDirty = true; this.computeLit(); }
  }

  // ---------- sangue ----------
  bleed(x, y, n, kx = 0, ky = 0, mon = false) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 50;
      this.parts.push({ x, y, z: 4 + Math.random() * 4, vx: Math.cos(a) * s + kx * 3, vy: Math.sin(a) * s * 0.6 + ky * 3, vz: 20 + Math.random() * 30, t: 0, mon });
    }
  }

  // schizzi di sangue sullo schermo (salute diegetica)
  addSplats(dmg) {
    const n = Math.min(6, 1 + Math.floor(dmg / 8));
    for (let k = 0; k < n; k++) {
      const edge = Math.floor(Math.random() * 4), u = Math.random();
      this.splats.push({ e: edge, u, r: 6 + Math.random() * 14, t: 1, seed: Math.random() * 1000 });
    }
    if (this.splats.length > 24) this.splats.splice(0, this.splats.length - 24);
  }

  updateParts(dt) {
    for (const p of this.parts) {
      p.t += dt; p.vz -= 140 * dt; p.z += p.vz * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.z <= 0) { p.dead = true; if (!p.spark) this.r.decal(p.x, p.y, 3, p.mon); }
    }
    this.parts = this.parts.filter(p => !p.dead && p.t < 2);
  }

  toggleTorch(p) {
    if (!this.torchItem(p)) return;
    p.torch = !p.torch; audio.torch();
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
    for (const m of this.monsters) if (!m.dead && !m.scanned && Math.hypot(m.x - o.x, m.y - o.y) <= s.r) m.scanned = true;
    if (s.left <= 0) this.scan = null;
  }

  // tocco sullo schermo (coordinate canvas). Ritorna true se consumato, oppure {tap,hold} per gli slot
  tap(x, y) {
    const me = this.me;
    if (!me || this.phase === 'wait') return false;
    if (this.phase === 'intro') { if (this.isHost) { this.introT = this.introLen; this.beginPlay(); } return true; }
    const sl = this.r.slots, inR = r => r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
    if (!me.alive) {
      if (this.scare > 0) return true;
      if (y > 20) { this.cycleSpect(); return true; }
      return false;
    }
    if (me.latched >= 0) { this.mash(); return false; }
    if (inR(sl.scan)) { this.startScan(); return true; }
    for (let i = 0; i < 4; i++) if (inR(sl['inv' + i])) return { tap: () => this.useSlot(i), hold: () => this.dropSlot(i) };
    if (this.phase !== 'play') return false;
    const wx = x + this.r.cx, wy = y + this.r.cy;
    const hh = this.held(me);
    if (hh && hh.kind === 't' && hh.type === 'shovel') {
      for (const m of this.monsters) {
        if (m.dead || (m.kind === 'flea' && m.mode === 'ceil')) continue;
        if (Math.hypot(m.x - wx, m.y - wy) < 16 && dist(m, me) < 40) { me.a = Math.atan2(m.y - me.y, m.x - me.x); this.swing(me); return true; }
      }
    }
    let best = null, bd = 13;
    for (const it of this.items) {
      if (it.state !== 0 || Math.hypot(it.x - me.x, it.y - me.y) > REACH + 4) continue;
      const d = Math.hypot(it.x - wx, it.y - wy);
      if (d < bd) { bd = d; best = it; }
    }
    if (best) {
      if (this.twoHanded(me) || this.freeSlot(me) < 0) { this.float(this.twoHanded(me) ? 'MANI OCCUPATE' : 'INVENTARIO PIENO'); return true; }
      this.doAction(me, { k: 'pick', id: best.id });
      return true;
    }
    for (const d of this.map.doors) {
      if (d.btn && Math.hypot(d.btn.x - wx, d.btn.y - wy) < 12 && Math.hypot(d.btn.x - me.x, d.btn.y - me.y) < 26) {
        this.doAction(me, { k: 'btn', id: d.id }); return true;
      }
    }
    const c = this.map.console;
    if (Math.hypot(c.x - wx, c.y - wy) < 14 && dist(me, c) < 24) { this.onTerminal(); return true; }
    return false;
  }

  sim(dt) {
    if (this.phase === 'intro') {
      if (this.introT >= this.introLen) this.beginPlay();
    } else if (this.phase === 'play') {
      this.clock += dt;
      for (const p of this.players.values()) {
        if (p.alive && p.inShip && p.hp < 100) p.hp = Math.min(100, p.hp + dt * 4);
      }
      updateMonsters(this, dt);
      updateHazards(this, dt);
      if (this.net && !this.mimicSpawned && this.clock > 45 && this.clips.size) this.spawnMimic();
      for (const m of this.monsters) if (m.carry >= 0 && this.items[m.carry]) { this.items[m.carry].x = m.x; this.items[m.carry].y = m.y - 4; }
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
      if (this.phaseT <= 0) {
        this.day = 1; this.cycle = 0; this.quota = START_QUOTA; this.total = 0; this.credits = START_CREDITS;
        for (const p of this.players.values()) { p.alive = false; }
        this.startDay();
      }
    }
  }

  // ---------- percorsi (usati dai mostri) ----------
  pathTo(m, x, y) {
    const sx = Math.floor(m.x / T), sy = Math.floor(m.y / T);
    let tx = Math.floor(x / T), ty = Math.floor(y / T);
    const pass = this.monPass;
    if (!pass(tileAt(this.map, tx, ty), ty * MW + tx)) {
      let found = false;
      for (let r = 1; r <= 2 && !found; r++)
        for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r; dx++)
          if (pass(tileAt(this.map, tx + dx, ty + dy), (ty + dy) * MW + tx + dx)) { tx += dx; ty += dy; found = true; break; }
    }
    m.path = bfs(this.map, sx, sy, tx, ty, pass);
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

  // ---------- audio posizionale e stato fisico ----------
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
      if (m.dead || (m.kind === 'flea' && m.mode === 'ceil')) continue;
      const d = dist(m, L);
      m.sndT -= dt;
      if (m.sndT <= 0) {
        if (m.kind === 'statue') { m.sndT = 0.25; if (m.moving && d < 170) audio.statueStep(Math.pow(1 - d / 170, 1.4) * 0.6, pan(m.x - L.x)); }
        else if (m.kind === 'blind') { m.sndT = m.st === C_ST ? 0.3 : 1.4 + Math.random() * 2; if (d < 170) audio.sniff(Math.pow(1 - d / 170, 1.5) * 0.5, pan(m.x - L.x), m.st === C_ST); }
        else if (m.kind === 'crawler' || m.kind === 'flea') {
          m.sndT = m.st === C_ST ? 0.18 + Math.random() * 0.2 : 0.8 + Math.random() * 1.8;
          if (d < 170) audio.skitter(Math.pow(1 - d / 170, 1.6) * 0.55, pan(m.x - L.x), m.st === C_ST);
        } else if ((m.kind === 'jester' && m.mode === 'pop') || (m.kind === 'shy' && m.mode === 'hunt')) {
          m.sndT = 0.16;
          if (d < 200) audio.statueStep(Math.pow(1 - d / 200, 1.2) * 0.8, pan(m.x - L.x));
        } else m.sndT = 1;
      }
      if (m.st === C_ST && m.kind === 'crawler') {
        m.growlT -= dt;
        if (m.growlT <= 0) { m.growlT = 2 + Math.random() * 2; if (d < 170) audio.growl((1 - d / 170) * 0.5, pan(m.x - L.x)); }
      }
      if (m.st >= I_ST && d < 110) fear = Math.max(fear, 1 - d / 110);
      else if (d < 45) fear = Math.max(fear, (1 - d / 45) * 0.6);
    }
    for (const m of this.monsters) {
      m.talkT = Math.max(0, (m.talkT || 0) - dt);
      const d = dist(m, L);
      if (m.kind === 'jester') {
        const want = !m.dead && m.mode === 'crank' && this.phase === 'play';
        if (want && !m.mb) m.mb = audio.musicBox();
        if (!want && m.mb) { m.mb.stop(); m.mb = null; }
        if (m.mb) m.mb.set(Math.max(0, 1 - d / 260) * 0.5, pan(m.x - L.x));
      }
      if (m.kind === 'shy' && m.mode === 'idle' && this.phase === 'play') {
        m.sobT = (m.sobT || 2) - dt;
        if (m.sobT <= 0) { m.sobT = 2.5 + Math.random() * 3; if (d < 140) audio.sob(Math.pow(1 - d / 140, 1.4), pan(m.x - L.x)); }
      }
      if (m.kind === 'hoarder' && this.phase === 'play' && m.st !== C_ST) {
        m.chT = (m.chT || 3) - dt;
        if (m.chT <= 0) { m.chT = 3 + Math.random() * 5; if (d < 120) audio.chirp(Math.pow(1 - d / 120, 1.4) * 0.6, pan(m.x - L.x)); }
      }
    }
    // torrette: raffiche
    for (const t of this.map.turrets) {
      if (t.st !== 2) continue;
      t.sfx = (t.sfx || 0) - dt;
      if (t.sfx <= 0) { t.sfx = 0.16; const v = Math.max(0, 1 - dist(t, L) / 250); if (v) audio.shot(v, pan(t.x - L.x)); }
    }
    this.fear += (fear - this.fear) * Math.min(1, dt * 3);
    const me = this.me;
    const hurt = me && me.alive ? Math.max(0, 1 - me.hp / 60) : 0;
    const beat = Math.max(this.fear, hurt);
    if (beat > 0.05 && L.alive) {
      this.hbT -= dt;
      if (this.hbT <= 0) { this.hbT = 1.1 - beat * 0.65; audio.heartbeat(0.15 + beat * 0.4); if (hurt > 0.4) this.shake = Math.max(this.shake, hurt * 0.25); }
    }
    if (hurt > 0.3 && me.alive) {
      this.brT -= dt;
      if (this.brT <= 0) { this.brT = 1.6 - hurt * 0.6; audio.breath(0.08 + hurt * 0.12); }
    }
  }

  destroy() {
    audio.ambientStop();
    if (this.introSnd) this.introSnd.stop(0.2);
    for (const m of this.monsters) if (m.mb) { m.mb.stop(); m.mb = null; }
  }
}
