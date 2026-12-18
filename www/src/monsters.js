// IA dei mostri (solo host) e pericoli ambientali (mine, torrette).
// Ogni creatura ha una regola leggibile:
//  crawler: vede e sente, carica e si aggrappa
//  statue:  si muove solo se nessuno la guarda
//  blind:   cieco, reagisce solo ai rumori (anche la voce!)
//  flea:    sta sul soffitto e ti cade in testa
//  shadow:  ti segue alle spalle; se lo guardi scappa, ma se lo fissi troppo si arrabbia
//  hoarder: colleziona rottami nel suo nido; non toccare il suo tesoro
//  jester:  innocuo finché non finisce di girare la manovella... poi scappate
//  shy:     non guardarlo in faccia: se lo illumini ti caccia ovunque
//  mimic:   ha la tuta e la voce di un compagno
import { T, MW, tileAt, los } from './map.js';
import { castRay } from './light.js';
import { SCRAP } from './data.js';

export const KINDS = ['crawler', 'statue', 'blind', 'flea', 'shadow', 'hoarder', 'jester', 'shy', 'mimic'];
export const W_ST = 0, I_ST = 1, C_ST = 2;
export const A_NONE = 0, A_WIND = 1, A_LUNGE = 2, A_LATCH = 3, A_RECOVER = 4;
const HP = { crawler: 3, statue: 99, blind: 4, flea: 1, shadow: 4, hoarder: 2, jester: 99, shy: 99, mimic: 3 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export function makeMonster(s, i) {
  return {
    id: i, kind: s.kind || 'crawler', x: s.x, y: s.y, a: 0, st: W_ST, path: null, pi: 0, repath: 0, wait: 1 + Math.random() * 3,
    tgt: null, lost: 0, lx: 0, ly: 0, gx: 0, gy: 0, anim: 0, sndT: 1 + Math.random() * 2, growlT: 0,
    atk: A_NONE, atkT: 0, cd: 0, latch: -1, biteT: 0, ldx: 0, ldy: 0, tx2: 0, ty2: 0, stunAway: false, fx: 0, fy: 0,
    hp: HP[s.kind || 'crawler'], dead: false, stun: 0, mode: s.kind === 'flea' ? 'ceil' : s.kind === 'jester' ? 'roam' : s.kind === 'shy' ? 'idle' : '',
    moving: false, alertT: 0, anger: 0, nx: s.x, ny: s.y, crank: 0, carry: -1, skin: s.skin ?? -1, talkT: 0, clipT: 4 + Math.random() * 6, reveal: 0,
  };
}

function noiseList(G) {
  const heard = [];
  for (const p of G.players.values()) {
    if (!p.alive || p.inShip) continue;
    let r = 0;
    if (p.moving) r = p.run ? 80 : 22;
    if (p.moving) for (const id of p.inv) if (id >= 0 && G.items[id]) r += G.itemW(G.items[id]) * 40;
    if (p.talk) r = Math.max(r, 70);
    if (r > 0) heard.push({ x: p.x, y: p.y, r, p });
  }
  for (const n of G.noises) heard.push(n);
  G.noises = [];
  return heard;
}

export function updateMonsters(G, dt) {
  const prey = [...G.players.values()].filter(p => p.alive && !p.inShip);
  const heard = noiseList(G);
  for (const m of G.monsters) {
    if (m.dead) continue;
    m.cd = Math.max(0, m.cd - dt);
    if (m.stun > 0) { m.stun -= dt; m.anim += dt * 4; continue; }
    if (m.kind === 'statue') statue(G, m, dt, prey);
    else if (m.kind === 'blind') blind(G, m, dt, prey, heard);
    else if (m.kind === 'flea') flea(G, m, dt, prey);
    else if (m.kind === 'shadow') shadow(G, m, dt, prey);
    else if (m.kind === 'hoarder') hoarder(G, m, dt, prey);
    else if (m.kind === 'jester') jester(G, m, dt, prey);
    else if (m.kind === 'shy') shy(G, m, dt, prey);
    else if (m.kind === 'mimic') mimic(G, m, dt, prey);
    else crawler(G, m, dt, prey, heard);
  }
}

// ---------------- crawler ----------------
function crawler(G, m, dt, prey, heard) {
  const map = G.map;
  m.anim += dt * (m.st === C_ST ? 2 : 1);
  if (m.atk === A_LATCH) {
    const p = G.players.get(m.latch);
    if (!p || !p.alive || p.inShip) { G.release(m, false); return; }
    m.x = p.x; m.y = p.y - 3; m.a = p.a + Math.PI;
    m.biteT -= dt;
    if (m.biteT <= 0) { m.biteT = 0.75; G.damage(p, 8, 0, 0); if (!p.alive) return; }
    helpByTorch(G, m, p, dt);
    p.struggle = Math.max(0, p.struggle - dt * 0.22);
    if (p.struggle >= 1) G.release(m, true);
    return;
  }
  if (m.atk === A_RECOVER) {
    m.atkT -= dt;
    if (m.stunAway) {
      const dx = m.x - m.fx, dy = m.y - m.fy, d = Math.hypot(dx, dy) || 1;
      G.move(m, dx / d * 30 * dt, dy / d * 30 * dt, true);
    }
    if (m.atkT <= 0) { m.atk = A_NONE; m.stunAway = false; }
    return;
  }
  if (m.atk === A_WIND) {
    m.atkT -= dt;
    m.a = Math.atan2(m.ty2 - m.y, m.tx2 - m.x);
    if (m.atkT <= 0) {
      const t = G.players.get(m.tgt);
      if (t && t.alive) { m.tx2 = t.x; m.ty2 = t.y; }
      const d = Math.hypot(m.tx2 - m.x, m.ty2 - m.y) || 1;
      m.ldx = (m.tx2 - m.x) / d; m.ldy = (m.ty2 - m.y) / d;
      m.atk = A_LUNGE; m.atkT = 0.3;
    }
    return;
  }
  if (m.atk === A_LUNGE) {
    m.atkT -= dt;
    G.move(m, m.ldx * 135 * dt, m.ldy * 135 * dt, true);
    for (const p of prey) {
      if (!p.alive || dist(m, p) > 8) continue;
      G.damage(p, 18, m.ldx * 22, m.ldy * 22);
      if (p.alive && p.latched < 0 && Math.random() < 0.55) G.latch(m, p);
      else { m.atk = A_RECOVER; m.atkT = 0.9; m.cd = 1.4; }
      break;
    }
    if (m.atk === A_LUNGE && m.atkT <= 0) { m.atk = A_RECOVER; m.atkT = 0.6; m.cd = 1; }
    return;
  }
  let seen = null, sd = 1e9;
  for (const p of prey) {
    const d = dist(m, p);
    if (d > 110) continue;
    const ang = Math.abs(angDiff(p.a, Math.atan2(m.y - p.y, m.x - p.x)));
    const lit = G.torchOn(p) && d < 105 && ang < 0.5;
    const chasing = m.st === C_ST && m.tgt === p.id && d < 75;
    const inLight = d < 95 && G.isLit(p);
    if ((d < 50 || lit || chasing || inLight) && los(map, m.x, m.y, p.x, p.y) && d < sd) { sd = d; seen = p; }
  }
  if (seen) {
    if (m.st !== C_ST) G.emit({ e: 'alert', i: m.id });
    m.st = C_ST; m.tgt = seen.id; m.lx = seen.x; m.ly = seen.y; m.lost = 0;
    if (sd < 26 && m.cd <= 0 && seen.latched < 0) {
      m.atk = A_WIND; m.atkT = 0.42; m.tx2 = seen.x; m.ty2 = seen.y;
      G.emit({ e: 'windup', i: m.id });
      return;
    }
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
  roam(G, m, dt, seen, sd, 46, 30, 18);
}

function helpByTorch(G, m, p, dt) {
  for (const q of G.players.values()) {
    if (q === p || !q.alive || !G.torchOn(q)) continue;
    const d = dist(q, m);
    if (d < 75 && Math.abs(angDiff(q.a, Math.atan2(m.y - q.y, m.x - q.x))) < 0.5 && los(G.map, q.x, q.y, m.x, m.y)) p.struggle += dt * 0.5;
  }
}

// movimento generico: inseguimento / indagine / vagabondaggio
function roam(G, m, dt, seen, sd, chaseSp, invSp, wanderSp) {
  m.repath -= dt;
  if (m.st === C_ST) {
    const tx = seen ? seen.x : m.lx, ty = seen ? seen.y : m.ly;
    if (seen && sd < 30) G.moveToward(m, tx, ty, chaseSp, dt);
    else {
      if (m.repath <= 0 || !m.path) { G.pathTo(m, tx, ty); m.repath = 0.4; }
      if (G.follow(m, chaseSp, dt) && !seen) m.lost = 99;
    }
  } else if (m.st === I_ST) {
    if (m.repath <= 0 || !m.path) {
      G.pathTo(m, m.gx, m.gy); m.repath = 1;
      if (!m.path) m.st = W_ST;
    }
    if (m.path && G.follow(m, invSp, dt)) {
      m.wait += dt;
      if (m.wait > 2.5) { m.st = W_ST; m.path = null; m.wait = 1; }
    }
  } else {
    if (m.wait > 0) m.wait -= dt;
    else if (!m.path) {
      const rooms = G.map.rooms, rm = rooms[1 + Math.floor(Math.random() * (rooms.length - 1))];
      G.pathTo(m, (rm.x + rm.w / 2) * T, (rm.y + rm.h / 2) * T);
      if (!m.path) m.wait = 1;
    } else if (G.follow(m, wanderSp, dt)) { m.path = null; m.wait = 1 + Math.random() * 4; }
  }
}

// ---------------- statua ----------------
function statue(G, m, dt, prey) {
  const watched = [...G.players.values()].some(p => p.alive && dist(p, m) < 170 &&
    Math.abs(angDiff(p.a, Math.atan2(m.y - p.y, m.x - p.x))) < 0.75 && los(G.map, p.x, p.y, m.x, m.y));
  if (watched) {
    if (m.moving) { m.moving = false; m.st = W_ST; G.emit({ e: 'creak', i: m.id }); }
    return;
  }
  let t = null, td = 1e9;
  for (const p of prey) { const d = dist(m, p); if (d < 260 && d < td) { td = d; t = p; } }
  if (!t) { m.moving = false; return; }
  if (!m.moving) { m.moving = true; m.st = C_ST; }
  m.anim += dt * 3;
  m.repath -= dt;
  if (td < 30 && los(G.map, m.x, m.y, t.x, t.y)) G.moveToward(m, t.x, t.y, 82, dt);
  else {
    if (m.repath <= 0 || !m.path) { G.pathTo(m, t.x, t.y); m.repath = 0.3; }
    G.follow(m, 82, dt);
  }
  if (td < 8 && m.cd <= 0) {
    const d = td || 1;
    G.damage(t, 40, (t.x - m.x) / d * 26, (t.y - m.y) / d * 26);
    m.cd = 1.2;
  }
}

// ---------------- cieco ----------------
function blind(G, m, dt, prey, heard) {
  m.anim += dt * (m.st === C_ST ? 2.5 : 0.8);
  m.alertT = Math.max(0, m.alertT - dt);
  let best = null, bd = 1e9;
  for (const n of heard) {
    const d = Math.hypot(n.x - m.x, n.y - m.y);
    if (d < n.r * 1.25 && d < bd) { bd = d; best = n; }
  }
  if (best) {
    if (m.st !== C_ST) G.emit({ e: 'alert', i: m.id });
    m.st = C_ST; m.gx = best.x; m.gy = best.y; m.alertT = 4; m.path = null; m.repath = 0;
  } else if (m.st === C_ST && m.alertT <= 0) { m.st = W_ST; m.path = null; m.wait = 1; }
  for (const p of prey) {
    if (dist(m, p) < 9 && m.cd <= 0) {
      const d = dist(m, p) || 1;
      G.damage(p, 28, (p.x - m.x) / d * 20, (p.y - m.y) / d * 20);
      m.cd = 1.5;
    }
  }
  m.repath -= dt;
  if (m.st === C_ST) {
    if (m.repath <= 0 || !m.path) { G.pathTo(m, m.gx, m.gy); m.repath = 0.5; }
    G.follow(m, 60, dt);
  } else {
    if (m.wait > 0) { m.wait -= dt; return; }
    if (!m.path) {
      const rooms = G.map.rooms, rm = rooms[1 + Math.floor(Math.random() * (rooms.length - 1))];
      G.pathTo(m, (rm.x + rm.w / 2) * T, (rm.y + rm.h / 2) * T);
      if (!m.path) m.wait = 1;
    } else if (G.follow(m, 14, dt)) { m.path = null; m.wait = 2 + Math.random() * 4; }
  }
}

// ---------------- pulce ----------------
function flea(G, m, dt, prey) {
  m.anim += dt * 2;
  if (m.mode === 'ceil') {
    for (const p of prey) {
      if (p.latched >= 0 || dist(m, p) > 8) continue;
      m.mode = 'head'; m.latch = p.id; m.biteT = 0.8; m.atk = A_LATCH;
      p.latched = m.id; p.struggle = 0;
      G.emit({ e: 'flea', i: m.id, id: p.id });
      return;
    }
    return;
  }
  if (m.mode === 'head') {
    const p = G.players.get(m.latch);
    if (!p || !p.alive || p.inShip) { fleaOff(G, m, p); return; }
    m.x = p.x; m.y = p.y - 8;
    m.biteT -= dt;
    if (m.biteT <= 0) { m.biteT = 0.8; G.damage(p, 5, 0, 0); if (!p.alive) { fleaOff(G, m, null); return; } }
    p.struggle = Math.max(0, p.struggle - dt * 0.15);
    if (p.struggle >= 1) fleaOff(G, m, p);
    return;
  }
  // crawl: scappa verso un altro soffitto
  m.repath -= dt;
  if (!m.path || m.repath <= 0) {
    const map = G.map;
    for (let k = 0; k < 30; k++) {
      const tx = 2 + Math.floor(Math.random() * (MW - 4)), ty = 2 + Math.floor(Math.random() * (MW - 4));
      if (tileAt(map, tx, ty) === 0 && map.zone[ty * MW + tx] === 255 && Math.hypot(tx * T - m.x, ty * T - m.y) > 80) { G.pathTo(m, tx * T + 4, ty * T + 4); break; }
    }
    m.repath = 5;
  }
  if (G.follow(m, 42, dt) && m.path) { m.mode = 'ceil'; m.atk = A_NONE; m.path = null; }
}

function fleaOff(G, m, p) {
  if (p) { p.latched = -1; p.struggle = 0; }
  m.latch = -1; m.atk = A_NONE; m.mode = 'crawl'; m.path = null; m.repath = 0;
  if (p) { m.x = p.x + 6; m.y = p.y + 2; }
  G.emit({ e: 'free', i: m.id });
}

// ---------------- utilità ----------------
const looking = (G, p, m, cone = 0.6, range = 100) => p.alive && dist(p, m) < range &&
  Math.abs(angDiff(p.a, Math.atan2(m.y - p.y, m.x - p.x))) < cone && los(G.map, p.x, p.y, m.x, m.y);
function nearestPrey(m, prey, max = 1e9) { let t = null, td = max; for (const p of prey) { const d = dist(m, p); if (d < td) { td = d; t = p; } } return [t, td]; }
function wander(G, m, dt, sp) {
  if (m.wait > 0) { m.wait -= dt; return; }
  if (!m.path) {
    const rooms = G.map.rooms, rm = rooms[1 + Math.floor(Math.random() * (rooms.length - 1))];
    G.pathTo(m, (rm.x + rm.w / 2) * T, (rm.y + rm.h / 2) * T);
    if (!m.path) m.wait = 1;
  } else if (G.follow(m, sp, dt)) { m.path = null; m.wait = 1 + Math.random() * 4; }
}
function chase(G, m, t, sp, dt, every = 0.35) {
  m.repath -= dt;
  if (dist(m, t) < 24 && los(G.map, m.x, m.y, t.x, t.y)) G.moveToward(m, t.x, t.y, sp, dt);
  else { if (m.repath <= 0 || !m.path) { G.pathTo(m, t.x, t.y); m.repath = every; } G.follow(m, sp, dt); }
}

// ---------------- ombra (bracken) ----------------
function shadow(G, m, dt, prey) {
  m.anim += dt;
  const [t] = nearestPrey(m, prey.filter(p => G.inFacility(p)), 220);
  if (!t) { m.anger = Math.max(0, m.anger - dt * 0.2); wander(G, m, dt, 16); return; }
  const seen = [...G.players.values()].some(p => looking(G, p, m, 0.55, 95));
  if (m.mode === 'rage') {
    m.atkT -= dt;
    chase(G, m, t, 84, dt, 0.25);
    if (dist(m, t) < 8 && m.cd <= 0) { snap(G, m, t); }
    if (m.atkT <= 0) { m.mode = ''; m.anger = 0; }
    return;
  }
  if (seen) {
    m.anger += dt;
    if (m.anger > 3.2) { m.mode = 'rage'; m.atkT = 4; G.emit({ e: 'hiss', i: m.id }); return; }
    // scappa nella direzione opposta
    if (!m.flee || m.repath <= 0) {
      const a = Math.atan2(m.y - t.y, m.x - t.x);
      G.pathTo(m, m.x + Math.cos(a) * 110, m.y + Math.sin(a) * 110); m.repath = 0.8; m.flee = true;
      if (!m.rustled) { G.emit({ e: 'rustle', i: m.id }); m.rustled = true; }
    }
    m.repath -= dt;
    G.follow(m, 72, dt);
    return;
  }
  m.flee = false; m.rustled = false;
  m.anger = Math.max(0, m.anger - dt * 0.15);
  // si piazza alle spalle del bersaglio
  const bx = t.x - Math.cos(t.a) * 30, by = t.y - Math.sin(t.a) * 30;
  m.repath -= dt;
  if (dist(m, t) < 34 && !seen) {
    G.moveToward(m, t.x, t.y, 30, dt);
    if (dist(m, t) < 7 && m.cd <= 0) snap(G, m, t);
  } else {
    if (m.repath <= 0 || !m.path) { G.pathTo(m, bx, by); m.repath = 0.5; }
    G.follow(m, 34, dt);
  }
}
function snap(G, m, t) {
  G.emit({ e: 'snap', i: m.id, x: Math.round(t.x), y: Math.round(t.y) });
  G.damage(t, 70, 0, 0);
  m.cd = 3; m.mode = ''; m.anger = 0;
  const a = Math.random() * Math.PI * 2;
  G.pathTo(m, m.x + Math.cos(a) * 120, m.y + Math.sin(a) * 120);
}

// ---------------- raccattatore (hoarding bug) ----------------
function hoarder(G, m, dt, prey) {
  m.anim += dt * (m.st === C_ST ? 2 : 1);
  const nest = { x: m.nx, y: m.ny };
  // si arrabbia con chi tocca il suo tesoro o sta nel nido
  for (const p of prey) {
    const holdsLoot = p.inv.some(id => id >= 0 && G.items[id] && G.items[id].hoard === m.id);
    const inNest = Math.hypot(p.x - nest.x, p.y - nest.y) < 26;
    if ((holdsLoot && dist(m, p) < 110 && los(G.map, m.x, m.y, p.x, p.y)) || (inNest && dist(m, p) < 60)) {
      if (m.st !== C_ST) G.emit({ e: 'chirp', i: m.id, a: 1 });
      m.st = C_ST; m.tgt = p.id; m.alertT = 6;
    }
  }
  if (m.st === C_ST) {
    const t = G.players.get(m.tgt);
    m.alertT -= dt;
    if (!t || !t.alive || t.inShip || m.alertT <= 0) { m.st = W_ST; m.path = null; return; }
    chase(G, m, t, 50, dt);
    if (dist(m, t) < 8 && m.cd <= 0) { G.damage(t, 12, (t.x - m.x) / 8 * 10, (t.y - m.y) / 8 * 10); m.cd = 0.9; }
    return;
  }
  // trasporta un oggetto al nido
  if (m.carry >= 0) {
    const it = G.items[m.carry];
    if (!it || it.state !== 4) { m.carry = -1; return; }
    if (!m.path || m.repath <= 0) { G.pathTo(m, nest.x, nest.y); m.repath = 2; }
    m.repath -= dt;
    if (G.follow(m, 30, dt) || Math.hypot(m.x - nest.x, m.y - nest.y) < 10) {
      const a = Math.random() * Math.PI * 2;
      it.state = 0; it.owner = -1; it.hoard = m.id; it.x = nest.x + Math.cos(a) * 7; it.y = nest.y + Math.sin(a) * 5;
      m.carry = -1; m.path = null; m.wait = 2;
      G.emit({ e: 'chirp', i: m.id });
    }
    return;
  }
  if (m.wait > 0) { m.wait -= dt; return; }
  // cerca rottami lontani dal nido
  if (!m.goalIt || G.items[m.goalIt.id]?.state !== 0) {
    let best = null, bd = 220;
    for (const it of G.items) {
      if (it.state !== 0 || it.kind !== 's' || it.hoard === m.id) continue;
      const d = Math.hypot(it.x - m.x, it.y - m.y);
      if (d < bd) { bd = d; best = it; }
    }
    m.goalIt = best; m.path = null;
    if (!best) { wander(G, m, dt, 18); return; }
  }
  const it = m.goalIt;
  m.repath -= dt;
  if (!m.path || m.repath <= 0) { G.pathTo(m, it.x, it.y); m.repath = 1.5; }
  G.follow(m, 30, dt);
  if (Math.hypot(it.x - m.x, it.y - m.y) < 8 && it.state === 0) {
    it.state = 4; it.owner = m.id; m.carry = it.id; m.goalIt = null; m.path = null;
    G.emit({ e: 'chirp', i: m.id });
  }
}

// ---------------- giullare (jester) ----------------
function jester(G, m, dt, prey) {
  const inside = prey.filter(p => G.inFacility(p));
  if (m.mode === 'roam') {
    m.anim += dt * 0.6;
    const [t, td] = nearestPrey(m, inside, 120);
    if (t) m.crank += dt * (td < 60 ? 1.5 : 1);
    if (m.crank > 6) { m.mode = 'crank'; m.atkT = 10 + Math.random() * 8; m.path = null; G.emit({ e: 'crank', i: m.id, d: Math.round(m.atkT) }); return; }
    wander(G, m, dt, 14);
    return;
  }
  if (m.mode === 'crank') {
    m.anim += dt * 3;
    m.atkT -= dt;
    if (m.atkT <= 0) { m.mode = 'pop'; G.emit({ e: 'pop', i: m.id }); m.lost = 0; }
    return;
  }
  // pop: insegue chiunque sia dentro la struttura
  m.anim += dt * 4;
  const [t] = nearestPrey(m, inside);
  if (!t) { m.lost += dt; if (m.lost > 8) { m.mode = 'roam'; m.crank = 0; } return; }
  m.lost = 0;
  chase(G, m, t, 90, dt, 0.25);
  if (dist(m, t) < 9 && m.cd <= 0) { G.damage(t, 90, (t.x - m.x) / 9 * 20, (t.y - m.y) / 9 * 20); m.cd = 1; }
}

// ---------------- timido (shy guy) ----------------
function shy(G, m, dt, prey) {
  if (m.mode === 'idle') {
    m.anim += dt * 0.5;
    for (const p of G.players.values()) {
      if (!p.alive || p.inShip) continue;
      const litUp = G.torchOn(p) || G.isLit(m);
      if (litUp && looking(G, p, m, 0.45, 120)) {
        m.mode = 'rage'; m.tgt = p.id; m.atkT = 3.5; m.path = null;
        G.emit({ e: 'shy', i: m.id, id: p.id });
        return;
      }
    }
    wander(G, m, dt, 12);
    return;
  }
  const t = G.players.get(m.tgt);
  if (!t || !t.alive || !G.inFacility(t)) { m.mode = 'idle'; m.path = null; m.wait = 6; return; }
  if (m.mode === 'rage') { m.anim += dt * 6; m.atkT -= dt; if (m.atkT <= 0) m.mode = 'hunt'; return; }
  m.anim += dt * 3;
  // niente lo ferma: apre anche le porte blindate
  for (const d of G.map.doors) if (d.type === 'button' && !d.target && Math.hypot(d.x - m.x, d.y - m.y) < 14) { d.target = 1; G.emit({ e: 'door', id: d.id, o: 1 }); }
  chase(G, m, t, 100, dt, 0.25);
  if (dist(m, t) < 9 && m.cd <= 0) { G.damage(t, 100, 0, 0); m.cd = 1; }
}

// ---------------- mimo (skinwalker) ----------------
function mimic(G, m, dt, prey) {
  m.anim += m.moving ? dt * 2 : 0;
  const [t, td] = nearestPrey(m, prey, 170);
  m.talkT = Math.max(0, m.talkT - dt);
  if (t) {
    // parla con la voce registrata di un compagno, a intervalli casuali
    m.clipT -= dt;
    if (m.clipT <= 0) { m.clipT = 6 + Math.random() * 10; G.emit({ e: 'mimic', i: m.id, pid: m.skin }); m.talkT = 2; }
    // se lo illumini da vicino a lungo si rivela
    if (looking(G, t, m, 0.5, 45) && G.torchOn(t)) m.reveal += dt; else m.reveal = Math.max(0, m.reveal - dt * 0.5);
    if (m.reveal > 1.6 && m.st !== C_ST) { m.st = C_ST; G.emit({ e: 'alert', i: m.id }); }
    if (m.st === C_ST) { m.moving = true; chase(G, m, t, 62, dt); }
    else if (td > 50) { m.moving = true; chase(G, m, t, 24, dt, 0.8); }
    else { m.moving = false; m.a = Math.atan2(t.y - m.y, t.x - m.x); }
    if (td < 12 && m.cd <= 0) { G.damage(t, 35, (t.x - m.x) / 12 * 18, (t.y - m.y) / 12 * 18); m.cd = 1.5; m.st = C_ST; }
  } else { m.moving = !!m.path; m.st = W_ST; wander(G, m, dt, 20); }
}

// colpo di pala: ritorna true se ha colpito qualcosa
export function hitMonster(G, m, dmg, kx, ky) {
  if (m.dead) return false;
  if (m.kind === 'statue' || m.kind === 'jester' || m.kind === 'shy') { G.emit({ e: 'clank', x: Math.round(m.x), y: Math.round(m.y) }); return true; }
  if (m.kind === 'hoarder' || m.kind === 'mimic') { m.st = C_ST; m.alertT = 6; const near = [...G.players.values()].filter(p => p.alive).sort((a, b) => dist(a, m) - dist(b, m))[0]; if (near) m.tgt = near.id; }
  if (m.kind === 'shadow') { m.mode = 'rage'; m.atkT = 3; }
  m.hp -= dmg;
  if (m.atk === A_LATCH && m.kind === 'crawler') G.release(m, true);
  if (m.kind === 'flea' && m.mode === 'head') fleaOff(G, m, G.players.get(m.latch));
  if (m.hp <= 0) {
    m.dead = true; m.atk = A_NONE;
    if (m.carry >= 0 && G.items[m.carry]) { const it = G.items[m.carry]; it.state = 0; it.owner = -1; it.x = m.x; it.y = m.y; m.carry = -1; }
    G.emit({ e: 'mdeath', i: m.id, x: Math.round(m.x), y: Math.round(m.y) });
  } else {
    m.stun = 1.2; G.move(m, kx, ky, true);
    G.emit({ e: 'mhit', i: m.id, x: Math.round(m.x), y: Math.round(m.y) });
  }
  return true;
}

// ---------------- mine e torrette ----------------
export function updateHazards(G, dt) {
  const map = G.map, alive = [...G.players.values()].filter(p => p.alive);
  map.mines.forEach((mi, i) => {
    if (mi.st === 2) return;
    const onP = alive.some(p => Math.hypot(p.x - mi.x, p.y - mi.y) < 5);
    const onM = G.monsters.some(m => !m.dead && m.kind !== 'flea' && Math.hypot(m.x - mi.x, m.y - mi.y) < 5);
    if (mi.st === 0 && onP) { mi.st = 1; mi.t = 0; G.emit({ e: 'mclick', i }); }
    else if (onM || (mi.st === 1 && !onP && (mi.t += dt) > 0.12)) explode(G, mi, i);
  });
  for (const tu of map.turrets) {
    tu.t -= dt;
    const target = G.players.get(tu.tgt);
    if (tu.st === 0) {
      tu.a = tu.base + Math.sin(G.time * 0.7 + tu.ph) * 1.0;
      const len = castRay(map, tu.x, tu.y, Math.cos(tu.a), Math.sin(tu.a), 200);
      for (const p of alive) {
        if (p.inShip) continue;
        const dx = p.x - tu.x, dy = p.y - tu.y;
        const fwd = dx * Math.cos(tu.a) + dy * Math.sin(tu.a), side = Math.abs(-dx * Math.sin(tu.a) + dy * Math.cos(tu.a));
        if (fwd > 0 && fwd < len && side < 4) { tu.st = 1; tu.t = 0.7; tu.tgt = p.id; G.emit({ e: 'tbeep', x: tu.x, y: tu.y }); break; }
      }
    } else if (tu.st === 1 || tu.st === 2) {
      if (target && target.alive && los(map, tu.x, tu.y, target.x, target.y)) {
        const want = Math.atan2(target.y - tu.y, target.x - tu.x);
        tu.a += Math.max(-dt * 2.2, Math.min(dt * 2.2, angDiff(tu.a, want)));
      }
      if (tu.st === 1 && tu.t <= 0) { tu.st = 2; tu.t = 2.2; tu.shotT = 0; }
      if (tu.st === 2) {
        tu.shotT -= dt;
        if (tu.shotT <= 0) {
          tu.shotT = 0.16;
          for (const p of alive) {
            if (p.inShip) continue;
            const ang = Math.atan2(p.y - tu.y, p.x - tu.x), d = Math.hypot(p.x - tu.x, p.y - tu.y);
            const wall = castRay(map, tu.x, tu.y, Math.cos(tu.a), Math.sin(tu.a), 220);
            if (Math.abs(angDiff(tu.a, ang)) < 0.12 && d < wall) { G.damage(p, 5, Math.cos(tu.a) * 5, Math.sin(tu.a) * 5); break; }
          }
        }
        if (tu.t <= 0) { tu.st = 3; tu.t = 2.5; }
      }
    } else if (tu.st === 3 && tu.t <= 0) tu.st = 0;
  }
}

function explode(G, mi, i) {
  mi.st = 2;
  G.emit({ e: 'boom', i, x: mi.x, y: mi.y });
  for (const p of G.players.values()) {
    if (!p.alive) continue;
    const d = Math.hypot(p.x - mi.x, p.y - mi.y);
    if (d > 46) continue;
    const k = 1 - d / 46, dd = d || 1;
    G.damage(p, Math.round(75 * k), (p.x - mi.x) / dd * 48 * k, (p.y - mi.y) / dd * 48 * k);
  }
  for (const m of G.monsters) {
    if (m.dead || Math.hypot(m.x - mi.x, m.y - mi.y) > 32) continue;
    hitMonster(G, m, 3, 0, 0);
  }
  for (const it of G.items) {
    if (it.state !== 0) continue;
    const d = Math.hypot(it.x - mi.x, it.y - mi.y);
    if (d < 36) { const dd = d || 1, k = (1 - d / 36) * 26; G.slide(it, (it.x - mi.x) / dd * k, (it.y - mi.y) / dd * k); }
  }
  G.noises.push({ x: mi.x, y: mi.y, r: 200 });
}

export { SCRAP };
