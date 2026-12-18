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

  async start(peer) {
    const ctx = audioCtx();
    if (!ctx || !peer || this.enabled) return;
    this.peer = peer;
    try {
      this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.micOk = true;
      const src = ctx.createMediaStreamSource(this.local);
      this.an = ctx.createAnalyser(); this.an.fftSize = 512;
      src.connect(this.an);
      this.buf = new Float32Array(this.an.fftSize);
    } catch (e) {
      // niente microfono: ascolti comunque gli altri con uno stream muto
      this.local = ctx.createMediaStreamDestination().stream;
      this.micOk = false;
    }
    peer.on('call', call => { call.answer(this.local); this.bind(call); });
    this.enabled = true;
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
    for (const c of this.calls.values()) { try { c.close(); } catch (_) { } }
    for (const pid of [...this.remotes.keys()]) this.detach(pid);
    if (this.local) this.local.getTracks().forEach(t => t.stop());
    this.calls.clear(); this.enabled = false; this.local = null; this.an = null; this.peer = null;
  },
};
