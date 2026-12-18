import { mulberry32 } from './rng.js';
import { SCRAP } from './data.js';

export const T = 8, MW = 188, MH = 128;
export const FLOOR = 0, WALL = 1, SHIP = 2, CONSOLE = 3, OUT = 4, ROCK = 5;
export const EXT = 46; // colonne dell'esterno (superficie della luna) prima della struttura
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const solidT = t => t === WALL || t === ROCK;

export function tileAt(m, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return WALL;
  return m.g[ty * MW + tx];
}

export const monsterPass = (t) => t === FLOOR;

// muro, roccia o porta chiusa (blocca vista e luce)
export function opaque(m, tx, ty) {
  if (solidT(tileAt(m, tx, ty))) return true;
  const d = m.doorAt[ty * MW + tx];
  return d >= 0 && m.doors[d].open < 0.5;
}

// sblocco dei mostri per livello
const UNLOCK = { crawler: 1, flea: 1, hoarder: 1, blind: 2, shadow: 2, statue: 3, jester: 3, shy: 4 };
const CAP = { jester: 1, shy: 1, statue: 2, hoarder: 2 };

export function generate(seed, level) {
  const r = mulberry32(seed);
  const ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  const g = new Uint8Array(MW * MH).fill(WALL);
  const zone = new Uint8Array(MW * MH).fill(255); // indice stanza, 255 = corridoio, 254 = esterno
  const rooms = [];

  // ---- esterno: superficie della luna con rocce, la nave atterra qui ----
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < EXT; x++) { g[y * MW + x] = OUT; zone[y * MW + x] = 254; }
  const ship = { x: 6, y: ri(18, MH - 26), w: 10, h: 7, ship: true };
  rooms.push(ship);
  const scy = ship.y + ship.h / 2;

  // ---- struttura: stanze a destra dell'esterno ----
  let tries = 0;
  while (rooms.length < 62 && tries < 5000) {
    tries++;
    const hall = rooms.length < 8;
    const w = hall ? ri(12, 17) : ri(4, 11), h = hall ? ri(9, 13) : ri(4, 9);
    const x = ri(EXT + 4, MW - w - 3), y = ri(2, MH - h - 3);
    if (rooms.some((o, i) => i > 0 && x < o.x + o.w + 2 && x + w + 2 > o.x && y < o.y + o.h + 2 && y + h + 2 > o.y)) continue;
    rooms.push({ x, y, w, h });
  }
  rooms.forEach((rm, i) => {
    for (let yy = rm.y; yy < rm.y + rm.h; yy++)
      for (let xx = rm.x; xx < rm.x + rm.w; xx++) { g[yy * MW + xx] = rm.ship ? SHIP : FLOOR; zone[yy * MW + xx] = i; }
  });
  // scafo della nave con il portellone verso la struttura
  for (let y = ship.y - 1; y <= ship.y + ship.h; y++) for (let x = ship.x - 1; x <= ship.x + ship.w; x++) {
    if (x >= ship.x && x < ship.x + ship.w && y >= ship.y && y < ship.y + ship.h) continue;
    g[y * MW + x] = WALL; zone[y * MW + x] = 255;
  }
  for (let y = ship.y + 2; y <= ship.y + 4; y++) g[y * MW + ship.x + ship.w] = SHIP;

  const cx = rm => Math.floor(rm.x + rm.w / 2), cy = rm => Math.floor(rm.y + rm.h / 2);
  const carve = (x, y) => {
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const X = x + dx, Y = y + dy;
      if (X > 0 && Y > 0 && X < MW - 1 && Y < MH - 1 && g[Y * MW + X] === WALL && X >= EXT) g[Y * MW + X] = FLOOR;
    }
  };
  const corridor = (a, b, hFirst) => {
    let x = cx(a), y = cy(a);
    const tx = cx(b), ty = cy(b);
    const sx = () => { while (x !== tx) { carve(x, y); x += Math.sign(tx - x); } };
    const sy = () => { while (y !== ty) { carve(x, y); y += Math.sign(ty - y); } };
    if (hFirst ?? r() < 0.5) { sx(); sy(); } else { sy(); sx(); }
    carve(x, y);
  };
  const fac = rooms.map((_, i) => i).slice(1);
  const conn = [fac[0]], rest = fac.slice(1);
  while (rest.length) {
    let best = null;
    for (const i of rest) for (const j of conn) {
      const d = Math.abs(cx(rooms[i]) - cx(rooms[j])) + Math.abs(cy(rooms[i]) - cy(rooms[j]));
      if (!best || d < best.d) best = { i, j, d };
    }
    corridor(rooms[best.j], rooms[best.i]);
    conn.push(best.i);
    rest.splice(rest.indexOf(best.i), 1);
  }
  for (let k = 0; k < 16; k++) {
    const a = rooms[ri(1, rooms.length - 1)], b = rooms[ri(1, rooms.length - 1)];
    if (a !== b && Math.abs(cx(a) - cx(b)) + Math.abs(cy(a) - cy(b)) < 60) corridor(a, b);
  }

  // ---- ingresso principale (vicino alla nave) e uscita di emergenza ----
  const byEntry = rooms.slice(1).sort((a, b) => (a.x + Math.abs(cy(a) - scy) * 0.7) - (b.x + Math.abs(cy(b) - scy) * 0.7));
  const E = byEntry[0];
  const ey = Math.max(3, Math.min(MH - 5, cy(E)));
  corridor({ x: EXT - 2, y: ey, w: 1, h: 1 }, E, true);
  const entrance = { x: EXT * T, y: ey * T + 8 };
  const fx = rooms.slice(1).filter(rm => rm.x < EXT + 50 && Math.abs(cy(rm) - ey) > 30).sort((a, b) => Math.abs(cy(b) - ey) - Math.abs(cy(a) - ey))[0];
  let fireExit = null;
  if (fx) { const fy = cy(fx); corridor({ x: EXT - 2, y: fy, w: 1, h: 1 }, fx, true); fireExit = { x: EXT * T, y: fy * T + 8 }; }

  // rocce sparse sulla superficie (lontane dalla nave e dai percorsi)
  for (let k = 0; k < 34; k++) {
    const rx = ri(3, EXT - 4), ry = ri(3, MH - 4), rr = 1 + r() * 2;
    if (rx > ship.x - 4 && rx < ship.x + ship.w + 8 && ry > ship.y - 4 && ry < ship.y + ship.h + 4) continue;
    if (Math.abs(ry - ey) < 4 || (fireExit && Math.abs(ry - fireExit.y / T) < 4)) continue;
    for (let y = Math.floor(ry - rr); y <= ry + rr; y++) for (let x = Math.floor(rx - rr); x <= rx + rr; x++)
      if (Math.hypot(x - rx, y - ry) <= rr && g[y * MW + x] === OUT) g[y * MW + x] = ROCK;
  }

  const consoleT = { x: cx(ship), y: ship.y };
  g[consoleT.y * MW + consoleT.x] = CONSOLE;
  const spawns = [];
  for (let i = 0; i < 8; i++)
    spawns.push({ x: (ship.x + 2 + (i % 4) * 2) * T + 4, y: (ship.y + 3 + Math.floor(i / 4) * 2) * T + 4 });

  const others = rooms.slice(1);
  const rd = rm => Math.hypot(rm.x + rm.w / 2 - EXT, rm.y + rm.h / 2 - ey);
  const totalF = SCRAP.reduce((s, d) => s + d.f, 0);
  const pickType = () => { let v = r() * totalF; for (let i = 0; i < SCRAP.length; i++) { v -= SCRAP[i].f; if (v <= 0) return i; } return 0; };

  const nItems = Math.min(56, 30 + level * 4);
  const items = [];
  for (let i = 0; i < nItems; i++) {
    const rm = others[Math.floor(r() * others.length)];
    const x = (rm.x + 0.6 + r() * (rm.w - 1.2)) * T, y = (rm.y + 0.6 + r() * (rm.h - 1.2)) * T;
    const type = pickType(), d = SCRAP[type];
    const bonus = 1 + 0.5 * Math.min(1, rd(rm) / 110);
    items.push({ id: i, type, x, y, value: Math.round((d.min + r() * (d.max - d.min)) * bonus), state: 0 });
  }

  // ---- mostri: i tipi cambiano ogni giorno ----
  const far = others.filter(rm => rd(rm) > 25).sort(() => r() - 0.5);
  const corr = [];
  for (let y = 2; y < MH - 2; y++) for (let x = EXT + 2; x < MW - 2; x++)
    if (g[y * MW + x] === FLOOR && zone[y * MW + x] === 255 && Math.hypot(x - EXT, y - ey) > 20) corr.push([x, y]);
  const avail = Object.keys(UNLOCK).filter(k => UNLOCK[k] <= level).sort(() => r() - 0.5);
  const kinds = avail.slice(0, Math.min(avail.length, 3 + Math.floor(level / 2)));
  const nMon = Math.min(12, 3 + Math.ceil(level * 0.8));
  const used = {};
  const monsters = [];
  for (let i = 0; i < nMon; i++) {
    let kind = kinds[i % kinds.length];
    if ((used[kind] || 0) >= (CAP[kind] || 99)) kind = 'crawler';
    used[kind] = (used[kind] || 0) + 1;
    if (kind === 'flea' && corr.length) {
      const [x, y] = corr[Math.floor(r() * corr.length)];
      monsters.push({ kind, x: x * T + 4, y: y * T + 4 });
    } else {
      const rm = far[i % far.length];
      monsters.push({ kind, x: (rm.x + Math.floor(rm.w / 2)) * T + 4, y: (rm.y + Math.floor(rm.h / 2)) * T + 4 });
    }
  }
  const mines = [];
  for (let k = 0, tries2 = 0; k < Math.min(14, level + 4) && tries2 < 400 && corr.length; tries2++) {
    const [x, y] = corr[Math.floor(r() * corr.length)];
    const mx = x * T + 4, my = y * T + 4;
    if (mines.some(m => Math.hypot(m.x - mx, m.y - my) < 70)) continue;
    mines.push({ x: mx, y: my, st: 0, t: 0 });
    k++;
  }
  const turrets = [];
  if (level >= 2) {
    const big = others.filter(rm => rm.w * rm.h >= 30 && rd(rm) > 20).sort(() => r() - 0.5);
    for (const rm of big.slice(0, Math.min(6, level))) {
      const side = Math.floor(r() * 4);
      const tx = side === 0 ? rm.x : side === 1 ? rm.x + rm.w - 1 : rm.x + Math.floor(rm.w / 2);
      const ty = side === 2 ? rm.y : side === 3 ? rm.y + rm.h - 1 : rm.y + Math.floor(rm.h / 2);
      const x = tx * T + 4, y = ty * T + 4;
      const base = Math.atan2((rm.y + rm.h / 2) * T - y, (rm.x + rm.w / 2) * T - x);
      turrets.push({ x, y, base, a: base, st: 0, t: 0, ph: r() * 6 });
    }
  }

  // ---- luci ----
  const lamps = [];
  for (let i = 1; i < rooms.length; i++) {
    const rm = rooms[i];
    if (r() > 0.4) continue;
    const t = r(), type = t < 0.5 ? 'fluo' : t < 0.8 ? 'sodium' : 'emerg';
    const n = rm.w * rm.h > 45 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const lx = n === 1 ? rm.x + rm.w / 2 : rm.x + rm.w * (k + 1) / (n + 1);
      lamps.push({ x: Math.floor(lx) * T + 4, y: Math.floor(rm.y + rm.h / 2) * T + 4, type, ph: r() * 10, broken: r() < 0.3 });
    }
  }
  const hazard = new Uint8Array(MW * MH);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    if (g[y * MW + x] !== SHIP) continue;
    for (const [dx, dy] of DIRS) { const t = g[(y + dy) * MW + x + dx]; if (t === OUT || t === FLOOR) hazard[y * MW + x] = 1; }
  }
  const doorX = (ship.x + ship.w) * T + 4, doorY = (ship.y + 3) * T + 4;
  lamps.push({ x: doorX + 12, y: doorY - 14, type: 'exit', label: 'NAVE', ph: 0, broken: false });
  lamps.push({ x: doorX + 14, y: doorY, type: 'flood', ph: 0, broken: false });
  lamps.push({ x: entrance.x - 14, y: entrance.y - 12, type: 'exit', label: 'INGRESSO', ph: 0, broken: false });
  lamps.push({ x: entrance.x - 16, y: entrance.y + 4, type: 'sodium', ph: 0, broken: false });
  if (fireExit) lamps.push({ x: fireExit.x - 14, y: fireExit.y - 12, type: 'exit', label: 'USCITA', ph: 0, broken: false });

  // ---- porte agli ingressi delle stanze ----
  const doors = [], doorAt = new Int16Array(MW * MH).fill(-1);
  const isF = (x, y) => x > 0 && y > 0 && x < MW - 1 && y < MH - 1 && g[y * MW + x] === FLOOR && zone[y * MW + x] === 255;
  for (let i = 1; i < rooms.length; i++) {
    const rm = rooms[i];
    const sides = [
      { o: 'v', out: -1, cells: Array.from({ length: rm.h }, (_, k) => [rm.x - 1, rm.y + k]) },
      { o: 'v', out: 1, cells: Array.from({ length: rm.h }, (_, k) => [rm.x + rm.w, rm.y + k]) },
      { o: 'h', out: -1, cells: Array.from({ length: rm.w }, (_, k) => [rm.x + k, rm.y - 1]) },
      { o: 'h', out: 1, cells: Array.from({ length: rm.w }, (_, k) => [rm.x + k, rm.y + rm.h]) },
    ];
    for (const sd of sides) {
      let run = [];
      const flush = () => {
        if (run.length === 2 && r() < 0.45) {
          const ok = run.every(([x, y]) => sd.o === 'v' ? isF(x + sd.out, y) : isF(x, y + sd.out));
          if (ok && run.every(([x, y]) => doorAt[y * MW + x] < 0)) {
            const id = doors.length, type = r() < 0.35 ? 'button' : 'push';
            const [a, b] = run;
            const bx = sd.o === 'v' ? a[0] : b[0] + 1, by = sd.o === 'v' ? b[1] + 1 : a[1];
            doors.push({
              id, type, o: sd.o, cells: run.slice(),
              x: sd.o === 'v' ? a[0] * T + 4 : (a[0] + 1) * T, y: sd.o === 'v' ? (a[1] + 1) * T : a[1] * T + 4,
              btn: type === 'button' && g[by * MW + bx] === WALL ? { x: bx * T + 4, y: by * T + 4 } : null,
              open: 0, target: 0, t: 0,
            });
            for (const [x, y] of run) doorAt[y * MW + x] = id;
          }
        }
        run = [];
      };
      for (const [x, y] of sd.cells) { if (isF(x, y)) run.push([x, y]); else flush(); }
      flush();
    }
  }
  for (const d of doors) if (d.type === 'button' && !d.btn) d.type = 'push';

  const edge = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (g[y * MW + x] !== WALL) continue;
    let e = 0;
    for (let dy = -1; dy <= 1 && !e; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < MW && Y < MH && !solidT(g[Y * MW + X])) { e = 1; break; }
    }
    edge[y * MW + x] = e;
  }

  return {
    seed, level, g, edge, zone, hazard, lamps, rooms, ship, doors, doorAt, entrance, fireExit,
    shipCenter: { x: (ship.x + ship.w / 2) * T, y: (ship.y + ship.h / 2) * T },
    console: { x: consoleT.x * T + 4, y: consoleT.y * T + 4 },
    spawns, items, monsters, mines, turrets,
  };
}

export function bfs(m, sx, sy, tx, ty, pass) {
  const N = MW * MH;
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return null;
  const s = sy * MW + sx, t = ty * MW + tx;
  if (s === t) return [];
  if (!pass(m.g[t], t)) return null;
  const prev = new Int32Array(N).fill(-1), q = new Int32Array(N);
  let h = 0, tl = 0;
  prev[s] = s; q[tl++] = s;
  while (h < tl) {
    const c = q[h++];
    if (c === t) break;
    const cx = c % MW, cy = (c / MW) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
      const n = ny * MW + nx;
      if (prev[n] !== -1 || !pass(m.g[n], n)) continue;
      prev[n] = c; q[tl++] = n;
    }
  }
  if (prev[t] === -1) return null;
  const path = [];
  for (let c = t; c !== s; c = prev[c]) path.push([c % MW, (c / MW) | 0]);
  return path.reverse();
}

export function los(m, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 3);
  for (let i = 1; i < n; i++) {
    const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
    if (opaque(m, Math.floor(x / T), Math.floor(y / T))) return false;
  }
  return true;
}
