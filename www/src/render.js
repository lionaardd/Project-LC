import { T, MW, MH, WALL, FLOOR, SHIP, CONSOLE, OUT, ROCK, EXT, tileAt, solidT } from './map.js';
import { visPoly } from './light.js';
import { hash2 } from './rng.js';
import { rgb, playerSprites, MONSTER, ITEM_SPR, FLASH_ON, FLASH_OFF, SCANNER, SCANNER_SCREEN, HAND, TOOL_SPR, STATUE, BLIND, FLEA, MINE, TURRET, SHADOW, HOARDER, JESTER_BOX, JESTER_OPEN, SHY } from './sprites.js';
import { castRay } from './light.js';
import { TOOLS } from './data.js';
import { drawText, textW } from './font.js';
import { SCRAP } from './data.js';
import { drawMenu, drawIntro, drawFired } from './scenes.js';

const BLACK = rgb(3, 3, 4);
export const COL = {
  text: rgb(225, 228, 220), dim: rgb(110, 114, 110), cyan: rgb(90, 240, 220), red: rgb(255, 50, 40),
  amber: rgb(255, 190, 60), green: rgb(80, 240, 130), slot: rgb(14, 15, 18), frame: rgb(80, 85, 92),
};
// soglie di dithering ordinato in [0,1)
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16);
const TAU = Math.PI * 2;
const GAIN = 1.25;
export const LAMP = {
  fluo: { c: [215, 230, 255], r: 66, a: 0.95 },
  sodium: { c: [255, 165, 70], r: 60, a: 0.95 },
  emerg: { c: [255, 45, 35], r: 56, a: 0.85 },
  exit: { c: [60, 255, 130], r: 30, a: 0.9 },
  ship: { c: [190, 215, 255], r: 84, a: 0.9 },
  flood: { c: [235, 240, 255], r: 95, a: 0.85 },
};
export const VIEW_H = 180;

export class Renderer {
  constructor(cv) {
    this.cv = cv;
    this.ctx = cv.getContext('2d');
    this.lc = document.createElement('canvas');
    this.lx = this.lc.getContext('2d', { willReadFrequently: true });
    this.base = null;
    this.slots = {};
    this.scareImg = new Image();
    this.scareImg.src = 'img/scare.png';
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const asp = innerWidth / innerHeight;
    const H = VIEW_H, W = Math.max(240, Math.min(460, Math.round(H * Math.max(1, asp))));
    if (W === this.W) return;
    this.W = W; this.H = H;
    this.cv.width = W; this.cv.height = H;
    this.lc.width = W; this.lc.height = H;
    this.mask = new Uint8Array(W * H);
    this.spC = new Uint32Array(W * H);
    this.img = this.ctx.createImageData(W, H);
    this.out = new Uint32Array(this.img.data.buffer);
  }

  toCanvas(cx, cy) { return { x: cx / innerWidth * this.W, y: cy / innerHeight * this.H }; }

  // ---------- texture del livello ----------
  buildBase(m) {
    const PW = MW * T, PH = MH * T, N = PW * PH;
    const R = new Uint8Array(N), G = new Uint8Array(N), B = new Uint8Array(N), s = m.seed;
    const set = (wx, wy, r, g, b) => { const k = wy * PW + wx; R[k] = r; G[k] = g; B[k] = b; };
    const isWall = (tx, ty) => solidT(tileAt(m, tx, ty));
    const nearShip = (tx, ty) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const t = tileAt(m, tx + dx, ty + dy); if (t === SHIP || t === CONSOLE) return true; } return false; };
    for (let ty = 0; ty < MH; ty++) for (let tx = 0; tx < MW; tx++) {
      const i = ty * MW + tx, t = m.g[i];
      const deco = hash2(tx, ty, s) < 0.08, tone = hash2(tx, ty, s + 1);
      const face = t === WALL && m.edge[i] && !isWall(tx, ty + 1);
      const shipW = t === WALL && m.edge[i] && nearShip(tx, ty);
      for (let py = 0; py < T; py++) for (let px = 0; px < T; px++) {
        const wx = tx * T + px, wy = ty * T + py, n = (hash2(wx, wy, s + 9) - 0.5) * 8;
        if (t === WALL) {
          if (!m.edge[i]) { set(wx, wy, 0, 0, 0); continue; }
          if (face) {
            let c = py === 0 ? 116 : py === 7 ? 34 : (py === 3 ? 62 : 72);
            if (px === 0 && py > 0 && py < 7) c -= 16;
            c += n * 0.5;
            if (shipW) set(wx, wy, c * 0.55, c * 1.3, c * 1.35); else set(wx, wy, c, c + 3, c + 8);
          } else {
            let c = 34;
            if ((px === 0 && !isWall(tx - 1, ty)) || (px === 7 && !isWall(tx + 1, ty)) || (py === 0 && !isWall(tx, ty - 1))) c = 62;
            if (shipW) set(wx, wy, c * 0.6, c * 1.4, c * 1.45); else set(wx, wy, c, c + 2, c + 6);
          }
        } else if (t === FLOOR) {
          if (m.zone[i] !== 255) { // stanza: piastrelle di cemento
            let c = 50 + tone * 16 + n;
            if (px === 0 || py === 0) c -= 18;
            let r = c, g = c + 2, b = c + 1;
            if (deco) {
              const dx = px - 3.5 - (hash2(tx, ty, s + 2) - 0.5) * 4, dy = py - 3.5;
              if (dx * dx + dy * dy < 7 + hash2(wx, wy, s + 4) * 6) { r = 78 + n; g = 56 + n; b = 40 + n; }
            }
            set(wx, wy, r, g, b);
          } else { // corridoio: grata metallica
            const grid = px % 4 === 0 || py % 4 === 0;
            const c = grid ? 30 : 48 + n;
            set(wx, wy, c, c + 4, c + 10);
          }
        } else if (t === SHIP) {
          if (m.hazard[i]) {
            ((wx + wy) >> 1) & 1 ? set(wx, wy, 235, 190, 40) : set(wx, wy, 28, 26, 22);
          } else {
            let r = 72, g = 86, b = 100;
            if (px === 0 || py === 0) { r = 48; g = 58; b = 70; }
            if ((px === 1 || px === 6) && (py === 1 || py === 6)) { r = 130; g = 145; b = 160; }
            set(wx, wy, r, g, b);
          }
        } else if (t === OUT) {
          // regolite polverosa con sassolini
          let c = 62 + tone * 10 + n * 1.5;
          const peb = hash2(wx >> 1, wy >> 1, s + 21) < 0.04;
          if (peb) c += 30;
          if (hash2(tx >> 1, ty >> 1, s + 22) < 0.2) c -= 8;
          set(wx, wy, c + 6, c, c - 6);
        } else if (t === ROCK) {
          const top = tileAt(m, tx, ty - 1) !== ROCK, bot = tileAt(m, tx, ty + 1) !== ROCK;
          let c = 70 - py * 3 + n;
          if (top && py < 2) c += 30;
          if (bot && py > 5) c -= 25;
          if (((px * 7 + py * 13 + tx * 3) % 11) === 0) c -= 14;
          set(wx, wy, c + 4, c, c - 4);
        } else if (t === CONSOLE) {
          let c = [44, 46, 54];
          if (px === 0 || py === 0 || px === 7 || py === 7) c = [90, 95, 105];
          if (py === 3 && (px === 2 || px === 3)) c = [220, 40, 40];
          if (px === 5 && py >= 2 && py <= 5) c = [230, 200, 60];
          if (py === 5 && (px === 2 || px === 3)) c = [60, 200, 120];
          set(wx, wy, ...c);
        }
      }
    }
    this.bR = R; this.bG = G; this.bB = B; this.PW = PW; this.PH = PH;
    // all'aperto: luce ambiente della luna (cala con l'ora)
    this.outCol = EXT + 1;
    this.map = m;
    this.lightPolys();
  }

  lightPolys() {
    const m = this.map;
    this.lampPolys = m.lamps.map(l => visPoly(m, l.x, l.y, 0, TAU, LAMP[l.type].r, 96));
    const sc = m.shipCenter;
    this.shipPoly = visPoly(m, sc.x, sc.y, 0, TAU, LAMP.ship.r, 160);
    this.doorsDirty = false;
  }

  // macchia di sangue permanente sul pavimento
  scorch(x, y) {
    if (!this.bR) return;
    const { PW, PH } = this;
    for (let k = 0; k < 140; k++) {
      const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * 14;
      const wx = Math.round(x + Math.cos(a) * d), wy = Math.round(y + Math.sin(a) * d * 0.8);
      if (wx < 0 || wy < 0 || wx >= PW || wy >= PH || tileAt(this.map, Math.floor(wx / T), Math.floor(wy / T)) === WALL) continue;
      const i = wy * PW + wx, f = 0.25 + d / 30;
      this.bR[i] *= f; this.bG[i] *= f; this.bB[i] *= f;
    }
  }

  decal(x, y, n = 3, mon = false) {
    if (!this.bR) return;
    const { PW, PH } = this;
    for (let k = 0; k < n; k++) {
      const wx = Math.round(x + (Math.random() - 0.5) * 3), wy = Math.round(y + (Math.random() - 0.5) * 2);
      if (wx < 0 || wy < 0 || wx >= PW || wy >= PH) continue;
      const tt = tileAt(this.map, Math.floor(wx / T), Math.floor(wy / T));
      if (tt === WALL) continue;
      const i = wy * PW + wx;
      if (mon) { this.bR[i] = 40; this.bG[i] = 30 + Math.random() * 20; this.bB[i] = 20; }
      else { this.bR[i] = 90 + Math.random() * 40; this.bG[i] = 8; this.bB[i] = 10; }
    }
  }

  pset(wx, wy, c, mk = 1) {
    const x = Math.round(wx) - this.cx, y = Math.round(wy) - this.cy;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const o = y * this.W + x;
    this.mask[o] = mk; this.spC[o] = c;
  }

  drawDoor(d) {
    const v = d.o === 'v';
    if (d.type === 'push') {
      // anta che ruota sul cardine
      const hx = v ? d.x : d.x - 8, hy = v ? d.y - 8 : d.y;
      const base = v ? Math.PI / 2 : 0, ang = base - d.open * 1.4;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let k = 0; k < 16; k++) for (let w = -1; w <= 1; w++) {
        const x = hx + ca * k - sa * w, y = hy + sa * k + ca * w;
        let c = rgb(96, 100, 108);
        if (k === 0 || k === 15 || w !== 0) c = rgb(60, 63, 68);
        if (k >= 5 && k <= 9 && w === 0) c = rgb(40, 70, 90);
        this.pset(x, y, c);
      }
    } else {
      // porta blindata: due ante che rientrano nei muri
      const L = Math.round(8 * (1 - d.open));
      for (let k = 0; k < L; k++) for (let w = -2; w <= 1; w++) {
        const stripe = ((k + (w + 2)) >> 1) & 1 ? rgb(230, 185, 40) : rgb(30, 28, 24);
        const c = w === -2 || w === 1 ? rgb(70, 74, 80) : stripe;
        if (v) { this.pset(d.x + w, d.y - 8 + k, c); this.pset(d.x + w, d.y + 7 - k, c); }
        else { this.pset(d.x - 8 + k, d.y + w, c); this.pset(d.x + 7 - k, d.y + w, c); }
      }
    }
    if (d.btn) {
      const bx = d.btn.x, by = d.btn.y;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 1; i++) this.pset(bx + i, by + j, rgb(40, 42, 46));
      const lc = d.target ? rgb(60, 255, 120) : rgb(255, 50, 40);
      this.pset(bx - 1, by - 1, lc, 3); this.pset(bx, by - 1, lc, 3);
      this.pset(bx - 1, by + 1, rgb(150, 150, 150)); this.pset(bx, by + 1, rgb(150, 150, 150));
    }
  }

  // ---------- disegno ----------
  stamp(sp, left, top, flip = false, emis = false) {
    const { W, H, mask, spC } = this;
    left = Math.round(left) - this.cx; top = Math.round(top) - this.cy;
    for (let j = 0; j < sp.h; j++) {
      const sy = top + j;
      if (sy < 0 || sy >= H) continue;
      for (let i = 0; i < sp.w; i++) {
        const k = j * sp.w + (flip ? sp.w - 1 - i : i);
        let mk = sp.m[k];
        if (!mk) continue;
        const sx = left + i;
        if (sx < 0 || sx >= W) continue;
        const o = sy * W + sx;
        if (mk === 2 && mask[o] && mask[o] !== 2) continue;
        if (mk === 3 && !emis) mk = 1;
        mask[o] = mk; spC[o] = sp.c[k];
      }
    }
  }

  // sprite direttamente nel buffer finale (HUD)
  blit(sp, x, y) {
    const { W, H, out } = this;
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < sp.h; j++) for (let i = 0; i < sp.w; i++) {
      const k = j * sp.w + i;
      if (!sp.m[k]) continue;
      const X = x + i, Y = y + j;
      if (X >= 0 && Y >= 0 && X < W && Y < H) out[Y * W + X] = sp.c[k];
    }
  }

  fillLight(pts, wx, wy, range, rgbc, alpha, cone) {
    const lx = this.lx, sx = wx - this.cx, sy = wy - this.cy;
    const [r, g, b] = rgbc;
    const gr = lx.createRadialGradient(sx, sy, 1, sx, sy, range);
    gr.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
    gr.addColorStop(0.45, `rgba(${r},${g},${b},${alpha * 0.75})`);
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    lx.fillStyle = gr;
    lx.beginPath();
    if (cone) lx.moveTo(sx, sy);
    for (let i = 0; i < pts.length; i += 2) lx.lineTo(pts[i] - this.cx, pts[i + 1] - this.cy);
    lx.closePath();
    lx.fill();
  }

  lampOn(l, t) {
    if (l.type === 'emerg') return 0.55 + 0.45 * Math.sin(t * 3 + l.ph);
    if (l.type === 'exit' || !l.broken) return 1;
    const f = Math.sin(t * 17 + l.ph * 7) + Math.sin(t * 5.3 + l.ph);
    return f > 1.5 ? 0.15 : 1;
  }

  menu(t) {
    drawMenu(this, t);
    this.ctx.putImageData(this.img, 0, 0);
  }

  draw(g) {
    const { W, H, out } = this;
    if (g.phase === 'gameover') {
      drawFired(this, g, g.firedT || 0);
      this.ctx.putImageData(this.img, 0, 0);
      return;
    }
    if (g.phase === 'intro') {
      drawIntro(this, g, g.introT + g.introOff);
      this.ctx.putImageData(this.img, 0, 0);
      return;
    }
    if (g.phase === 'summary' || g.phase === 'wait' || !this.bR) {
      out.fill(BLACK);
      const lines = (g.phase === 'wait' ? 'CONNESSIONE...' : g.msg || '').split('\n');
      lines.forEach((l, i) => this.text(l, (W - textW(l, 2)) / 2, H / 2 - lines.length * 7 + i * 14, 2, i === 0 ? COL.amber : COL.text));
      this.ctx.putImageData(this.img, 0, 0);
      return;
    }
    const v = g.viewTarget();
    let cx = Math.round(v.x - W / 2), cy = Math.round(v.y - 4 - H / 2);
    if (g.shake > 0) {
      cx += Math.round((Math.random() - 0.5) * g.shake * 5);
      cy += Math.round((Math.random() - 0.5) * g.shake * 5);
    }
    this.cx = cx; this.cy = cy;
    const t = g.time;

    if (this.doorsDirty) this.lightPolys();
    // ---- entità ordinate per profondità ----
    this.mask.fill(0);
    for (const d of this.map.doors) if (Math.abs(d.x - v.x) < W / 2 + 16 && Math.abs(d.y - v.y) < H / 2 + 16) this.drawDoor(d);
    // mine e torrette (a terra)
    for (const mi of this.map.mines) if (mi.st !== 2) this.stamp(MINE, mi.x - MINE.w / 2, mi.y - MINE.h / 2);
    for (const tu of this.map.turrets) this.stamp(TURRET, tu.x - TURRET.w / 2, tu.y - TURRET.h / 2);
    const ents = [];
    for (const p of g.players.values()) if (p.alive) ents.push({ y: p.y, p });
    for (const it of g.items) {
      if (it.state === 0 || it.state === 4) ents.push({ y: it.y - 2, it });
      else if (it.state === 1 && it.kind === 'b') { const o = g.players.get(it.owner); if (o) ents.push({ y: o.y - 3, it, drag: o }); }
    }
    for (const m of g.monsters) if (!m.dead && !(m.kind === 'flea' && m.mode === 'ceil')) ents.push({ y: m.atk === 3 || m.mode === 'head' ? m.y + 12 : m.y, m });
    ents.sort((a, b) => a.y - b.y);
    for (const e of ents) {
      if (e.p) this.drawPlayer(g, e.p, t);
      else if (e.it) {
        const it = e.it;
        if (it.kind === 'b') {
          const sp = playerSprites(it.type).corpse;
          let x = it.x, y = it.y;
          if (e.drag) { x = e.drag.x - Math.cos(e.drag.a) * 9; y = e.drag.y - Math.sin(e.drag.a) * 5; }
          this.stamp(sp, x - sp.w / 2, y - sp.h / 2, e.drag ? Math.cos(e.drag.a) > 0 : false);
        } else {
          const sp = this.itemSprite(it);
          this.stamp(sp, it.x - sp.w / 2, it.y - sp.h / 2);
        }
      } else this.drawMonster(g, e.m, v);
    }
    // pulci sul soffitto: solo un'ombra, visibile se illuminata
    for (const m of g.monsters) if (!m.dead && m.kind === 'flea' && m.mode === 'ceil') {
      this.pset(m.x - 1, m.y, rgb(20, 20, 16)); this.pset(m.x + 1, m.y, rgb(20, 20, 16)); this.pset(m.x, m.y - 1, rgb(20, 20, 16));
    }

    for (const pt of g.parts) this.pset(pt.x, pt.y - pt.z, pt.spark ? rgb(255, 240, 160) : pt.mon ? rgb(60, 70, 30) : rgb(150, 12, 14), pt.spark ? 3 : 1);

    // ---- luci ----
    const lx = this.lx;
    lx.globalCompositeOperation = 'source-over';
    lx.fillStyle = '#000';
    lx.fillRect(0, 0, W, H);
    lx.globalCompositeOperation = 'lighter';
    const vis = (x, y, r) => Math.abs(x - v.x) < W / 2 + r && Math.abs(y - v.y) < H / 2 + r;
    const sc = this.map.shipCenter;
    if (vis(sc.x, sc.y, LAMP.ship.r)) this.fillLight(this.shipPoly, sc.x, sc.y, LAMP.ship.r, LAMP.ship.c, LAMP.ship.a, false);
    this.map.lamps.forEach((l, i) => {
      const L = LAMP[l.type];
      if (!vis(l.x, l.y, L.r)) return;
      l.on = this.lampOn(l, t);
      this.fillLight(this.lampPolys[i], l.x, l.y, L.r, L.c, L.a * l.on, false);
    });
    for (const p of g.players.values()) {
      if (!p.alive || !vis(p.x, p.y, 160)) continue;
      this.fillLight(visPoly(this.map, p.x, p.y - 3, 0, TAU, 18, 24), p.x, p.y - 3, 18, [200, 200, 190], 0.4, false);
      if (!g.torchOn(p)) continue;
      const tor = g.torchItem(p), tl = TOOLS[tor.type];
      let a = 1, range = tl.range, cone = tl.cone;
      if (p.bat < 15) { a = Math.random() < 0.12 ? 0.25 : 0.85; range *= 0.75; }
      if (g.torchHeld(p)) this.fillLight(visPoly(this.map, p.x, p.y - 3, p.a - cone, cone * 2, range, 48), p.x, p.y - 3, range, [255, 240, 205], a, true);
      else this.fillLight(visPoly(this.map, p.x, p.y - 3, p.a - 1.2, 2.4, 42, 24), p.x, p.y - 3, 42, [255, 235, 200], a * 0.6, true);
    }
    // vampate delle torrette e delle esplosioni
    for (const tu of this.map.turrets) if (tu.st === 2 && Math.random() < 0.6 && vis(tu.x, tu.y, 60))
      this.fillLight(visPoly(this.map, tu.x, tu.y, 0, TAU, 50, 24), tu.x, tu.y, 50, [255, 200, 90], 0.8, false);
    const ld = lx.getImageData(0, 0, W, H).data;
    this.ld = ld;

    // ---- composizione ----
    const { mask, spC, bR, bG, bB, PW, PH } = this;
    const me = g.me;
    const amb = g.ambient ? g.ambient() : 0, outPx = this.outCol * T;
    const aR = 120 * amb, aG = 128 * amb, aB = 160 * amb;
    const noise = g.fear * 0.18 + (me && !me.alive ? 0.12 : 0) + g.shake * 0.1;
    for (let y = 0, i = 0; y < H; y++) {
      const wy = cy + y, inY = wy >= 0 && wy < PH, brow = wy * PW, by = (y & 3) << 2;
      for (let x = 0; x < W; x++, i++) {
        const mk = mask[i];
        if (mk === 3) { out[i] = spC[i]; continue; }
        const i4 = i << 2, wxx = cx + x;
        let lr = ld[i4], lg = ld[i4 + 1], lb = ld[i4 + 2];
        if (wxx < outPx && amb > 0) { lr += aR; lg += aG; lb += aB; }
        let mx = lr > lg ? lr : lg; if (lb > mx) mx = lb;
        if (mx < 3 || mk === 2) { out[i] = BLACK; continue; }
        let I = mx / 255; if (I > 1) I = 1;
        if (noise > 0) I += (Math.random() - 0.5) * noise;
        let q = Math.floor(I * 4 + BAYER[by | (x & 3)]) / 4;
        let r, gg, b;
        if (mk === 1) {
          if (I < 0.08) { out[i] = BLACK; continue; }
          if (q < 0.5) q = 0.5;
          const c = spC[i]; r = c & 255; gg = (c >>> 8) & 255; b = (c >>> 16) & 255;
        } else {
          const wx = cx + x;
          if (q <= 0 || !inY || wx < 0 || wx >= PW) { out[i] = BLACK; continue; }
          const k = brow + wx; r = bR[k]; gg = bG[k]; b = bB[k];
        }
        const f = q * GAIN / mx;
        r = r * lr * f; gg = gg * lg * f; b = b * lb * f;
        out[i] = (0xff000000 | ((b > 255 ? 255 : b) << 16) | ((gg > 255 ? 255 : gg) << 8) | (r > 255 ? 255 : r)) >>> 0;
      }
    }

    if (g.flash > 0) for (let i = 0; i < W * H; i += 1 + (i & 1)) if (Math.random() < g.flash * 4) out[i] = rgb(255, 250, 230);
    this.overlay(g, v, t);
    this.hud(g, t);
    this.ctx.putImageData(this.img, 0, 0);
    if (g.scare > 0) this.drawScare(g);
  }

  itemSprite(it) {
    if (it.kind === 't') return TOOL_SPR[it.type];
    return ITEM_SPR[SCRAP[it.type].s];
  }

  drawPlayer(g, p, t) {
    const set = playerSprites(p.id);
    if (p.tumble > 0) {
      // capriola: il corpo ruota mentre vola via
      const sp = set.corpse, fr = Math.floor(t * 14) & 1;
      this.stamp(sp, p.x - sp.w / 2, p.y - sp.h / 2 - (fr ? 3 : 0), !!fr);
      return;
    }
    const s = Math.sin(p.a), c = Math.cos(p.a);
    const dir = Math.abs(s) > Math.abs(c) * 0.8 ? (s > 0 ? 'front' : 'back') : 'side';
    const fr = p.moving ? 1 + (Math.floor(p.anim / 6) & 1) : 0;
    const sp = set[dir][fr];
    const h = g.held(p);
    let held = null;
    if (h && h.kind !== 'b') held = this.itemSprite(h);
    const hx = p.x + c * 5 - (held ? held.w / 2 : 0), hy = p.y - 6 + s * 3 - (held ? held.h / 2 : 0);
    const limp = p.hp < 35 && p.moving ? (Math.floor(p.anim / 6) & 1) : 0;
    const left = p.x - sp.w / 2, top = p.y + 4 - sp.h + limp;
    if (held && dir === 'back') this.stamp(held, hx, hy);
    this.stamp(sp, left, top, dir === 'side' && c < 0);
    // ferite sulla tuta: macchie di sangue in base alla salute
    if (p.hp < 90) {
      const dmg = 1 - p.hp / 100;
      for (let j = 0; j < sp.h; j++) for (let i = 0; i < sp.w; i++) {
        const k = j * sp.w + i;
        if (sp.m[k] !== 1) continue;
        const hsh = ((i * 73856093) ^ (j * 19349663) ^ (p.id * 83492791)) >>> 0;
        if ((hsh % 1000) / 1000 < dmg * 0.55) this.pset(left + (dir === 'side' && c < 0 ? sp.w - 1 - i : i), top + j, (hsh & 1) ? rgb(120, 10, 12) : rgb(80, 6, 8));
      }
    }
    if (held && dir !== 'back') this.stamp(held, hx, hy);
    // pala: fendente visibile che spazza davanti al giocatore
    if (p.swingT > 0) {
      const k = Math.min(1, 1 - p.swingT / 0.25);
      const ang = p.a - 1.3 + 2.6 * k, ox = p.x, oy = p.y - 4;
      for (let j = 1; j <= 5; j++) {
        const ta = p.a - 1.3 + 2.6 * Math.max(0, k - j * 0.08);
        this.pset(ox + Math.cos(ta) * 14, oy + Math.sin(ta) * 12, rgb(230, 230, 230), 3);
      }
      for (let r = 3; r <= 11; r++) this.pset(ox + Math.cos(ang) * r, oy + Math.sin(ang) * r * 0.85, rgb(122, 80, 48));
      for (let r = 11; r <= 15; r++) for (let w = -1; w <= 1; w++)
        this.pset(ox + Math.cos(ang) * r - Math.sin(ang) * w, oy + (Math.sin(ang) * r + Math.cos(ang) * w) * 0.85, rgb(170, 176, 184));
    }
  }

  drawMonster(g, m, v) {
    const d = Math.hypot(m.x - v.x, m.y - v.y);
    let sp, emis = false, jit = 0;
    if (m.kind === 'mimic') {
      // ha la tuta di un compagno; quando si scopre gli occhi diventano rossi
      const set = playerSprites(m.skin >= 0 ? m.skin : 0);
      const s = Math.sin(m.a), c = Math.cos(m.a);
      const dir = Math.abs(s) > Math.abs(c) * 0.8 ? (s > 0 ? 'front' : 'back') : 'side';
      const spm = set[dir][m.moving ? 1 + (Math.floor(m.anim * 4) & 1) : 0];
      const left = m.x - spm.w / 2, top = m.y + 4 - spm.h;
      this.stamp(spm, left, top, dir === 'side' && c < 0);
      if (m.st === 2 && dir !== 'back') { this.pset(left + 4, top + 4, rgb(255, 30, 30), 3); this.pset(left + 6, top + 4, rgb(255, 30, 30), 3); }
      return;
    }
    if (m.kind === 'statue') sp = STATUE[m.moving ? Math.floor(m.anim * 6) & 1 : 0];
    else if (m.kind === 'shadow') { sp = SHADOW[Math.floor(m.anim * 5) & 1]; emis = d < 60; }
    else if (m.kind === 'hoarder') sp = HOARDER[Math.floor(m.anim * 8) & 1];
    else if (m.kind === 'jester') {
      if (m.mode === 'pop') { sp = JESTER_OPEN[Math.floor(m.anim * 4) & 1]; emis = true; }
      else { sp = JESTER_BOX; if (m.mode === 'crank') jit = Math.sin(m.anim * 20) > 0 ? 1 : 0; }
    }
    else if (m.kind === 'shy') { sp = SHY[m.mode === 'hunt' ? Math.floor(m.anim * 6) & 1 : 0]; if (m.mode === 'rage') jit = (Math.random() - 0.5) * 3; }
    else if (m.kind === 'blind') sp = BLIND[Math.floor(m.anim * 6) & 1];
    else if (m.kind === 'flea') { sp = FLEA[Math.floor(m.anim * 12) & 1]; emis = d < 40; }
    else {
      sp = MONSTER[Math.floor(m.anim * (m.atk === 3 ? 25 : 10)) & 1];
      emis = (m.st >= 1 && d < 90) || d < 35 || m.atk >= 1;
      if (m.atk === 1 || m.atk === 3) jit = (Math.random() - 0.5) * 3;
    }
    if (m.stun) jit = (Math.random() - 0.5) * 2;
    this.stamp(sp, m.x - sp.w / 2 + jit, m.y - sp.h / 2 + jit, Math.cos(m.a) < 0, emis);
  }

  px(sx, sy, c) {
    if (sx >= 0 && sy >= 0 && sx < this.W && sy < this.H) this.out[sy * this.W + sx] = c;
  }

  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }

  frameRect(x, y, w, h, c, bg) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
      this.px(x + i, y + j, (i === 0 || j === 0 || i === w - 1 || j === h - 1) ? c : bg);
  }

  text(s, x, y, sc = 1, col = COL.text) { drawText(this.out, this.W, this.H, s, x, y, col, sc, BLACK); }

  brackets(sx, sy, r, c) {
    for (const [ax, ay] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      this.px(sx + ax * r, sy + ay * r, c);
      this.px(sx + ax * (r - 1), sy + ay * r, c);
      this.px(sx + ax * r, sy + ay * (r - 1), c);
    }
  }

  overlay(g, v, t) {
    const cx = this.cx, cy = this.cy;
    // laser delle torrette (sempre visibili) e led delle mine
    for (const tu of this.map.turrets) {
      if (Math.abs(tu.x - v.x) > this.W || Math.abs(tu.y - v.y) > this.H) continue;
      const ca = Math.cos(tu.a), sa = Math.sin(tu.a);
      const len = castRay(this.map, tu.x, tu.y, ca, sa, 220);
      const col = tu.st === 0 ? rgb(255, 40, 30) : rgb(255, 120, 60);
      for (let k = 4; k < len; k += tu.st === 0 ? 3 : 1) this.px(Math.round(tu.x + ca * k - cx), Math.round(tu.y + sa * k - cy), col);
      if (tu.st === 2 && Math.random() < 0.6) {
        for (let k = 3; k < 9; k++) this.px(Math.round(tu.x + ca * k - cx), Math.round(tu.y + sa * k - cy), rgb(255, 230, 120));
      }
    }
    for (const mi of this.map.mines) {
      if (mi.st === 2) continue;
      const blink = mi.st === 1 ? Math.floor(t * 12) & 1 : (t + mi.x * 0.01) % 2 < 0.15;
      if (blink) this.px(Math.round(mi.x - cx), Math.round(mi.y - 1 - cy), rgb(255, 40, 30));
    }
    // chi parla: onde sonore sopra la testa
    for (const p of g.players.values()) {
      if (!p.alive || !p.talk) continue;
      const sx = Math.round(p.x - cx), sy = Math.round(p.y - 20 - cy), ph = Math.floor(t * 8) % 3;
      for (let k = 0; k <= ph; k++) { this.px(sx + 4 + k * 2, sy - 1, COL.text); this.px(sx + 4 + k * 2, sy + 1, COL.text); this.px(sx + 5 + k * 2, sy, COL.text); }
      if (p.walkie) this.px(sx - 4, sy, COL.green);
    }
    // plafoniere (sorgenti di luce sempre visibili)
    for (const l of this.map.lamps) {
      const sx = Math.round(l.x - cx), sy = Math.round(l.y - cy);
      if (sx < -6 || sy < -6 || sx > this.W + 6 || sy > this.H + 6) continue;
      const on = l.on ?? 1, [r, gg, b] = LAMP[l.type].c;
      const c = on > 0.4 ? rgb(Math.min(255, r * 0.6 + 100), Math.min(255, gg * 0.6 + 100), Math.min(255, b * 0.6 + 100)) : rgb(50, 50, 50);
      if (l.type === 'fluo') this.rect(sx - 4, sy - 1, 8, 2, c);
      else if (l.type === 'sodium') this.rect(sx - 2, sy - 1, 4, 3, c);
      else if (l.type === 'emerg') this.rect(sx - 1, sy - 1, 3, 3, c);
      else if (l.type === 'flood') { this.rect(sx - 2, sy - 1, 5, 3, c); }
      else { const lab = l.label || 'EXIT', w = textW(lab); this.rect(sx - w / 2 - 2, sy - 2, w + 4, 7, rgb(10, 60, 30)); this.text(lab, sx - w / 2, sy - 1, 1, COL.green); }
    }
    // scanner
    if (g.scan) {
      const me = g.viewTarget(), sx = Math.round(me.x - cx), sy = Math.round(me.y - 3 - cy);
      const st = g.scan.t, R = g.scan.r;
      if (st < 0.9) {
        const steps = Math.max(24, Math.floor(R * TAU));
        for (let k = 0; k < steps; k++) {
          const a = k / steps * TAU;
          if ((k + Math.floor(st * 40)) % 3 === 0) continue;
          for (const dr of [0, -1, -3]) {
            const x = Math.round(sx + Math.cos(a) * (R + dr)), y = Math.round(sy + Math.sin(a) * (R + dr));
            if (dr === -3 && (k & 1)) continue;
            this.px(x, y, COL.cyan);
          }
        }
      }
      const blink = g.scan.left < 0.6 && Math.floor(t * 10) & 1;
      if (!blink) {
        for (const it of g.items) {
          if (it.state !== 0 || !it.scanned) continue;
          const ix = Math.round(it.x - cx), iy = Math.round(it.y - cy);
          this.brackets(ix, iy, 6, COL.cyan);
          const val = it.value + '$';
          this.text(val, ix - textW(val) / 2, iy - 13, 1, COL.cyan);
        }
        for (const m of g.monsters) {
          if (!m.scanned) continue;
          const mxs = Math.round(m.x - cx), mys = Math.round(m.y - cy);
          this.brackets(mxs, mys, 9, COL.red);
          this.text('!!', mxs - 3, mys - 16, 1, COL.red);
        }
      }
    }
    // il mimo ha anche il nome del compagno e "parla"
    for (const m of g.monsters) {
      if (m.dead || m.kind !== 'mimic' || m.skin < 0) continue;
      const nm = g.players.get(m.skin)?.name || '';
      const lx = Math.round(m.x - cx), ly = Math.round(m.y - 6 - cy);
      if (lx < 0 || ly < 0 || lx >= this.W || ly >= this.H) continue;
      if (this.ld[(ly * this.W + lx) << 2] >= 60) this.text(nm, lx - textW(nm) / 2, ly - 16, 1, COL.text);
      if (m.talkT > 0) { const ph = Math.floor(t * 8) % 3; for (let k = 0; k <= ph; k++) { this.px(lx + 4 + k * 2, ly - 15, COL.text); this.px(lx + 4 + k * 2, ly - 13, COL.text); this.px(lx + 5 + k * 2, ly - 14, COL.text); } }
    }
    // nomi dei compagni illuminati
    for (const p of g.players.values()) {
      if (p === g.me || !p.alive) continue;
      const lx = Math.round(p.x - cx), ly = Math.round(p.y - 6 - cy);
      if (lx < 0 || ly < 0 || lx >= this.W || ly >= this.H || this.ld[(ly * this.W + lx) << 2] < 60) continue;
      this.text(p.name, lx - textW(p.name) / 2, ly - 16, 1, COL.text);
    }
    // indicazione dell'interazione (si tocca l'oggetto stesso)
    const pr = g.prompt;
    if (pr) {
      const bob = Math.round(Math.sin(t * 5) * 1.5);
      const sx = Math.round(pr.x - cx), sy = Math.round(pr.y - cy);
      if (pr.k === 'pick') {
        this.blit(HAND, sx - HAND.w / 2, sy - 20 + bob);
        this.text(pr.label, sx - textW(pr.label) / 2, sy - 27 + bob, 1, COL.cyan);
      } else if (pr.k === 'btn') {
        this.brackets(sx, sy, 5, COL.amber);
        this.text(pr.label, sx - textW(pr.label) / 2, sy - 13 + bob, 1, COL.amber);
      } else if (pr.k === 'term') {
        this.text(pr.label, sx - textW(pr.label) / 2, sy - 14 + bob, 1, COL.amber);
        this.brackets(sx, sy, 6, COL.amber);
      }
      if (pr.k === 'pick' && pr.heavy) this.text('2 MANI', sx - 11, sy + 7, 1, COL.amber);
    }
    for (const f of g.floats) this.text(f.text, f.x - cx - textW(f.text) / 2, f.y - cy, 1, f.col || COL.green);
  }

  hud(g, t) {
    const { W, H } = this, me = g.me;
    if (!me) return;
    const alive = me.alive;
    // ---- salute diegetica: sangue sullo schermo, vignetta che pulsa, pulce in faccia ----
    const hp = alive ? me.hp : 100;
    const lowPulse = hp < 45 ? (0.25 + 0.25 * (1 - hp / 45)) * (0.6 + 0.4 * Math.sin(t * (4 + (45 - hp) / 6))) : 0;
    const vig = alive ? Math.max(g.hurtT * 1.6, lowPulse) : 0;
    if (vig > 0) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const e = Math.min(x, y, W - 1 - x, H - 1 - y) / (30 + (1 - hp / 100) * 40);
        if (e < 1 && (1 - e) * vig > BAYER[((y & 3) << 2) | (x & 3)] + 0.1) this.out[y * W + x] = (x + y) & 1 ? rgb(120, 0, 0) : rgb(70, 0, 0);
      }
    }
    for (const sp of g.splats) {
      const ex = sp.e === 0 ? sp.u * W : sp.e === 1 ? sp.u * W : sp.e === 2 ? 0 : W;
      const ey = sp.e === 0 ? 0 : sp.e === 1 ? H : sp.u * H;
      const R = sp.r * (0.6 + 0.4 * Math.min(1, sp.t * 2));
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const d = Math.hypot(i, j) / R;
        const n = Math.sin(i * 1.7 + sp.seed) * Math.cos(j * 1.3 + sp.seed) * 0.25;
        if (d + n > 1 || (d > 0.6 && BAYER[(((j + 64) & 3) << 2) | ((i + 64) & 3)] > Math.min(1, sp.t * 1.5))) continue;
        this.px(Math.round(ex + i), Math.round(ey + j), d < 0.5 ? rgb(110, 6, 8) : rgb(150, 14, 14));
      }
    }
    if (alive && me.flea) {
      // la pulce ti copre la faccia: vedi solo dai bordi
      const cxs = W / 2, cys = H / 2 - 10;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const d = Math.hypot((x - cxs) / 1.6, y - cys);
        const legs = Math.abs(Math.sin(Math.atan2(y - cys, x - cxs) * 4 + t * 3)) > 0.93;
        if (d < 62 + Math.sin(t * 9) * 3 || (d < 95 && legs)) this.out[y * W + x] = d < 20 && (x + y) % 3 === 0 ? rgb(70, 80, 30) : rgb(10, 10, 6);
      }
    }

    this.text(`GIORNO ${g.day}/3`, 4, 4);
    this.text(`QUOTA ${g.total + g.gain}/${g.quota}$`, 4, 11, 1, g.total + g.gain >= g.quota ? COL.green : COL.text);
    this.text(`CREDITI ${g.credits}`, 4, 18, 1, COL.dim);
    const ck = g.clockStr();
    this.text(ck, (W - textW(ck)) / 2, 4, 1, g.clock > g.DAY_LEN * 0.8 ? COL.red : COL.text);

    // ---- inventario: 4 slot + scanner ----
    const S = 24, gap = 3, n = 5, x0 = Math.round((W - (S * n + gap * (n - 1))) / 2), y0 = H - S - 4;
    this.slots = { scan: { x: x0 + (S + gap) * 4, y: y0, w: S, h: S } };
    const two = g.twoHanded(me);
    for (let i = 0; i < 4; i++) {
      const r = { x: x0 + (S + gap) * i, y: y0, w: S, h: S };
      this.slots['inv' + i] = r;
      const it = me.inv[i] >= 0 ? g.items[me.inv[i]] : null;
      const act = i === me.slot;
      this.frameRect(r.x, r.y, S, S, act ? (two ? COL.red : COL.amber) : COL.frame, COL.slot);
      this.text(String(i + 1), r.x + 2, r.y + 2, 1, COL.dim);
      if (!it) continue;
      if (it.kind === 'b') { const sp = playerSprites(it.type).corpse; this.blit(sp, r.x + (S - sp.w) / 2, r.y + (S - sp.h) / 2); continue; }
      const isT = it.kind === 't' && (it.type === 'torch' || it.type === 'pro');
      const sp = isT ? (me.torch && me.bat > 0 ? FLASH_ON : FLASH_OFF) : this.itemSprite(it);
      this.blit(sp, r.x + Math.round((S - sp.w) / 2), r.y + Math.round((S - sp.h) / 2) - (isT ? 2 : 0));
      if (isT) {
        if (it.type === 'pro') this.text('PRO', r.x + S - 13, r.y + 2, 1, COL.amber);
        const bc = me.bat > 50 ? COL.green : me.bat > 20 ? COL.amber : COL.red;
        this.rect(r.x + 3, r.y + S - 5, S - 6, 2, rgb(30, 30, 30));
        this.rect(r.x + 3, r.y + S - 5, Math.round((S - 6) * me.bat / 100), 2, bc);
      }
      if (it.kind === 't' && it.type === 'walkie') this.rect(r.x + S - 5, r.y + 3, 2, 2, me.walkie ? COL.green : rgb(60, 20, 20));
      if (it.kind === 's' && g.heavy(it)) this.text('2M', r.x + S - 9, r.y + 2, 1, COL.amber);
    }
    // nome e azione dell'oggetto attivo
    const ai = me.inv[me.slot] >= 0 ? g.items[me.inv[me.slot]] : null;
    if (alive && ai) {
      let lab = g.itemName(ai);
      if (ai.kind === 's') lab += me.inShip ? ' - TOCCA: DEPOSITA' : ` ${ai.value}$`;
      else if (ai.type === 'shovel') lab += ' - TOCCO RAPIDO A DESTRA: COLPISCI';
      else if (ai.type === 'walkie') lab += me.walkie ? ' - ACCESO' : ' - SPENTO';
      this.text(lab, (W - textW(lab)) / 2, y0 - 8, 1, ai.kind === 's' && me.inShip ? COL.green : COL.text);
    }
    // scanner
    const ss = this.slots.scan;
    const ready = g.scanCd <= 0;
    this.frameRect(ss.x, ss.y, S, S, g.scan ? COL.cyan : ready ? COL.frame : COL.dim, COL.slot);
    const sx = ss.x + Math.round((S - SCANNER.w) / 2), sy = ss.y + 2;
    this.blit(SCANNER, sx, sy);
    const sc = SCANNER_SCREEN, scx = sx + sc.x, scy = sy + sc.y;
    if (g.scan) {
      for (let j = 0; j < sc.h; j++) for (let i = 0; i < sc.w; i++)
        if (((i + j + Math.floor(t * 20)) % 4) < 2) this.px(scx + i, scy + j, COL.cyan);
    } else if (!ready) {
      const nn = String(Math.ceil(g.scanCd));
      drawText(this.out, W, H, nn, scx + (sc.w - textW(nn)) / 2, scy, COL.amber, 1, null);
    } else drawText(this.out, W, H, 'OK', scx + 1, scy, COL.green, 1, null);

    if (alive && me.stam < g.STAM - 0.01) {
      const bw = S * n + gap * (n - 1);
      this.rect(x0, y0 - 14, bw, 2, rgb(30, 30, 30));
      this.rect(x0, y0 - 14, Math.round(bw * me.stam / g.STAM), 2, me.exh ? COL.red : COL.text);
    }
    if (alive && me.latched >= 0) {
      const msg = 'TOCCA PIU VOLTE PER LIBERARTI!';
      if (Math.floor(t * 6) & 1) this.text(msg, (W - textW(msg)) / 2, 40, 1, COL.red);
      const bw = 90, bx = Math.round((W - bw) / 2);
      this.frameRect(bx, 48, bw, 6, COL.text, COL.slot);
      this.rect(bx + 2, 50, Math.round((bw - 4) * Math.min(1, me.struggle)), 2, COL.cyan);
    }
    if (!alive) {
      const s2 = g.players.size > 1 ? 'SEI MORTO - TOCCA PER CAMBIARE VISTA' : 'SEI MORTO';
      this.text(s2, (W - textW(s2)) / 2, y0 - 12, 1, COL.red);
    }
    if (g.phase === 'leaving' && g.msg) this.text(g.msg, (W - textW(g.msg, 2)) / 2, H / 2 - 30, 2, COL.amber);
    else if (g.bannerT > 0 && g.banner) this.text(g.banner, (W - textW(g.banner)) / 2, 26, 1, COL.amber);
  }

  // ---------- jumpscare ----------
  drawScare(g) {
    const { ctx, W, H } = this, img = this.scareImg;
    const p = 1 - g.scare / g.SCARE_LEN;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (p < 0.04) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.restore(); return; }
    if (img.complete && img.naturalWidth) {
      const z = Math.max(W / img.naturalWidth, H / img.naturalHeight) * (1.02 + p * 0.45 + (Math.random() < 0.3 ? 0.06 : 0));
      const iw = img.naturalWidth * z, ih = img.naturalHeight * z;
      const sx = (Math.random() - 0.5) * 10 * (1 - p * 0.5), sy = (Math.random() - 0.5) * 8;
      const dx = (W - iw) / 2 + sx, dy = (H - ih) / 2 + sy - p * 10;
      ctx.drawImage(img, dx, dy, iw, ih);
      // glitch: strisce orizzontali spostate
      for (let k = 0; k < 4; k++) {
        if (Math.random() < 0.5) continue;
        const y = Math.floor(Math.random() * H), h = 2 + Math.floor(Math.random() * 8), off = (Math.random() - 0.5) * 30;
        ctx.drawImage(this.cv, 0, y, W, h, off, y, W, h);
      }
    }
    if (Math.random() < 0.25) { ctx.fillStyle = 'rgba(255,0,0,0.25)'; ctx.fillRect(0, 0, W, H); }
    if (p > 0.85) { ctx.fillStyle = `rgba(0,0,0,${(p - 0.85) / 0.15})`; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }
}
