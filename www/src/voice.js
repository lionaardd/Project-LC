// Chat vocale di prossimità.
// La voce viaggia sullo stesso relay dei dati di gioco (niente collegamento diretto tra telefoni,
// che in 4G/5G viene spesso bloccato): pacchetti da ~85 ms, IMA ADPCM 4 bit a 12 kHz (~6 KB/s
// solo mentre parli). Ogni pacchetto si decodifica da solo, quindi se uno si perde non rovina i successivi.
// - il volume cala con la distanza, la voce arriva dal lato giusto
// - dietro muri e porte chiuse è ovattata
// - i vivi non sentono i morti; i morti (spettatori) sentono tutti
// - col walkie acceso da entrambe le parti si sente ovunque, filtrata come una radio
import { audioCtx, audioOut } from './audio.js';
import { los } from './map.js';

const RANGE = 180, VSR = 12000, CSR = 16000;

export const voice = {
  local: null, an: null, buf: null, muted: false, enabled: false, micOk: false,
  remotes: new Map(),
  onClip: null,   // frase registrata per il mimo
  onFrame: null,  // pacchetto voce da spedire

  // microfono: serve alla chat e alle registrazioni per il mimo
  async initMic() {
    const ctx = audioCtx();
    if (!ctx || this.local) return;
    try {
      this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.micOk = true;
      const src = ctx.createMediaStreamSource(this.local);
      this.an = ctx.createAnalyser(); this.an.fftSize = 512;
      src.connect(this.an);
      this.buf = new Float32Array(this.an.fftSize);
      this.capture(ctx, src);
    } catch (e) {
      this.micOk = false;
    }
  },

  async start() {
    if (this.enabled) return;
    this.enabled = true;
    await this.initMic();
  },

  capture(ctx, src) {
    if (!ctx.createScriptProcessor) return;
    let mimicOk = true;
    try { mimicOk = localStorage.getItem('plc-mimic') !== '0'; } catch (_) { }
    const sp = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain(); sink.gain.value = 0;
    src.connect(sp); sp.connect(sink); sink.connect(ctx.destination);
    const down = (inp, sr) => {
      const ratio = ctx.sampleRate / sr, n = Math.floor(inp.length / ratio), out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let acc = 0; const a = Math.floor(i * ratio), b = Math.floor((i + 1) * ratio);
        for (let k = a; k < b; k++) acc += inp[k];
        out[i] = acc / Math.max(1, b - a);
      }
      return out;
    };
    // stato del ritaglio frasi per il mimo
    let rec = null, silence = 0, pre = [], last = 0, hang = 0, vseq = 0;
    sp.onaudioprocess = ev => {
      const inp = ev.inputBuffer.getChannelData(0);
      let rms = 0;
      for (let i = 0; i < inp.length; i += 4) rms += inp[i] * inp[i];
      rms = Math.sqrt(rms / (inp.length / 4));
      const talking = rms > 0.018 && !this.muted;
      const blk = inp.length / ctx.sampleRate;

      // ---- chat: spedisce solo mentre parli (+ coda di 0.35 s) ----
      hang = talking ? 0.35 : Math.max(0, hang - blk);
      if ((talking || hang > 0) && !this.muted && this.onFrame) {
        const pcm = down(inp, VSR);
        const e = adpcmEncode(pcm);
        this.onFrame({ n: vseq++, p: e.p, i: e.i, d: e.data.buffer, l: pcm.length });
      }

      // ---- frasi per il mimo (0.7-4 s, mu-law 16 kHz) ----
      if (!mimicOk || !this.onClip) return;
      const out = down(inp, CSR);
      if (talking) { if (!rec) rec = pre.slice(); rec.push(out); silence = 0; }
      else if (rec) { rec.push(out); silence += blk; }
      pre.push(out); while (pre.length > 2) pre.shift();
      if (rec) {
        const tot = rec.reduce((s2, a) => s2 + a.length, 0), len = tot / CSR;
        if (silence > 0.4 || len > 4) {
          const now = performance.now();
          if (len - silence >= 0.7 && now - last > 8000) {
            last = now;
            const total = Math.min(tot, CSR * 4), pcm = new Float32Array(total);
            let o = 0;
            for (const a of rec) { const k = Math.min(a.length, total - o); pcm.set(a.subarray(0, k), o); o += k; if (o >= total) break; }
            this.onClip(muLaw(pcm), CSR);
          }
          rec = null; silence = 0;
        }
      }
    };
    this.sp = sp;
  },

  remote(id) {
    let r = this.remotes.get(id);
    if (r) return r;
    const ctx = audioCtx();
    const input = ctx.createGain();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 80;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5500;
    const g = ctx.createGain(); g.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    input.connect(hp); hp.connect(lp); lp.connect(g);
    if (pan) { g.connect(pan); pan.connect(audioOut()); } else g.connect(audioOut());
    r = { input, hp, lp, g, pan, next: 0, lastN: -1, talkT: 0 };
    this.remotes.set(id, r);
    return r;
  },

  // pacchetto voce ricevuto da un altro giocatore
  receive(id, f) {
    const ctx = audioCtx();
    if (!ctx || !this.enabled || !f || !f.d) return;
    const r = this.remote(id);
    if (f.n <= r.lastN && r.lastN - f.n < 1000) return; // duplicato o vecchio
    r.lastN = f.n;
    const pcm = adpcmDecode(new Uint8Array(f.d), f.p, f.i, f.l);
    const b = ctx.createBuffer(1, pcm.length, VSR);
    b.getChannelData(0).set(pcm);
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(r.input);
    const now = ctx.currentTime;
    // piccolo buffer anti-scatti; se siamo troppo indietro si riallinea
    if (r.next < now + 0.05 || r.next > now + 0.6) r.next = now + 0.12;
    s.start(r.next);
    r.next += b.duration;
    r.talkT = performance.now() + 300;
  },

  talking(id) { const r = this.remotes.get(id); return !!r && r.talkT > performance.now(); },

  level() {
    if (!this.an || this.muted) return 0;
    this.an.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    return Math.sqrt(s / this.buf.length);
  },

  speaking() { return this.level() > 0.022; },

  setMuted(m) { this.muted = m; },

  update(game) {
    const ctx = audioCtx();
    if (!this.enabled || !ctx || !game.map) return;
    const me = game.me, L = game.viewTarget(), now = ctx.currentTime;
    for (const [id, r] of this.remotes) {
      const p = game.players.get(id);
      let vol = 0, muff = false, radio = false;
      if (p && me) {
        if (!me.alive) vol = p.alive ? Math.max(0.25, 1 - Math.hypot(p.x - L.x, p.y - L.y) / 300) : 0.9;
        else if (p.alive) {
          const d = Math.hypot(p.x - me.x, p.y - me.y);
          vol = d < RANGE ? Math.pow(1 - d / RANGE, 1.2) : 0;
          muff = vol > 0 && !los(game.map, me.x, me.y, p.x, p.y);
          if (muff) vol *= 0.5;
          if (p.walkie && me.walkie && game.hasTool(me, 'walkie') && vol < 0.8) { vol = 0.8; radio = true; muff = false; }
        }
      }
      r.g.gain.setTargetAtTime(vol * 1.6, now, 0.05);
      if (r.pan && p) r.pan.pan.setTargetAtTime(radio ? 0 : Math.max(-1, Math.min(1, (p.x - L.x) / 90)), now, 0.05);
      r.lp.frequency.setTargetAtTime(radio ? 2600 : muff ? 650 : 5500, now, 0.05);
      r.hp.frequency.setTargetAtTime(radio ? 500 : 80, now, 0.05);
    }
  },

  stop() {
    if (this.sp) { try { this.sp.disconnect(); this.sp.onaudioprocess = null; } catch (_) { } this.sp = null; }
    for (const r of this.remotes.values()) { try { r.g.disconnect(); } catch (_) { } }
    this.remotes.clear();
    if (this.local) this.local.getTracks().forEach(t => t.stop());
    this.enabled = false; this.local = null; this.an = null; this.onFrame = null;
  },
};

// ---------- IMA ADPCM ----------
const STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
  130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282,
  1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
  10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const IDX = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];
let encP = 0, encI = 0; // lo stato continua tra pacchetti (ma viene spedito con ognuno)

function adpcmEncode(pcm) {
  const p0 = encP, i0 = encI, data = new Uint8Array(Math.ceil(pcm.length / 2));
  let pred = encP, idx = encI;
  for (let k = 0; k < pcm.length; k++) {
    const s = Math.max(-32768, Math.min(32767, Math.round(pcm[k] * 32767)));
    let step = STEP[idx], diff = s - pred, code = 0;
    if (diff < 0) { code = 8; diff = -diff; }
    let dq = step >> 3;
    if (diff >= step) { code |= 4; diff -= step; dq += step; }
    step >>= 1; if (diff >= step) { code |= 2; diff -= step; dq += step; }
    step >>= 1; if (diff >= step) { code |= 1; dq += step; }
    pred = code & 8 ? pred - dq : pred + dq;
    pred = Math.max(-32768, Math.min(32767, pred));
    idx = Math.max(0, Math.min(88, idx + IDX[code]));
    if (k & 1) data[k >> 1] |= code << 4; else data[k >> 1] = code;
  }
  encP = pred; encI = idx;
  return { p: p0, i: i0, data };
}

function adpcmDecode(data, pred, idx, n) {
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const code = k & 1 ? data[k >> 1] >> 4 : data[k >> 1] & 15;
    const step = STEP[idx];
    let dq = step >> 3;
    if (code & 4) dq += step;
    if (code & 2) dq += step >> 1;
    if (code & 1) dq += step >> 2;
    pred = code & 8 ? pred - dq : pred + dq;
    pred = Math.max(-32768, Math.min(32767, pred));
    idx = Math.max(0, Math.min(88, idx + IDX[code]));
    out[k] = pred / 32768;
  }
  return out;
}

function muLaw(pcm) {
  const out = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    let x = Math.max(-1, Math.min(1, pcm[i] * 1.5)) * 32635, sign = 0;
    if (x < 0) { x = -x; sign = 0x80; }
    x += 0x84;
    let exp = 7;
    for (let m = 0x4000; (x & m) === 0 && exp > 0; m >>= 1) exp--;
    const man = (x >> (exp + 3)) & 15;
    out[i] = ~(sign | (exp << 4) | man) & 0xff;
  }
  return out;
}
