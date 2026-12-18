import { T, MW, WALL, tileAt, solidT } from './map.js';

// DDA sulla griglia: distanza al primo muro lungo (dx,dy)
export function castRay(m, ox, oy, dx, dy, maxD) {
  let mx = Math.floor(ox / T), my = Math.floor(oy / T);
  if (Math.abs(dx) < 1e-9) dx = 1e-9;
  if (Math.abs(dy) < 1e-9) dy = 1e-9;
  const ddx = Math.abs(T / dx), ddy = Math.abs(T / dy);
  let stepX, stepY, sdx, sdy;
  if (dx < 0) { stepX = -1; sdx = (ox - mx * T) / -dx; } else { stepX = 1; sdx = ((mx + 1) * T - ox) / dx; }
  if (dy < 0) { stepY = -1; sdy = (oy - my * T) / -dy; } else { stepY = 1; sdy = ((my + 1) * T - oy) / dy; }
  for (let k = 0; k < 256; k++) {
    let d;
    if (sdx < sdy) { d = sdx; sdx += ddx; mx += stepX; } else { d = sdy; sdy += ddy; my += stepY; }
    if (d >= maxD) return maxD;
    if (solidT(tileAt(m, mx, my))) return d;
    const di = m.doorAt[my * MW + mx];
    if (di >= 0 && m.doors[di].open < 0.5) return d + T / 2;
  }
  return maxD;
}

// poligono di visibilità (coordinate mondo). pen = quanti px la luce entra nei muri
export function visPoly(m, ox, oy, a0, span, range, rays, pen = 3) {
  const pts = new Float32Array((rays + 1) * 2);
  for (let i = 0; i <= rays; i++) {
    const a = a0 + span * i / rays, dx = Math.cos(a), dy = Math.sin(a);
    const d = Math.min(range, castRay(m, ox, oy, dx, dy, range) + pen);
    pts[i * 2] = ox + dx * d;
    pts[i * 2 + 1] = oy + dy * d;
  }
  return pts;
}
