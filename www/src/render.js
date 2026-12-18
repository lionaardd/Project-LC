import { T, MW, MH, WALL, FLOOR, SHIP, CONSOLE } from './map.js';
import { visPoly } from './light.js';
import { hash2 } from './rng.js';
import { SPR, EYES, ITEM_SPR } from './sprites.js';
import { drawText, textW } from './font.js';
import { SCRAP } from './data.js';

const rgb = (r, g, b) => (0xff << 24) | (b << 16) | (g << 8) | r;
const FG = rgb(220, 226, 216), BG = rgb(5, 6, 7);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const TAU = Math.PI * 2;

export const VIEW_H = 180;

export class Renderer {
  constructor(cv) {
    this.cv = cv;
    this.ctx = cv.getContext('2d');
    this.lc = document.createElement('canvas');
    this.lx = this.lc.getContext('2d', { willReadFrequently: true });
    this.base = null;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const asp = innerWidth / innerHeight;
    const H = VIEW_H, W = Math.max(240, Math.min(400, Math.round(H * Math.max(1, asp))));
    if (W === this.W) return;
    this.W = W; this.H = H;
    this.cv.width = W; this.cv.height = H;
    this.lc.width = W; this.lc.height = H;
    this.lum = new Float32Array(W * H);
    this.mask = new Uint8Array(W * H);
    this.img = this.ctx.createImageData(W, H);
    this.out = new Uint32Array(this.img.data.buffer);
  }

  buildBase(m) {
    const PW = MW * T, PH = MH * T, b = new Float32Array(PW * PH), s = m.seed;
    for (let ty = 0; ty < MH; ty++) for (let tx = 0; tx < MW; tx++) {
      const t = m.g[ty * MW + tx], e = m.edge[ty * MW + tx], deco = hash2(tx, ty, s) < 0.07;
      for (let py = 0; py < T; py++) for (let px = 0; px < T; px++) {
        const wx = tx * T + px, wy = ty * T + py;
        let v = 0;
        if (t === WALL) v = e ? (((wx + wy) % 4 === 0) ? 0.55 : 0.95) : 0;
        else if (t === FLOOR) {
          v = 0.3 + 0.16 * hash2(wx >> 1, wy >> 1, s + 7);
          if (px === 0 || py === 0) v *= 0.55;
          if (deco && hash2(wx, wy, s + 3) < 0.3) v = 0.7;
        } else if (t === SHIP) {
          v = 0.4;
          if (px === 0 || py === 0) v = 0.7;
        } else if (t === CONSOLE) {
          v = (px === 0 || py === 0 || px === 7 || py === 7) ? 0.95 : ((px + py) & 1 ? 0.75 : 0.3);
        }
        b[wy * PW + wx] = v;
      }
    }
    this.base = b; this.PW = PW; this.PH = PH;
    this.shipPts = null; this.map = m;
  }

  stamp(sp, x, y, flip = false) {
    const { W, H, mask } = this;
    const left = Math.round(x - sp.w / 2) - this.cx, top = Math.round(y - sp.h / 2 - 1) - this.cy;
    for (let j = 0; j < sp.h; j++) {
      const sy = top + j;
      if (sy < 0 || sy >= H) continue;
      for (let i = 0; i < sp.w; i++) {
        const v = sp.d[j * sp.w + (flip ? sp.w - 1 - i : i)];
        if (!v) continue;
        const sx = left + i;
        if (sx >= 0 && sx < W && (v === 1 || mask[sy * W + sx] !== 1)) mask[sy * W + sx] = v;
      }
    }
  }

  light(wx, wy, a0, span, range, rays, alpha, cone) {
    const pts = visPoly(this.map, wx, wy, a0, span, range, rays);
    this.fillLight(pts, wx, wy, range, alpha, cone);
  }

  fillLight(pts, wx, wy, range, alpha, cone) {
    const lx = this.lx, sx = wx - this.cx, sy = wy - this.cy;
    const gr = lx.createRadialGradient(sx, sy, 1, sx, sy, range);
    gr.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gr.addColorStop(0.45, `rgba(255,255,255,${alpha * 0.75})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    lx.fillStyle = gr;
    lx.beginPath();
    if (cone) lx.moveTo(sx, sy);
    for (let i = 0; i < pts.length; i += 2) lx.lineTo(pts[i] - this.cx, pts[i + 1] - this.cy);
    lx.closePath();
    lx.fill();
  }

  draw(g) {
    const { W, H, lum, out } = this;
    if (g.phase === 'summary' || g.phase === 'gameover' || g.phase === 'wait' || !this.base) {
      out.fill(BG);
      const lines = (g.phase === 'wait' ? 'CONNESSIONE...' : g.msg || '').split('\n');
      lines.forEach((l, i) => this.text(l, (W - textW(l, 2)) / 2, H / 2 - lines.length * 7 + i * 14, 2));
      this.ctx.putImageData(this.img, 0, 0);
      return;
    }
    const v = g.viewTarget();
    let cx = Math.round(v.x - W / 2), cy = Math.round(v.y - H / 2);
    if (g.shake > 0) {
      cx += Math.round((Math.random() - 0.5) * g.shake * 5);
      cy += Math.round((Math.random() - 0.5) * g.shake * 5);
    }
    this.cx = cx; this.cy = cy;

    const { PW, PH, base } = this;
    for (let y = 0; y < H; y++) {
      const wy = cy + y, row = y * W;
      if (wy < 0 || wy >= PH) { lum.fill(0, row, row + W); continue; }
      const brow = wy * PW;
      for (let x = 0; x < W; x++) {
        const wx = cx + x;
        lum[row + x] = (wx < 0 || wx >= PW) ? 0 : base[brow + wx];
      }
    }

    this.mask.fill(0);
    for (const p of g.players.values()) if (!p.alive) this.stamp(SPR.corpse, p.x, p.y);
    for (const it of g.items) if (it.state === 0) this.stamp(ITEM_SPR[SCRAP[it.type].s], it.x, it.y);
    for (const p of g.players.values()) {
      if (!p.alive) continue;
      const fr = p.moving ? ((Math.floor(p.anim / 5) & 1) ? SPR.pB : SPR.pA) : SPR.p0;
      this.stamp(fr, p.x, p.y, Math.cos(p.a) < 0);
      if (p.carry >= 0 && g.items[p.carry])
        this.stamp(ITEM_SPR[SCRAP[g.items[p.carry].type].s], p.x + Math.cos(p.a) * 5, p.y + Math.sin(p.a) * 4);
    }
    for (const m of g.monsters) this.stamp((Math.floor(m.anim * 10) & 1) ? SPR.mB : SPR.mA, m.x, m.y, Math.cos(m.a) < 0);

    // luci
    const lx = this.lx;
    lx.globalCompositeOperation = 'source-over';
    lx.fillStyle = '#000';
    lx.fillRect(0, 0, W, H);
    lx.globalCompositeOperation = 'lighter';
    const sc = this.map.shipCenter;
    if (!this.shipPts) this.shipPts = visPoly(this.map, sc.x, sc.y, 0, TAU, 78, 180);
    this.fillLight(this.shipPts, sc.x, sc.y, 78, 0.6, false);
    for (const p of g.players.values()) {
      if (!p.alive || Math.abs(p.x - v.x) > W || Math.abs(p.y - v.y) > H) continue;
      this.light(p.x, p.y, 0, TAU, 20, 28, 0.5, false);
      if (p.torch && p.bat > 0) {
        let a = 1, range = 110;
        if (p.bat < 15) { a = Math.random() < 0.12 ? 0.25 : 0.85; range = 80; }
        this.light(p.x, p.y, p.a - 0.5, 1, range, 44, a, true);
      }
    }
    const ld = lx.getImageData(0, 0, W, H).data;
    this.ld = ld;

    const me = g.me;
    const noise = g.fear * 0.16 + (me && !me.alive ? 0.2 : 0) + g.shake * 0.12;
    const mask = this.mask;
    for (let y = 0, i = 0; y < H; y++) {
      const by = (y & 3) << 2;
      for (let x = 0; x < W; x++, i++) {
        const mk = mask[i];
        if (mk) { out[i] = mk === 1 && ld[i << 2] > 34 ? FG : BG; continue; }
        let val = lum[i] * ld[i << 2] * (1 / 255);
        if (noise > 0) val += (Math.random() - 0.5) * noise;
        out[i] = val > BAYER[by | (x & 3)] ? FG : BG;
      }
    }

    this.overlay(g, v);
    this.hud(g);
    this.ctx.putImageData(this.img, 0, 0);
  }

  litAt(wx, wy) {
    const x = Math.round(wx - this.cx), y = Math.round(wy - this.cy);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return 0;
    return this.ld[(y * this.W + x) << 2] / 255;
  }

  px(sx, sy, c = FG) {
    if (sx >= 0 && sy >= 0 && sx < this.W && sy < this.H) this.out[sy * this.W + sx] = c;
  }

  text(s, x, y, sc = 1) { drawText(this.out, this.W, this.H, s, x, y, FG, sc, BG); }

  overlay(g, v) {
    // occhi dei mostri: si vedono anche al buio quando ti cercano
    for (const m of g.monsters) {
      const d = Math.hypot(m.x - v.x, m.y - v.y);
      if (!(m.st >= 1 && d < 85) && !(d < 30)) continue;
      const flip = Math.cos(m.a) < 0;
      const sp = SPR.mA, left = Math.round(m.x - sp.w / 2) - this.cx, top = Math.round(m.y - sp.h / 2 - 1) - this.cy;
      for (const [ex, ey] of EYES) this.px(left + (flip ? sp.w - 1 - ex : ex), top + ey);
    }
    // scanner
    if (g.scanT > 0 && g.me) {
      for (const it of g.items) {
        if (it.state !== 0 || Math.hypot(it.x - g.me.x, it.y - g.me.y) > 110) continue;
        const sx = Math.round(it.x - this.cx), sy = Math.round(it.y - this.cy) - 1;
        for (const [ax, ay] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          this.px(sx + ax * 5, sy + ay * 5); this.px(sx + ax * 4, sy + ay * 5); this.px(sx + ax * 5, sy + ay * 4);
        }
        const s = it.value + '$';
        this.text(s, sx - textW(s) / 2, sy - 12);
      }
    }
    // nomi dei compagni illuminati
    for (const p of g.players.values()) {
      if (p === g.me || !p.alive || this.litAt(p.x, p.y) < 0.25) continue;
      this.text(p.name, p.x - this.cx - textW(p.name) / 2, p.y - this.cy - 14);
    }
    for (const f of g.floats) this.text(f.text, f.x - this.cx - textW(f.text) / 2, f.y - this.cy);
  }

  bar(x, y, w, h, frac) {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) {
      const border = i === 0 || j === 0 || i === w - 1 || j === h - 1;
      const fill = i >= 2 && i < 2 + Math.round((w - 4) * frac) && j >= 2 && j < h - 2;
      this.px(x + i, y + j, border || fill ? FG : BG);
    }
  }

  hud(g) {
    const { W, H } = this;
    const me = g.me;
    this.text(`GIORNO ${g.day}/3`, 4, 4);
    this.text(`QUOTA ${g.total + g.gain}/${g.quota}$`, 4, 11);
    if (me) {
      this.text('TORCIA', 4, 18);
      this.bar(28, 18, 26, 5, me.bat / 100);
    }
    const ck = g.clockStr();
    this.text(ck, (W - textW(ck)) / 2, 4);
    if (me && me.alive && me.stam < g.STAM - 0.01) this.bar((W - 40) / 2, H - 14, 40, 4, me.stam / g.STAM);
    if (g.hint) this.text(g.hint, (W - textW(g.hint)) / 2, H - 24);
    if (g.phase === 'leaving' && g.msg) this.text(g.msg, (W - textW(g.msg, 2)) / 2, H / 2 - 30, 2);
    else if (g.bannerT > 0 && g.banner) this.text(g.banner, (W - textW(g.banner)) / 2, 30);
  }
}
