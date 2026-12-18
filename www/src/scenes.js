// Scene disegnate a mano in pixel: sfondo animato del menu e intermezzo di atterraggio.
import { rgb, playerSprites } from './sprites.js';
import { textW } from './font.js';
import { hash2 } from './rng.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const lerp = (a, b, k) => a + (b - a) * k;
const C = (h) => rgb(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16));

export const MOONS = ['41-SCARTO', '7-VOLTA', '85-RIVA', '56-ROVINA', '20-ABISSO', '68-NEBBIA', '12-FERRO', '33-CENERE'];
export const moonName = seed => MOONS[Math.abs(seed) % MOONS.length];

// nave vista di lato
const SHIP = [
  '..........hhhhhhhhhhhhhhhhhhhh..........',
  '.......hhhggggggggggggggggggggh.........',
  '.....hhgggggggggwwggggwwggggggggh.......',
  '....hggggggggggggwwggggwwgggggggggh.....',
  '...hgggggGGGGGGGGGGGGGGGGGGGGgggggggh...',
  '..hggggGGGkkkkkkkkkkkkkkkkkkGGGgggggghh.',
  '.hgggGGGGkykykykykykykykykykkGGGGggggggh',
  'hggGGGGGkkkkkkkkkkkkkkkkkkkkkGGGGGgggggh',
  'hgGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGgggh',
  '.hGGGddddddddddddddddddddddddddddddGGGg.',
  '..GGd..ee.........ee.........ee....dGG..',
  '...d...ee.........ee.........ee.....d...',
];
const SHIP_PAL = { h: C('9aa6b0'), g: C('6c7882'), G: C('4a545c'), d: C('2c3238'), k: C('18191b'), y: C('e6b828'), w: C('ffe9a0'), e: C('3a3a3a') };

function grad(r, y0, y1, c0, c1) {
  const { W, out } = r;
  for (let y = Math.max(0, y0); y < Math.min(r.H, y1); y++) {
    const k = (y - y0) / Math.max(1, y1 - y0);
    for (let x = 0; x < W; x++) {
      const kk = k + (BAYER[((y & 3) << 2) | (x & 3)] - 0.5) * 0.12;
      const q = Math.max(0, Math.min(1, Math.round(kk * 6) / 6));
      out[y * W + x] = rgb(lerp(c0[0], c1[0], q) | 0, lerp(c0[1], c1[1], q) | 0, lerp(c0[2], c1[2], q) | 0);
    }
  }
}

function stars(r, t, n, drift = 0) {
  for (let i = 0; i < n; i++) {
    const x = Math.floor(hash2(i, 1, 7) * r.W + drift * hash2(i, 9, 3)) % r.W;
    const y = Math.floor(hash2(i, 2, 7) * 120);
    const tw = Math.sin(t * (1 + hash2(i, 3, 7) * 3) + i) > 0.3;
    if (tw) r.px(x, y, hash2(i, 4, 7) < 0.15 ? rgb(255, 220, 180) : rgb(200, 205, 220));
  }
}

function drawSprite(r, rows, pal, x0, y0, sc = 1) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]];
      if (!c) continue;
      for (let a = 0; a < sc; a++) for (let b = 0; b < sc; b++) r.px(Math.round(x0 + i * sc + a), Math.round(y0 + j * sc + b), c);
    }
  });
}

function blitScaled(r, sp, x0, y0, sc, flip = false) {
  for (let j = 0; j < sp.h; j++) for (let i = 0; i < sp.w; i++) {
    const k = j * sp.w + (flip ? sp.w - 1 - i : i);
    if (!sp.m[k]) continue;
    for (let a = 0; a < sc; a++) for (let b = 0; b < sc; b++) r.px(Math.round(x0 + i * sc + a), Math.round(y0 + j * sc + b), sp.c[k]);
  }
}

function ridge(r, base, amp, freq, seed, col, off) {
  const { W, H } = r;
  for (let x = 0; x < W; x++) {
    const xx = x + off;
    const h = base - amp * (0.5 * Math.sin(xx * freq + seed) + 0.3 * Math.sin(xx * freq * 2.7 + seed * 2) + 0.2 * Math.sin(xx * freq * 6.1 + seed * 5));
    for (let y = Math.max(0, Math.floor(h)); y < H; y++) r.out[y * W + x] = col;
  }
}

function moon(r, cx, cy, rad) {
  for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) {
    const d = Math.hypot(x, y);
    if (d > rad) continue;
    const lit = (x * -0.6 + y * -0.5) / rad + 0.55;
    const crater = hash2(Math.floor((x + 40) / 4), Math.floor((y + 40) / 4), 11) < 0.18 ? -0.25 : 0;
    const v = lit + crater + (BAYER[(((y + 64) & 3) << 2) | ((x + 64) & 3)] - 0.5) * 0.3;
    const q = v > 0.9 ? [230, 226, 210] : v > 0.55 ? [180, 176, 165] : v > 0.25 ? [120, 116, 112] : [62, 60, 62];
    r.px(cx + x, cy + y, rgb(...q));
  }
}

function cloud(r, cx, cy, w, h, col, dens = 0.75) {
  for (let y = -h; y <= h; y++) for (let x = -w; x <= w; x++) {
    const e = (x / w) ** 2 + (y / h) ** 2;
    if (e > 1) continue;
    const n = hash2(Math.floor((cx + x) / 3), Math.floor((cy + y) / 3), 21) * 0.35;
    const X = Math.round(cx + x), Y = Math.round(cy + y);
    if ((1 - e) * dens + n - 0.2 > BAYER[((Y & 3) << 2) | (X & 3)]) r.px(X, Y, col);
  }
}

// ---------- MENU ----------
export function drawMenu(r, t) {
  const { W, H } = r;
  grad(r, 0, H, [18, 10, 34], [2, 2, 6]);
  stars(r, t, 120);
  moon(r, Math.round(W * 0.78), 38, 22);
  ridge(r, 128, 26, 0.012, 1, rgb(16, 14, 24), t * 2);
  // complesso industriale
  const fx = Math.round(W * 0.6 - ((t * 2) % (W + 200))) + W;
  for (const [ox, w, h] of [[0, 30, 40], [32, 14, 58], [48, 22, 30], [72, 8, 70]]) {
    for (let y = 150 - h; y < 150; y++) for (let x = fx + ox; x < fx + ox + w; x++) r.px(x, y, rgb(10, 10, 16));
  }
  if (Math.floor(t * 1.5) % 2) r.px(fx + 75, 150 - 72, rgb(255, 40, 30));
  ridge(r, 150, 14, 0.02, 4, rgb(8, 8, 12), t * 5);
  // nave che sorvola con faro
  const sx = Math.round(W * 0.62 + Math.sin(t * 0.25) * W * 0.12), sy = Math.round(62 + Math.sin(t * 0.9) * 3);
  const beamA = Math.sin(t * 0.6) * 0.5;
  for (let y = sy + 12; y < H; y++) {
    const spread = (y - sy) * 0.35;
    const cx = sx + 20 + (y - sy) * beamA;
    for (let x = Math.floor(cx - spread); x <= cx + spread; x++) {
      if (x < 0 || x >= W) continue;
      const e = 1 - Math.abs(x - cx) / (spread + 1);
      if (e * 0.6 * (1 - (y - sy) / 160) > BAYER[((y & 3) << 2) | (x & 3)]) r.px(x, y, rgb(255, 236, 160));
    }
  }
  drawSprite(r, SHIP, SHIP_PAL, sx, sy);
  if (Math.floor(t * 3) % 2) { r.px(sx, sy + 7, rgb(255, 40, 30)); r.px(sx + 39, sy + 7, rgb(60, 255, 120)); }
  // nebbia
  for (let y = 150; y < H; y++) for (let x = 0; x < W; x++) {
    const n = hash2(Math.floor((x + t * 12) / 6), Math.floor(y / 3), 5) * 0.5 + 0.3 * Math.sin((x + t * 20) * 0.05 + y * 0.3);
    if (n > 0.45 + (y - 150) * 0.01 && BAYER[((y & 3) << 2) | (x & 3)] < 0.5) r.px(x, y, rgb(40, 44, 56));
  }
  // lampo che rivela qualcosa nella nebbia
  const ph = t % 11;
  if (ph > 9.6 && ph < 9.75 || ph > 9.85 && ph < 9.9) {
    for (let i = 0; i < W * H; i += 2) if (Math.random() < 0.35) r.out[i] = rgb(200, 200, 230);
    const ex = Math.round(W * 0.82);
    for (const [x, y] of [[ex, 158], [ex + 4, 158], [ex - 30, 162], [ex - 26, 162]]) r.rect(x, y, 2, 1, rgb(255, 30, 30));
  }
}

// ---------- INTERMEZZO ----------
export const INTRO_FULL = 7.6, INTRO_SHORT_FROM = 3.4, LAND_T = 6.3;

export function drawIntro(r, g, t) {
  const { W, H } = r;
  const shake = t > LAND_T && t < LAND_T + 0.6 ? 6 * (1 - (t - LAND_T) / 0.6) : t < LAND_T ? Math.min(2.5, t * 0.45) : 0;
  const ox = Math.round((Math.random() - 0.5) * shake), oy = Math.round((Math.random() - 0.5) * shake);
  if (t < 3.4) exterior(r, t, ox, oy);
  else interior(r, g, t, ox, oy);
  // flash dell'impatto
  if (t > LAND_T && t < LAND_T + 0.12) r.out.fill(rgb(255, 255, 255));
  // dissolvenza finale
  if (t > INTRO_FULL - 0.6) {
    const k = (t - (INTRO_FULL - 0.6)) / 0.6;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (k > BAYER[((y & 3) << 2) | (x & 3)]) r.out[y * W + x] = rgb(3, 3, 4);
  }
  // barre cinematografiche
  r.rect(0, 0, W, 14, rgb(0, 0, 0));
  r.rect(0, H - 14, W, 14, rgb(0, 0, 0));
  const skip = g.isHost ? 'TOCCA PER SALTARE' : '';
  if (skip) r.text(skip, W - textW(skip) - 4, H - 10, 1, rgb(90, 90, 90));
}

function exterior(r, t, ox, oy) {
  const { W, H } = r;
  const k = t / 3.4;
  grad(r, 0, H, [lerp(26, 60, k) | 0, lerp(14, 30, k) | 0, lerp(40, 46, k) | 0], [4, 3, 8]);
  stars(r, t, Math.round(80 * (1 - k)));
  // la superficie sale da sotto
  const ground = Math.round(lerp(H + 40, 120, k * k));
  ridge(r, ground + oy, 20, 0.015, 2, rgb(22, 18, 26), 0);
  ridge(r, ground + 20 + oy, 10, 0.03, 6, rgb(12, 10, 16), 0);
  // linee di velocità e nuvole che sfrecciano verso l'alto
  for (let i = 0; i < 40; i++) {
    const x = Math.round(hash2(i, 11, 1) * W), len = 6 + hash2(i, 12, 1) * 14;
    const y = Math.round(H - ((t * 260 + hash2(i, 13, 1) * 500) % (H + 40)));
    for (let j = 0; j < len; j++) if (j % 2 === 0) r.px(x, y + j, rgb(90, 80, 110));
  }
  for (let i = 0; i < 14; i++) {
    const sp = 70 + hash2(i, 5, 1) * 140;
    const y = Math.round(H + 30 - ((t * sp + hash2(i, 6, 1) * 400) % (H + 80)));
    const x = Math.round(hash2(i, 7, 1) * W) + ox;
    cloud(r, x, y, 18 + hash2(i, 8, 1) * 30, 5 + hash2(i, 9, 1) * 6, rgb(118, 104, 128), 0.8);
  }
  // la nave scende al centro
  const sc = 2, sx = Math.round(W / 2 - 20 * sc) + ox, sy = Math.round(lerp(-40, 48, Math.min(1, k * 1.2))) + oy;
  drawSprite(r, SHIP, SHIP_PAL, sx, sy, sc);
  for (const ex of [7.5, 18.5, 29.5]) {
    const fl = (6 + Math.floor(Math.random() * 6)) * sc;
    for (let j = 0; j < fl; j++) {
      const c = j < 3 ? rgb(255, 255, 220) : j < 9 ? rgb(255, 190, 60) : rgb(230, 80, 30);
      const w = Math.max(1, Math.round((1 - j / fl) * 3));
      for (let q = -w; q <= w; q++) if (Math.abs(q) < w || Math.random() < 0.5) r.px(sx + ex * sc + 1 + q, sy + 12 * sc + j, c);
    }
  }
}

function interior(r, g, t, ox, oy) {
  const { W, H } = r;
  const landed = t > LAND_T;
  // parete della cabina
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = (x - ox) % 32, py = (y - oy) % 24;
    let c = 44;
    if (px === 0 || py === 0) c = 30;
    if ((px === 3 || px === 28) && (py === 3 || py === 20)) c = 80;
    r.out[y * W + x] = rgb(c, c + 4, c + 10);
  }
  // oblò con nuvole che salgono
  const wx = Math.round(W * 0.78) + ox, wy = 84 + oy, wr = 22;
  for (let y = -wr; y <= wr; y++) for (let x = -wr; x <= wr; x++) {
    const d = Math.hypot(x, y);
    if (d > wr + 2) continue;
    if (d > wr) { r.px(wx + x, wy + y, rgb(120, 126, 134)); continue; }
    r.px(wx + x, wy + y, landed ? rgb(16, 14, 22) : rgb(46, 30, 58));
  }
  if (!landed) for (let i = 0; i < 6; i++) {
    const cy = wy + wr - ((t * 150 + i * 23) % (wr * 2 + 20)) + 10, cx = wx - wr + hash2(i, 31, 2) * wr * 2;
    for (let y = -4; y <= 4; y++) for (let x = -12; x <= 12; x++) {
      const X = Math.round(cx + x), Y = Math.round(cy + y);
      if (Math.hypot(X - wx, Y - wy) > wr - 1) continue;
      if ((1 - (x / 12) ** 2 - (y / 4) ** 2) * 0.9 > BAYER[((Y & 3) << 2) | (X & 3)]) r.px(X, Y, rgb(128, 112, 140));
    }
  }
  // corrimano sul soffitto
  r.rect(0, 46 + oy, W, 3, rgb(120, 124, 130));
  r.rect(0, 49 + oy, W, 1, rgb(40, 42, 46));
  // pavimento a grata
  for (let y = 132; y < H; y++) for (let x = 0; x < W; x++) {
    const c = (x + y) % 4 === 0 || y === 132 ? 24 : 52;
    r.px(x, y + oy, rgb(c, c + 3, c + 8));
  }
  // equipaggio: tute dei giocatori, in fila, che barcollano
  const crew = [...g.players.values()];
  const n = crew.length, gap = Math.min(46, (W * 0.6) / Math.max(1, n));
  crew.forEach((p, i) => {
    const sp = playerSprites(p.id).side[0];
    const sway = landed ? 0 : Math.sin(t * 7 + i * 1.7) * 2;
    const x = Math.round(30 + i * gap + sway) + ox, y = 132 - sp.h * 3 + oy + (landed ? 0 : Math.round(Math.abs(Math.sin(t * 9 + i)) * 1.5));
    blitScaled(r, sp, x, y, 3);
    // cinghia a cui si reggono
    const hx = x + 22 + Math.round(sway);
    r.rect(hx, 50 + oy, 2, y - 50 - oy + 8, rgb(70, 60, 50));
    r.rect(hx - 2, y + 6, 6, 3, rgb(150, 150, 150));
    r.text(p.name, x + (sp.w * 3 - textW(p.name)) / 2, y - 8, 1, rgb(200, 200, 200));
  });
  // luce d'allarme rotante, poi verde
  const on = landed ? 1 : (Math.sin(t * 9) > 0 ? 1 : 0.25);
  const lc = landed ? [60, 255, 120] : [255, 40, 30];
  r.rect(W / 2 - 4 + ox, 16 + oy, 8, 4, rgb(lc[0] * on | 0, lc[1] * on | 0, lc[2] * on | 0));
  const tint = on * 0.35;
  for (let i = 0; i < W * H; i++) {
    const c = r.out[i];
    const R = Math.min(255, (c & 255) * (1 - tint * 0.4) + lc[0] * tint * 0.45) | 0;
    const G = Math.min(255, ((c >>> 8) & 255) * (1 - tint * 0.6) + lc[1] * tint * 0.45) | 0;
    const B = Math.min(255, ((c >>> 16) & 255) * (1 - tint * 0.6) + lc[2] * tint * 0.45) | 0;
    r.out[i] = rgb(R, G, B);
  }
  // terminale con la destinazione
  const lines = [`DESTINAZIONE: ${moonName(g.map ? g.map.seed : 0)}`, `GIORNO ${g.day}/3 - QUOTA ${g.total}/${g.quota}$`, landed ? 'ATTERRATI. BUON LAVORO.' : 'DISCESA IN CORSO...'];
  const chars = Math.floor((t - 3.4) * 30);
  let used = 0;
  lines.forEach((l, i) => {
    const s = l.slice(0, Math.max(0, chars - used));
    used += l.length;
    r.text(s, 10 + ox, 22 + i * 8 + oy, 1, i === 2 && landed ? rgb(80, 240, 130) : rgb(255, 190, 60));
  });
}

// ---------- LICENZIAMENTO ----------
export const FIRED_LEN = 8.5;
export function drawFired(r, g, t) {
  const { W, H } = r;
  const open = Math.max(0, Math.min(1, (t - 3) / 0.35));
  const suck = Math.max(0, t - 3.2);
  const shake = t > 3 && t < 6.5 ? 3 : 0;
  const ox = Math.round((Math.random() - 0.5) * shake), oy = Math.round((Math.random() - 0.5) * shake);
  // parete
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = (x - ox) % 32, py = (y - oy) % 24;
    let c = 44;
    if (px === 0 || py === 0) c = 30;
    if ((px === 3 || px === 28) && (py === 3 || py === 20)) c = 80;
    r.out[y * W + x] = rgb(c, c + 4, c + 10);
  }
  for (let y = 132; y < H; y++) for (let x = 0; x < W; x++) {
    const c = (x + y) % 4 === 0 || y === 132 ? 24 : 52;
    r.px(x, y + oy, rgb(c, c + 3, c + 8));
  }
  // portellone a destra che si apre sullo spazio
  const hx = W - 70, hw = 56, hy = 40, hh = 92;
  for (let y = hy; y < hy + hh; y++) for (let x = hx; x < hx + hw; x++) {
    const sx = x - hx, sy = y - hy;
    const star = hash2(x, y, 77) < 0.03;
    r.px(x + ox, y + oy, star ? rgb(220, 220, 240) : rgb(2, 2, 6));
    // ante
    const half = hw / 2 * (1 - open);
    if (sx < half || sx >= hw - half) r.px(x + ox, y + oy, ((sx + sy) >> 2) & 1 ? rgb(230, 185, 40) : rgb(40, 38, 34));
  }
  r.rect(hx - 3 + ox, hy - 3 + oy, hw + 6, 3, rgb(110, 114, 120));
  r.rect(hx - 3 + ox, hy + hh + oy, hw + 6, 3, rgb(110, 114, 120));
  // linee di vento verso il portellone
  if (suck > 0 && t < 6.8) for (let i = 0; i < 30; i++) {
    const y = 40 + hash2(i, 1, 9) * 92, x = ((t * 400 + hash2(i, 2, 9) * W) % (hx - 10));
    for (let k = 0; k < 10; k++) r.px(Math.round(x + k), Math.round(y), rgb(140, 140, 160));
  }
  // l'equipaggio viene risucchiato
  const crew = [...g.players.values()];
  crew.forEach((p, i) => {
    const set = playerSprites(p.id);
    const bx = 30 + i * 40;
    const delay = i * 0.15;
    const st = Math.max(0, suck - delay);
    const x = bx + st * st * 260, y = 132 - 39 - (st > 0 ? Math.sin(st * 6 + i) * 10 + st * 6 : 0);
    if (x > W + 40) return;
    const spin = st > 0 ? Math.floor(t * 12 + i) & 3 : 0;
    const sp = spin === 1 || spin === 3 ? set.corpse : set.side[0];
    const sc = x > hx ? Math.max(1, Math.round(3 - (x - hx) / 25)) : 3;
    blitScaled(r, sp, Math.round(x) + ox, Math.round(y + (3 - sc) * 10) + oy, sc, spin === 2 || spin === 3);
    if (st === 0) r.text(p.name, bx + 6, y - 8, 1, rgb(200, 200, 200));
  });
  // allarme rosso
  const on = t < 6.5 && Math.sin(t * 9) > 0;
  if (on) for (let i = 0; i < W * H; i++) {
    const c = r.out[i];
    r.out[i] = rgb(Math.min(255, (c & 255) + 70), ((c >>> 8) & 255) * 0.6 | 0, ((c >>> 16) & 255) * 0.6 | 0);
  }
  // testo della Company
  const lines = ['AVVISO DELLA COMPANY:', `QUOTA NON RAGGIUNTA (${g.total}/${g.quota}$).`, 'PROCEDURA DI LICENZIAMENTO AVVIATA.'];
  const chars = Math.floor(t * 28);
  let used = 0;
  lines.forEach((l, i) => {
    const s = l.slice(0, Math.max(0, chars - used));
    used += l.length;
    r.text(s, 10 + ox, 18 + i * 8 + oy, 1, i === 0 ? rgb(255, 60, 40) : rgb(255, 190, 60));
  });
  if (t > 6.6) {
    const k = Math.min(1, (t - 6.6) / 0.5);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (k > BAYER[((y & 3) << 2) | (x & 3)]) r.out[y * W + x] = rgb(3, 3, 4);
    const a = 'LA COMPANY VI RINGRAZIA', b = 'PER IL VOSTRO SACRIFICIO.', c2 = 'NUOVO EQUIPAGGIO IN ARRIVO...';
    r.text(a, (W - textW(a, 2)) / 2, H / 2 - 22, 2, rgb(255, 190, 60));
    r.text(b, (W - textW(b, 2)) / 2, H / 2 - 6, 2, rgb(255, 190, 60));
    if (t > 7.4) r.text(c2, (W - textW(c2)) / 2, H / 2 + 18, 1, rgb(150, 150, 150));
  }
  r.rect(0, 0, W, 12, rgb(0, 0, 0));
  r.rect(0, H - 12, W, 12, rgb(0, 0, 0));
}
