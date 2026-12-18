// n: nome, min/max: valore, w: peso (rallenta), s: sprite, f: frequenza di spawn
export const SCRAP = [
  { n: 'PAPERELLA', min: 8, max: 20, w: 0, s: 0, f: 5 },
  { n: 'TAZZA', min: 10, max: 24, w: 0.05, s: 1, f: 5 },
  { n: 'INGRANAGGIO', min: 18, max: 40, w: 0.15, s: 2, f: 4 },
  { n: 'BOTTIGLIONE', min: 22, max: 46, w: 0.25, s: 3, f: 4 },
  { n: 'RADIO', min: 28, max: 55, w: 0.2, s: 4, f: 3 },
  { n: 'LINGOTTO', min: 60, max: 110, w: 0.5, s: 5, f: 1 },
  { n: 'CLACSON', min: 20, max: 44, w: 0.1, s: 6, f: 3 },
  { n: 'BAMBOLA', min: 14, max: 34, w: 0.05, s: 7, f: 3 },
];

export const START_QUOTA = 200;
export const DAY_LEN = 420; // secondi reali per 08:00 -> 24:00
