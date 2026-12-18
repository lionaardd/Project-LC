// Sprite pixel art. Ogni sprite: { w, h, c: Uint32Array colori (0 = trasparente), m: Uint8Array
//   (1 = pixel, 2 = contorno automatico, 3 = pixel emissivo) }
export const rgb = (r, g, b) => ((0xff << 24) | (b << 16) | (g << 8) | r) >>> 0;
const OUT = rgb(8, 8, 10);

function S(rows, pal, emissive = '') {
  const h = rows.length + 2, w = Math.max(...rows.map(r => r.length)) + 2;
  const c = new Uint32Array(w * h), m = new Uint8Array(w * h);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || !pal[ch]) continue;
      const i = (y + 1) * w + x + 1;
      c[i] = pal[ch];
      m[i] = emissive.includes(ch) ? 3 : 1;
    }
  });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i]) continue;
    if ((x > 0 && m[i - 1] & 1) || (x < w - 1 && m[i + 1] & 1) || (y > 0 && m[i - w] & 1) || (y < h - 1 && m[i + w] & 1)) {
      c[i] = OUT; m[i] = 2;
    }
  }
  return { w, h, c, m };
}

const hex = s => rgb(parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16));
const P = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, hex(v)]));

// ---------- giocatore ----------
const BODY = {
  front: [
    '...oooo...',
    '..ohhooO..',
    '.ohvvvvvO.',
    '.ovVvvvvO.',
    '.ovvvvvvO.',
    '..oOOOOO..',
    '.ohhoooOO.',
    'ohhoooooOO',
    'ghhoooooOg',
    'g.hooooO.g',
    '..BBBBBB..',
  ],
  back: [
    '...oooo...',
    '..ohhooO..',
    '.ohhoooOO.',
    '.ohooooOO.',
    '.ooooooOO.',
    '..oOOOOO..',
    '.bbbbbbbB.',
    'obhbbbbbBO',
    'gbbbbbbbBg',
    'g.bbbbbB.g',
    '..BBBBBB..',
  ],
  side: [
    '...oooo...',
    '..ohhoooO.',
    '..ohovvvv.',
    '..ohovVvv.',
    '..ohovvvv.',
    '...oOOOO..',
    '..bbhoooO.',
    '.bbbhoooOO',
    '.bbbhooOg.',
    '.bbbhooOg.',
    '...BBBBB..',
  ],
};
const LEGS = {
  front: [
    ['..hoO.hoO.', '..hoO.hoO.', '..kkk.kkk.'],
    ['..hoO.hoO.', '..kkk.hoO.', '......kkk.'],
    ['..hoO.hoO.', '..hoO.kkk.', '..kkk.....'],
  ],
  side: [
    ['...hoOO...', '...hoOO...', '...kkkkk..'],
    ['..hoO.oO..', '.hoO...oO.', '.kkk...kkk'],
    ['...hoOO...', '...hoOO...', '...kkkkk..'],
  ],
};

export const SUITS = [
  ['d9772b', 'f0a25a', 'a04e1a'], // arancione
  ['3b7dd8', '7fb0f0', '24508f'], // blu
  ['4caf50', '8fdc8f', '2e6b31'], // verde
  ['b04fc8', 'd890e8', '6e2c80'], // viola
  ['d8c03b', 'f0e08a', '8f7a1f'], // giallo
  ['d84b4b', 'f08a8a', '8f2a2a'], // rosso
];

const suitCache = new Map();
export function playerSprites(suitIdx) {
  suitIdx = ((suitIdx % SUITS.length) + SUITS.length) % SUITS.length;
  if (suitCache.has(suitIdx)) return suitCache.get(suitIdx);
  const [o, h, O] = SUITS[suitIdx];
  const pal = P({ o, h, O, v: '1c2834', V: '6fa5c8', b: '6b6f73', B: '3d4044', g: '3a3a3a', k: '2a221e' });
  const set = {};
  for (const dir of ['front', 'back', 'side']) {
    const legs = LEGS[dir === 'side' ? 'side' : 'front'];
    set[dir] = legs.map(l => S([...BODY[dir], ...l], pal));
  }
  set.corpse = S([
    '...oooo.......',
    '..ovvvoohhoo..',
    '..ovVvoooooOkk',
    '...ooooOOOOOkk',
    '.rrrrrrrrrrr..',
    '...rrrrrr.....',
  ], { ...pal, r: hex('6e1414') });
  suitCache.set(suitIdx, set);
  return set;
}

// ---------- mostro ----------
const MPAL = P({ s: 'c4b8a4', S: '807062', d: '463430', e: 'ff2828', t: 'e8e0ce', m: '280808' });
export const MONSTER = [
  S([
    'd..............d',
    '.d....ssss....d.',
    '..d..sSSSSs..d..',
    '...dssSeSeSsd...',
    '....sSSSSSSs....',
    '..ddsSmtmtmSdd..',
    '.d..sSSmmmSSs.d.',
    'd...sSSSSSSs...d',
    '...dsSSSSSSsd...',
    '..d..sSddSs..d..',
    '.d....s..s....d.',
    'd.....d..d.....d',
  ], MPAL, 'e'),
  S([
    '.d............d.',
    'd.....ssss.....d',
    '.d...sSSSSs...d.',
    '..ddssSeSeSsdd..',
    '....sSSSSSSs....',
    '...dsSmtmtmSd...',
    '..d.sSSmmmSSs.d.',
    '.d..sSSSSSSs..d.',
    'd..dsSSSSSSsd..d',
    '...d.sSddSs.d...',
    '..d...s..s...d..',
    '.d....d..d....d.',
  ], MPAL, 'e'),
];

// ---------- oggetti ----------
export const ITEM_SPR = [
  S(['..yyy....', '.yyyky...', '.yyyyybb.', '..yyy....', '.yyyyyyy.', 'yyyyyyyYY', 'yyyyyyyYY', '.YYYYYYY.'],
    P({ y: 'f2d03b', Y: 'c9a227', b: 'f08a24', k: '111111' })),
  S(['.wwwwww..', '.wddddw..', '.wwwwwwww', '.rrrrrr.w', '.wwwwwwww', '.wwwwwW..', '.WWWWWW..'],
    P({ w: 'e8e8e0', W: 'b0b0a8', r: 'c0392b', d: '3c281e' })),
  S(['...h.g...', '.hhhggg..', '.hgGGGgg.', 'hhG...Ggg', '.gG...GG.', 'ggG...GGG', '.gGGGGGG.', '..ggGGG..', '...g.G...'],
    P({ g: '9aa0a6', G: '5f656b', h: 'd0d4d8' })),
  S(['...cc....', '...gg....', '...gG....', '..hggG...', '.hgggGG..', '.hllllG..', '.hllllG..', '.hgggGG..', '..GGGG...'],
    P({ c: 'c8c8c8', g: '3c8d4f', G: '24553a', h: '8fd19e', l: 'e1d7b4' })),
  S(['......a..', '.....a...', 'wwwwwwwww', 'wgggwyyyW', 'wgggwyyyW', 'wgggwkwkW', 'wgggwwwwW', 'WWWWWWWWW'],
    P({ w: '7a4b2a', W: '54321c', g: '3a2a20', y: 'e0c060', k: '1e1e1e', a: 'b4b4b4' })),
  S(['..hhhhh..', '.hhoooooO', 'hoooooooO', 'ooooooOOO', '.OOOOOOO.'],
    P({ o: 'e8b53a', h: 'ffe08a', O: 'a87b1a' })),
  S(['rr.......', 'rRb....hh', 'rRbbbbhbb', 'rRBbbbbbb', 'rRBBBbBbb', 'rr.....BB'],
    P({ b: 'c9a03a', B: '8c691e', h: 'f0d278', r: 'b8322a', R: '781e19' })),
  S(['..hhhhh..', '.hfffffh.', '.hfkfkfh.', '.hfffffh.', '..wFFFw..', '.dddddddD', 'dddwddddD', '.ddddddD.', '..f...F..'],
    P({ f: 'f0d9c8', F: 'c8aa96', h: '4a2a1a', k: '111111', d: '7a2a4a', D: '501932', w: 'e6e6e6' })),
];

// ---------- HUD ----------
const FL_ROWS = [
  '..........hhhh..',
  'BBBBBBBBBhhhhhhL',
  'bbbbbbbbbhbbbbhL',
  'bkbkbkbbbhbbbbhL',
  'bbbbbbbbbhbbbbhL',
  'BBBBBBBBBhhhhhhL',
  '..........hhhh..',
];
const FL_PAL = { b: '3c3e42', B: '232528', k: '18191b', h: '5a5f64' };
export const FLASH_ON = S(FL_ROWS, P({ ...FL_PAL, L: 'ffec96' }));
export const FLASH_OFF = S(FL_ROWS, P({ ...FL_PAL, L: '78786e' }));
export const SCANNER = S([
  '..a.........',
  '..a.........',
  '.bbbbbbbbbb.',
  '.bssssssssb.',
  '.bssssssssb.',
  '.bssssssssb.',
  '.bssssssssb.',
  '.bssssssssb.',
  '.bbbbbbbbbb.',
  '.bkbbbbbbkb.',
  '.bbbrrrrbbb.',
  '.bBBBBBBBBb.',
], P({ a: 'a0a0a0', b: '464a4e', B: '2a2d30', s: '0e1e16', k: '1a1a1a', r: '8a2020' }));
// display dello scanner (coordinate nello sprite, bordo incluso)
export const SCANNER_SCREEN = { x: 3, y: 4, w: 8, h: 5 };
export const HAND = S([
  '..w.w.w.',
  '..w.w.w.w',
  '.ww.w.w.w',
  'w.wwwwwww',
  'w.wwwwwww',
  '.wwwwwwww',
  '..wwwwww.',
  '...wwww..',
], P({ w: 'cfcfcf' }));

// ---------- attrezzi ----------
export const TOOL_SPR = {
  torch: S(['......hh', 'bbbbbbhL', 'bkbkbbhL', 'bbbbbbhL', '......hh'], P({ b: '3c3e42', k: '18191b', h: '5a5f64', L: 'ffec96' })),
  pro: S(['.......hhh', 'yyyyyyyhhL', 'ykykyyyhhL', 'yyyyyyyhhL', '.......hhh'], P({ y: 'c9a227', k: '5a4a10', h: '6a7078', L: 'fff6c8' })),
  walkie: S(['a....', 'a....', 'bbbbb', 'bgggb', 'bgggb', 'brbkb', 'bbbbb', 'bkbkb', 'bbbbb'], P({ a: '202020', b: '2c2c30', g: '3a6a4a', r: 'd03020', k: '111111' })),
  shovel: S(['......mm', '.....mmm', '....wmm.', '...w....', '..w.....', '.w......', 'hw......', 'hh......'], P({ m: '9aa0a6', w: '7a5030', h: '3a3a3a' })),
};

// ---------- altri mostri ----------
export const STATUE = [
  S(['..sss..', '.sSSSs.', '.sk.ks.', '.sSSSs.', '..sSs..', '.sssss.', 'sSsSsSs', '.sSSSs.', '..cSc..', '..c.c..', '.cc.cc.', 'ss...ss'],
    P({ s: 'd8d0c0', S: 'a8a090', k: '101010', c: '8a8a8a' })),
  S(['..sss..', '.sSSSs.', '.sk.ks.', '.sSSSs.', '..sSs..', 'ssssss.', '.sSsSsS', '.sSSSs.', '..cSc..', '..c.c..', '..c..cc', '.ss...s'],
    P({ s: 'd8d0c0', S: 'a8a090', k: '101010', c: '8a8a8a' })),
];
export const BLIND = [
  S(['....dddddd....', '..ddSSSSSSdd..', '.dSSSSSSSSSSd.', 'dSSnnSSSSnnSSd', 'dSSSSSSSSSSSSd', 'dSStttttttSSSd', '.dSSmmmmmmSSd.', '..ddSSSSSSdd..', '.d.d..dd..d.d.', 'd..d......d..d'],
    P({ d: '3a2c34', S: '6e5866', n: '1a1014', t: 'e6dcc8', m: '2a0810' })),
  S(['....dddddd....', '..ddSSSSSSdd..', '.dSSSSSSSSSSd.', 'dSSnnSSSSnnSSd', 'dSSSSSSSSSSSSd', 'dSStttttttSSSd', '.dSSmmmmmmSSd.', '..ddSSSSSSdd..', '..dd..dd..dd..', '.d..d....d..d.'],
    P({ d: '3a2c34', S: '6e5866', n: '1a1014', t: 'e6dcc8', m: '2a0810' })),
];
export const FLEA = [
  S(['k.k.k.k', '.kgggk.', 'kgGeGgk', '.kgggk.', 'k.k.k.k'], P({ k: '1a1a14', g: '6a7a30', G: '4a5a20', e: 'ff3030' }), 'e'),
  S(['.k.k.k.', 'kkgggkk', '.gGeGg.', 'kkgggkk', '.k.k.k.'], P({ k: '1a1a14', g: '6a7a30', G: '4a5a20', e: 'ff3030' }), 'e'),
];
// mina e torretta
export const MINE = S(['.ggg.', 'gGGGg', 'gG.Gg', 'gGGGg', '.ggg.'], P({ g: '5a5e64', G: '3a3e44' }));
export const TURRET = S(['.bbbbb.', 'bBBBBBb', 'bB.k.Bb', 'bBBBBBb', '.bbbbb.', '.b...b.'], P({ b: '7a7e84', B: '4a4e54', k: '101010' }));

// ---------- mostri v0.5 ----------
// Ombra: sagoma scura e frondosa con occhi rossi
export const SHADOW = [
  S(['..l.l.l..', '.lddddd..', 'ldddddddl', '.ddedded.', '.ddddddd.', 'lddddddl.', '.ddddddd.', '..ddddd..', '.ld.d.dl.', '..d...d..', '.dd...dd.', 'l.......l'],
    P({ d: '141c14', l: '1e2e1a', e: 'ff2020' }), 'e'),
  S(['.l.l.l.l.', '.lddddd..', '.dddddddl', '.ddedded.', 'lddddddd.', '.dddddddl', '.ddddddd.', '..ddddd..', '..d.d.d..', '.d.....d.', 'dd.....dd', '.........'],
    P({ d: '141c14', l: '1e2e1a', e: 'ff2020' }), 'e'),
];
// Raccattatore: insetto giallo con ali
export const HOARDER = [
  S(['.a.....a.', '..a...a..', '..yyyyy..', '.yYkyk Yy.'.replace(' ', ''), 'wwyyyyyww', 'wwyYyYyww', '.wyyyyyw.', '..yYyYy..', '.k.k.k.k.'],
    P({ y: 'd8b020', Y: '8a6a10', k: '1a1a10', w: 'c8d8e0', a: '303020' })),
  S(['a.......a', '.a.....a.', '..yyyyy..', '.yYkykYy.', '.wyyyyyw.', 'wwyYyYyww', 'wwyyyyyww', '..yYyYy..', 'k.k.k.k.k'],
    P({ y: 'd8b020', Y: '8a6a10', k: '1a1a10', w: 'c8d8e0', a: '303020' })),
];
// Giullare: scatola a molla (chiusa) e aperta
const JPAL = P({ r: 'c02828', y: 'e8c030', k: '1a1a1a', g: 'a0a0a0', w: 'e8e0d0', s: 'd8c8b8', S: '8a7a6a', t: 'f0f0e0', m: '300808', e: 'ff2020' });
export const JESTER_BOX = S(['.rryyrryy.', 'ryyrryyrrg', 'yrryyrryyg', 'ryyrryyrrg', 'yrryyrryyk', 'ryyrryyrr.', 'yrryyrryy.', 'kkkkkkkkk.'], JPAL);
export const JESTER_OPEN = [
  S(['...sss...', '..sSeSs..', '..ssmss..', '..stttsk.', '...sss...', '....w....', '...w.w...', '....w....', '...w.w...', '....w....', 'rryyrryyr', 'yrryyrryy', 'ryyrryyrr', 'yrryyrryy', 'kkkkkkkkk'], JPAL, 'e'),
  S(['...sss...', '..sSeSs..', '..ssmss..', '..stttsk.', '...sss...', '...w.....', '....w....', '...w.....', '....w....', '...w.....', 'rryyrryyr', 'yrryyrryy', 'ryyrryyrr', 'yrryyrryy', 'kkkkkkkkk'], JPAL, 'e'),
];
// Timido: figura pallida, altissima e magra
export const SHY = [
  S(['..ppp..', '.pPPPp.', '.pkPkp.', '.pPmPp.', '..pPp..', '.ppppp.', 'p.ppp.p', 'p.ppp.p', 'p.ppp.p', 'p.ppp.p', 'p.p.p.p', '..p.p..', '..p.p..', '..p.p..', '.pp.pp.'],
    P({ p: 'e8e4dc', P: 'b8b0a8', k: '0a0a0a', m: '2a0a0a' })),
  S(['..ppp..', '.pPPPp.', '.pkPkp.', '.pPmPp.', '..pPp..', '.ppppp.', 'p.ppp.p', 'p.ppp..', 'p.ppp..', '..ppp.p', '..p.p..', '..p..p.', '..p..p.', '.p...p.', 'pp...pp'],
    P({ p: 'e8e4dc', P: 'b8b0a8', k: '0a0a0a', m: '2a0a0a' })),
];
