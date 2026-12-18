// Chat vocale di prossimità su WebRTC (PeerJS, rete a maglia).
// - il volume cala con la distanza, la voce arriva dal lato giusto
// - dietro muri e porte chiuse è ovattata
// - i vivi non sentono i morti; i morti (spettatori) sentono tutti
// - col walkie acceso da entrambe le parti si sente ovunque, filtrata come una radio
import { audioCtx, audioOut } from './audio.js';
import { los } from './map.js';

const RANGE = 180;

export const voice = {
  peer: null, local: null, an: null, buf: null, muted: false, enabled: false, micOk: false,
  calls: new Map(), remotes: new Map(),

  onClip: null,

  // microfono (serve sia alla chat sia alle registrazioni per il mimo)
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
      this.recorder(ctx, src);
    } catch (e) {
      // niente microfono: ascolti comunque gli altri con uno stream muto
      this.local = ctx.createMediaStreamDestination().stream;
      this.micOk = false;
    }
  },

  async start(peer) {
    if (!peer || this.enabled) return;
    await this.initMic();
    this.peer = peer;
    peer.on('call', call => { call.answer(this.local); this.bind(call); });
    this.enabled = true;
  },

  // ritaglia le frasi dette (0.7-4 s) e le passa a onClip in mu-law 8 bit a 16 kHz
  recorder(ctx, src) {
    let allowed = true;
    try { allowed = localStorage.getItem('plc-mimic') !== '0'; } catch (_) { }
    if (!allowed || !ctx.createScriptProcessor) return;
    const sp = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain(); sink.gain.value = 0;
    src.connect(sp); sp.connect(sink); sink.connect(ctx.destination);
    const ratio = ctx.sampleRate / 16000, SR = 16000;
    let rec = null, silence = 0, pre = [], last = 0;
    sp.onaudioprocess = ev => {
      const inp = ev.inputBuffer.getChannelData(0);
      const n = Math.floor(inp.length / ratio), out = new Float32Array(n);
      let rms = 0;
      for (let i = 0; i < n; i++) {
        let acc = 0; const a = Math.floor(i * ratio), b = Math.floor((i + 1) * ratio);
        for (let k = a; k < b; k++) acc += inp[k];
        out[i] = acc / Math.max(1, b - a); rms += out[i] * out[i];
      }
      rms = Math.sqrt(rms / n);
      const talking = rms > 0.02 && !this.muted;
      const blk = n / SR;
      if (talking) {
        if (!rec) rec = pre.slice();
        rec.push(out); silence = 0;
      } else if (rec) {
        rec.push(out); silence += blk;
      }
      pre.push(out); while (pre.length > 2) pre.shift();
      if (rec) {
        const len = rec.reduce((s2, a) => s2 + a.length, 0) / SR;
        if (silence > 0.4 || len > 4) {
          const speech = len - silence;
          const now = performance.now();
          if (speech >= 0.7 && now - last > 8000 && this.onClip) {
            last = now;
            const total = Math.min(rec.reduce((s2, a) => s2 + a.length, 0), SR * 4);
            const pcm = new Float32Array(total); let o = 0;
            for (const a of rec) { const k = Math.min(a.length, total - o); pcm.set(a.subarray(0, k), o); o += k; if (o >= total) break; }
            this.onClip(muLaw(pcm), SR);
          }
          rec = null; silence = 0;
        }
      }
    };
    this.sp = sp;
  },

  connectTo(pids) {
    if (!this.enabled) return;
    for (const pid of pids) {
      if (!pid || this.calls.has(pid) || pid === this.peer.id) continue;
      try { const call = this.peer.call(pid, this.local); if (call) this.bind(call); } catch (_) { }
    }
  },

  bind(call) {
    this.calls.set(call.peer, call);
    call.on('stream', st => this.attach(call.peer, st));
    const bye = () => this.detach(call.peer);
    call.on('close', bye);
    call.on('error', bye);
  },

  attach(pid, stream) {
    const ctx = audioCtx();
    if (!ctx) return;
    this.detach(pid, true);
    // Chrome: lo stream remoto va anche agganciato a un elemento audio (muto) per farlo scorrere
    const el = new Audio(); el.srcObject = stream; el.muted = true; el.play().catch(() => { });
    const src = ctx.createMediaStreamSource(stream);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 60;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000;
    const g = ctx.createGain(); g.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const an = ctx.createAnalyser(); an.fftSize = 256;
    src.connect(hp); hp.connect(lp); lp.connect(g);
    if (pan) { g.connect(pan); pan.connect(audioOut()); } else g.connect(audioOut());
    src.connect(an);
    this.remotes.set(pid, { el, src, hp, lp, g, pan, an, buf: new Float32Array(an.fftSize), radio: false });
  },

  detach(pid, keepCall) {
    const r = this.remotes.get(pid);
    if (r) {
      try { r.src.disconnect(); r.g.disconnect(); r.el.srcObject = null; } catch (_) { }
      this.remotes.delete(pid);
    }
    if (!keepCall) this.calls.delete(pid);
  },

  level() {
    if (!this.an || this.muted) return 0;
    this.an.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    return Math.sqrt(s / this.buf.length);
  },

  speaking() { return this.level() > 0.025; },

  setMuted(m) {
    this.muted = m;
    if (this.local) this.local.getAudioTracks().forEach(t => { t.enabled = !m; });
  },

  update(game, idOf) {
    const ctx = audioCtx();
    if (!this.enabled || !ctx || !game.map) return;
    const me = game.me, L = game.viewTarget(), now = ctx.currentTime;
    for (const [pid, r] of this.remotes) {
      const p = game.players.get(idOf(pid));
      let vol = 0, muff = false, radio = false;
      if (p && me) {
        if (!me.alive) vol = p.alive ? Math.max(0.25, 1 - Math.hypot(p.x - L.x, p.y - L.y) / 300) : 0.9;
        else if (p.alive) {
          const d = Math.hypot(p.x - me.x, p.y - me.y);
          vol = d < RANGE ? Math.pow(1 - d / RANGE, 1.3) : 0;
          muff = vol > 0 && !los(game.map, me.x, me.y, p.x, p.y);
          if (muff) vol *= 0.5;
          if (p.walkie && me.walkie && game.hasTool(me, 'walkie') && vol < 0.8) { vol = 0.8; radio = true; muff = false; }
        }
      }
      r.g.gain.setTargetAtTime(vol * 1.4, now, 0.05);
      if (r.pan && p) r.pan.pan.setTargetAtTime(radio ? 0 : Math.max(-1, Math.min(1, (p.x - L.x) / 90)), now, 0.05);
      r.lp.frequency.setTargetAtTime(radio ? 2600 : muff ? 650 : 9000, now, 0.05);
      r.hp.frequency.setTargetAtTime(radio ? 500 : 60, now, 0.05);
      r.radio = radio;
    }
  },

  stop() {
    if (this.sp) { try { this.sp.disconnect(); } catch (_) { } this.sp = null; }
    for (const c of this.calls.values()) { try { c.close(); } catch (_) { } }
    for (const pid of [...this.remotes.keys()]) this.detach(pid);
    if (this.local) this.local.getTracks().forEach(t => t.stop());
    this.calls.clear(); this.enabled = false; this.local = null; this.an = null; this.peer = null;
  },
};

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
