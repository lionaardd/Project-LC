// Tutto l'audio è sintetizzato con WebAudio: nessun file da caricare.
let ctx = null, out = null, noiseBuf = null, amb = null;
const samples = {};
const SAMPLE_NAMES = ['scare', 'grab', 'hit', 'descent'];

const clampP = p => Math.max(-1, Math.min(1, p || 0));

function dest(p) {
  if (p && ctx.createStereoPanner) {
    const n = ctx.createStereoPanner();
    n.pan.value = clampP(p);
    n.connect(out);
    return n;
  }
  return out;
}

function env(g, t, a, peak, d) {
  peak = Math.max(0.0002, peak);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function noise(t, dur, v, p, type, f, q = 1, a = 0.003) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter();
  fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const g = ctx.createGain();
  env(g, t, a, v, dur);
  s.connect(fl); fl.connect(g); g.connect(dest(p));
  s.start(t, Math.random() * 1.5, dur + a + 0.05);
  return fl;
}

function tone(t, type, f1, f2, dur, v, p, a = 0.004) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f1, t);
  if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain();
  env(g, t, a, v, dur);
  o.connect(g); g.connect(dest(p));
  o.start(t); o.stop(t + a + dur + 0.05);
  return o;
}

export const audio = {
  init() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        const comp = ctx.createDynamicsCompressor();
        out = ctx.createGain();
        out.gain.value = 0.9;
        out.connect(comp); comp.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state !== 'running') ctx.resume();
      this.loadSamples();
    } catch (e) { /* niente audio */ }
  },

  loadSamples() {
    if (this._loading) return;
    this._loading = true;
    for (const n of SAMPLE_NAMES) {
      fetch(`sfx/${n}.mp3`).then(r => r.arrayBuffer())
        .then(b => new Promise((ok, ko) => ctx.decodeAudioData(b, ok, ko)))
        .then(buf => { samples[n] = buf; })
        .catch(() => { });
    }
  },

  // riproduce un campione pre-renderizzato; ritorna la sorgente (per poterla fermare)
  play(name, v = 1, p = 0, rate = 1, offset = 0) {
    if (!ctx || !samples[name]) return null;
    const s = ctx.createBufferSource();
    s.buffer = samples[name];
    s.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = v;
    s.connect(g); g.connect(dest(p));
    s.start(0, offset);
    return { stop: (fade = 0.3) => { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, fade / 3); try { s.stop(t + fade); } catch (_) { } } };
  },

  has(name) { return !!samples[name]; },
  get ok() { return !!ctx; },

  ambientStart() {
    if (!ctx || amb) return;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 3);
    g.connect(out);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 150; lp.Q.value = 3; lp.connect(g);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 41.2;
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 41.55;
    const og = ctx.createGain(); og.gain.value = 0.05;
    o1.connect(og); o2.connect(og); og.connect(lp);
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.8;
    const ng = ctx.createGain(); ng.gain.value = 0.018;
    n.connect(bp); bp.connect(ng); ng.connect(g);
    const l1 = ctx.createOscillator(); l1.frequency.value = 0.07;
    const l1g = ctx.createGain(); l1g.gain.value = 0.014; l1.connect(l1g); l1g.connect(ng.gain);
    const l2 = ctx.createOscillator(); l2.frequency.value = 0.045;
    const l2g = ctx.createGain(); l2g.gain.value = 45; l2.connect(l2g); l2g.connect(lp.frequency);
    const nodes = [o1, o2, n, l1, l2];
    nodes.forEach(s => s.start());
    amb = { g, nodes, timer: null };
    const loop = () => {
      if (!amb) return;
      this.groan();
      amb.timer = setTimeout(loop, 14000 + Math.random() * 26000);
    };
    amb.timer = setTimeout(loop, 9000);
  },

  ambientStop() {
    if (!amb) return;
    const a = amb; amb = null;
    clearTimeout(a.timer);
    const t = ctx.currentTime;
    a.g.gain.cancelScheduledValues(t);
    a.g.gain.setValueAtTime(a.g.gain.value, t);
    a.g.gain.linearRampToValueAtTime(0, t + 0.5);
    setTimeout(() => a.nodes.forEach(s => { try { s.stop(); } catch (e) { } }), 700);
  },

  // lamento metallico lontano
  groan() {
    if (!ctx) return;
    const t = ctx.currentTime, p = Math.random() * 2 - 1;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(72, t); o.frequency.exponentialRampToValueAtTime(48, t + 3.2);
    const vib = ctx.createOscillator(); vib.frequency.value = 5.5;
    const vg = ctx.createGain(); vg.gain.value = 3; vib.connect(vg); vg.connect(o.frequency);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 220; bp.Q.value = 7;
    const g = ctx.createGain(); env(g, t, 0.8, 0.09, 2.6);
    o.connect(bp); bp.connect(g); g.connect(dest(p));
    o.start(t); vib.start(t); o.stop(t + 3.6); vib.stop(t + 3.6);
  },

  step(v, p) { if (ctx) noise(ctx.currentTime, 0.07, v, p, 'bandpass', 500 + Math.random() * 500, 1.2); },

  skitter(v, p, fast) {
    if (!ctx) return;
    const t = ctx.currentTime, n = fast ? 5 : 3 + Math.floor(Math.random() * 2);
    for (let k = 0; k < n; k++) {
      const tt = t + k * (0.025 + Math.random() * 0.02);
      tone(tt, 'square', 2200 + Math.random() * 1400, 1800, 0.008, v * 0.35, p, 0.001);
      noise(tt, 0.012, v * 0.5, p, 'highpass', 2500, 0.7, 0.001);
    }
  },

  growl(v, p) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
    const g = ctx.createGain(); env(g, t, 0.15, v, 0.9);
    const trem = ctx.createOscillator(); trem.frequency.value = 9;
    const tg = ctx.createGain(); tg.gain.value = v * 0.6; trem.connect(tg); tg.connect(g.gain);
    lp.connect(g); g.connect(dest(p));
    for (const f of [58, 61.5]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(lp); o.start(t); o.stop(t + 1.2);
    }
    trem.start(t); trem.stop(t + 1.2);
  },

  screech(v, p) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 'sawtooth', 1100, 260, 0.45, v * 0.5, p, 0.01);
    tone(t + 0.02, 'square', 1500, 400, 0.35, v * 0.2, p, 0.01);
    noise(t, 0.4, v * 0.6, p, 'bandpass', 2000, 2, 0.01);
  },

  heartbeat(v) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 'sine', 62, 38, 0.14, v, 0, 0.005);
    tone(t + 0.17, 'sine', 58, 36, 0.16, v * 0.7, 0, 0.005);
  },

  pickup(v = 0.14, p = 0) { if (ctx) tone(ctx.currentTime, 'square', 520, 820, 0.09, v, p); },

  deposit(v = 0.16) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 'triangle', 660, 660, 0.08, v, 0);
    tone(t + 0.09, 'triangle', 990, 990, 0.16, v, 0);
  },

  clang(v, p) {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [f, k] of [[523, 1], [1240, 0.6], [1870, 0.4]]) tone(t, 'sine', f, f * 0.98, 0.45, v * k * 0.4, p, 0.002);
    noise(t, 0.05, v * 0.5, p, 'highpass', 1500);
  },

  torch() { if (ctx) noise(ctx.currentTime, 0.015, 0.14, 0, 'highpass', 3000, 0.7, 0.001); },

  scan() {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 'sine', 300, 1600, 0.3, 0.07, 0);
    tone(t + 0.15, 'sine', 300, 1600, 0.3, 0.03, 0);
  },

  horn() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; lp.connect(out);
    const g = ctx.createGain(); env(g, t, 0.3, 0.2, 2.4); g.connect(lp);
    for (const f of [98, 147]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(g); o.start(t); o.stop(t + 3);
    }
  },

  death(v) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const fl = noise(t, 1.1, v * 0.8, 0, 'lowpass', 4000, 1, 0.01);
    fl.frequency.exponentialRampToValueAtTime(150, t + 1.1);
    tone(t, 'sawtooth', 300, 40, 1, v * 0.4, 0, 0.01);
  },

  // scanner: discesa sub, cluster dissonante con battimenti, eco che si spegne
  scanEerie() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const dl = ctx.createDelay(1); dl.delayTime.value = 0.23;
    const fb = ctx.createGain(); fb.gain.value = 0.45;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    dl.connect(fb); fb.connect(lp); lp.connect(dl);
    const wet = ctx.createGain(); wet.gain.value = 0.6; dl.connect(wet); wet.connect(out);
    const bus = ctx.createGain(); bus.connect(out); bus.connect(dl);
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(90, t); sub.frequency.exponentialRampToValueAtTime(32, t + 1.4);
    const sg = ctx.createGain(); env(sg, t, 0.02, 0.35, 1.4); sub.connect(sg); sg.connect(bus);
    sub.start(t); sub.stop(t + 1.6);
    const trem = ctx.createOscillator(); trem.frequency.value = 7;
    const tg = ctx.createGain(); tg.gain.value = 0.02; trem.connect(tg);
    for (const f of [1318, 1396, 1479, 987]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f * 1.06, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.6);
      const g = ctx.createGain(); env(g, t, 0.15, 0.03, 1.6); tg.connect(g.gain);
      o.connect(g); g.connect(bus); o.start(t); o.stop(t + 2);
    }
    trem.start(t); trem.stop(t + 2);
    const fl = noise(t, 0.9, 0.12, 0, 'bandpass', 400, 3, 0.4);
    fl.frequency.exponentialRampToValueAtTime(5000, t + 1.2);
    setTimeout(() => { try { bus.disconnect(); dl.disconnect(); fb.disconnect(); } catch (_) { } }, 5000);
  },

  ping(v = 0.05) { if (ctx) tone(ctx.currentTime, 'sine', 1760, 1700, 0.12, v, 0, 0.002); },

  // jumpscare: urlo distorto + boato + rumore
  jumpscare() {
    if (!ctx) return;
    if (this.play('scare', 1.0)) return;
    const t = ctx.currentTime;
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 12); }
    ws.curve = curve;
    const g = ctx.createGain(); env(g, t, 0.005, 0.7, 1.5);
    ws.connect(g); g.connect(out);
    for (const [f1, f2, ty] of [[1400, 300, 'sawtooth'], [1460, 290, 'square'], [720, 160, 'sawtooth'], [2100, 600, 'sawtooth']]) {
      const o = ctx.createOscillator(); o.type = ty;
      o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + 1.3);
      const vib = ctx.createOscillator(); vib.frequency.value = 23;
      const vg = ctx.createGain(); vg.gain.value = f1 * 0.04; vib.connect(vg); vg.connect(o.frequency);
      const og = ctx.createGain(); og.gain.value = 0.25;
      o.connect(og); og.connect(ws); o.start(t); vib.start(t); o.stop(t + 1.6); vib.stop(t + 1.6);
    }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const sg = ctx.createGain(); env(sg, t, 0.003, 0.5, 1.2);
    s.connect(sg); sg.connect(ws); s.start(t, 0, 1.4);
    tone(t, 'sine', 70, 28, 1.2, 0.9, 0, 0.003);
  },

  hit(v = 0.8, p = 0) { if (!this.play('hit', v, p, 0.9 + Math.random() * 0.2)) this.death(v * 0.5); },
  grab(v = 0.8, p = 0) { if (!this.play('grab', v, p, 0.92 + Math.random() * 0.16)) this.screech(v, p); },

  // porta a spinta: cigolio + battuta
  doorPush(v, p) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(180 + Math.random() * 80, t); o.frequency.linearRampToValueAtTime(320 + Math.random() * 120, t + 0.35);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 9;
    const g = ctx.createGain(); env(g, t, 0.03, v * 0.25, 0.35);
    const am = ctx.createOscillator(); am.frequency.value = 38; const ag = ctx.createGain(); ag.gain.value = v * 0.12;
    am.connect(ag); ag.connect(g.gain);
    o.connect(f); f.connect(g); g.connect(dest(p));
    o.start(t); am.start(t); o.stop(t + 0.45); am.stop(t + 0.45);
  },
  doorSlam(v, p) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 'sine', 110, 50, 0.18, v * 0.6, p, 0.002);
    noise(t, 0.08, v * 0.4, p, 'lowpass', 900, 1, 0.001);
  },
  // porta blindata: servo + sfiato + colpo
  doorSlide(v, p) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(140, t); o.frequency.linearRampToValueAtTime(220, t + 0.5);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = ctx.createGain(); env(g, t, 0.05, v * 0.12, 0.5);
    o.connect(f); f.connect(g); g.connect(dest(p)); o.start(t); o.stop(t + 0.6);
    noise(t, 0.35, v * 0.25, p, 'highpass', 3000, 0.7, 0.01);
    setTimeout(() => this.doorSlam(v * 0.9, p), 520);
  },
  button(v = 0.15) { if (ctx) { tone(ctx.currentTime, 'square', 1200, 1200, 0.03, v, 0); tone(ctx.currentTime + 0.05, 'square', 900, 900, 0.04, v, 0); } },
  struggle(v = 0.2) { if (ctx) noise(ctx.currentTime, 0.06, v, (Math.random() - 0.5), 'bandpass', 300 + Math.random() * 400, 2); },

  radio(on) { if (!ctx) return; const t = ctx.currentTime; noise(t, on ? 0.25 : 0.1, 0.15, 0, 'bandpass', 1800, 1.5, 0.005); tone(t, 'square', on ? 1400 : 900, on ? 1400 : 900, 0.05, 0.05, 0); },
  swing(v = 0.4) { if (ctx) { const f = noise(ctx.currentTime, 0.18, v * 0.5, 0, 'bandpass', 600, 1.2, 0.02); f.frequency.exponentialRampToValueAtTime(2500, ctx.currentTime + 0.18); } },
  thud(v = 0.6, p = 0) { if (!ctx) return; const t = ctx.currentTime; tone(t, 'sine', 130, 45, 0.16, v * 0.8, p, 0.002); noise(t, 0.06, v * 0.5, p, 'lowpass', 700, 1, 0.001); },
  creak(v = 0.5, p = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t); o.frequency.linearRampToValueAtTime(140, t + 0.5);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 12;
    const g = ctx.createGain(); env(g, t, 0.02, v * 0.3, 0.5);
    const am = ctx.createOscillator(); am.frequency.value = 23; const ag = ctx.createGain(); ag.gain.value = v * 0.2; am.connect(ag); ag.connect(g.gain);
    o.connect(f); f.connect(g); g.connect(dest(p)); o.start(t); am.start(t); o.stop(t + 0.6); am.stop(t + 0.6);
  },
  statueStep(v, p) { if (ctx) { const t = ctx.currentTime; tone(t, 'triangle', 220 + Math.random() * 60, 180, 0.05, v * 0.4, p, 0.001); noise(t, 0.03, v * 0.3, p, 'highpass', 2000, 1, 0.001); } },
  sniff(v, p, fast) { if (!ctx) return; const t = ctx.currentTime; for (let k = 0; k < (fast ? 2 : 3); k++) noise(t + k * 0.12, 0.08, v * 0.6, p, 'bandpass', 1200 + Math.random() * 600, 3, 0.02); if (fast) tone(t, 'sawtooth', 70, 55, 0.3, v * 0.3, p, 0.05); },
  mineClick(v = 0.5) { if (ctx) { const t = ctx.currentTime; tone(t, 'square', 2400, 2400, 0.02, v * 0.3, 0, 0.001); tone(t + 0.08, 'square', 3000, 3000, 0.02, v * 0.3, 0, 0.001); } },
  boom(v = 1) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 'sine', 80, 25, 1.4, v, 0, 0.003);
    const f = noise(t, 1.2, v * 0.9, 0, 'lowpass', 2500, 0.7, 0.002); f.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    noise(t, 0.08, v * 0.6, 0, 'highpass', 1500, 0.7, 0.001);
  },
  tbeep(v = 0.5) { if (ctx) { const t = ctx.currentTime; for (let k = 0; k < 3; k++) tone(t + k * 0.12, 'square', 1700, 1700, 0.05, v * 0.25, 0, 0.002); } },
  shot(v, p) { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.05, v * 0.6, p, 'bandpass', 1400, 0.8, 0.001); tone(t, 'square', 180, 60, 0.04, v * 0.3, p, 0.001); },
  breath(v) {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.45, v, 0, 'bandpass', 700, 1.5, 0.15);
    noise(t + 0.6, 0.55, v * 0.8, 0, 'bandpass', 500, 1.5, 0.2);
  },
  // licenziamento: allarme + risucchio
  fired() {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let k = 0; k < 6; k++) tone(t + k * 0.5, 'square', 660, 520, 0.35, 0.12, 0, 0.01);
    const f = noise(t + 3.2, 2.5, 0.6, 0, 'lowpass', 300, 0.8, 0.05); f.frequency.exponentialRampToValueAtTime(5000, t + 4.2);
    tone(t + 3.1, 'sine', 60, 30, 0.6, 0.6, 0, 0.003);
  },
  // voce via walkie: rumore di linea
  squelch(v = 0.12) { if (ctx) noise(ctx.currentTime, 0.12, v, 0, 'bandpass', 2500, 2, 0.003); },

  // collo spezzato
  snapNeck(v = 1, p = 0) { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.03, v, p, 'highpass', 2500, 0.8, 0.001); noise(t + 0.04, 0.05, v * 0.8, p, 'bandpass', 900, 2, 0.001); tone(t, 'square', 140, 60, 0.06, v * 0.4, p, 0.001); },
  rustle(v, p) { if (ctx) noise(ctx.currentTime, 0.4, v * 0.4, p, 'bandpass', 2500, 0.8, 0.05); },
  hiss(v, p) { if (!ctx) return; const t = ctx.currentTime; const f = noise(t, 0.9, v * 0.6, p, 'bandpass', 3200, 1.5, 0.05); f.frequency.linearRampToValueAtTime(1800, t + 0.9); tone(t, 'sawtooth', 90, 70, 0.9, v * 0.3, p, 0.05); },
  // "yippee" del raccattatore
  chirp(v, p, angry) {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (angry) { for (let k = 0; k < 4; k++) tone(t + k * 0.06, 'square', 1800, 2600, 0.05, v * 0.25, p, 0.002); return; }
    tone(t, 'triangle', 1100, 1500, 0.09, v * 0.35, p, 0.005);
    tone(t + 0.12, 'triangle', 1500, 2300, 0.16, v * 0.35, p, 0.005);
  },
  sob(v, p) { if (!ctx) return; const t = ctx.currentTime; for (let k = 0; k < 3; k++) { const f = noise(t + k * 0.35, 0.25, v * 0.35, p, 'bandpass', 600 + k * 40, 6, 0.08); } tone(t, 'sine', 330, 300, 0.9, v * 0.08, p, 0.2); },
  // urlo del timido / giullare che esplode
  shriek(v, p, rate = 0.8) { if (!this.play('scare', v, p, rate)) this.screech(v, p); },
  boing(v, p) { if (!ctx) return; const t = ctx.currentTime; const o = tone(t, 'sine', 180, 900, 0.4, v * 0.5, p, 0.003); },
  // carillon del giullare: melodia popolare, sempre più veloce
  musicBox() {
    if (!ctx) return null;
    const g = ctx.createGain(); g.gain.value = 0;
    const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pn) { g.connect(pn); pn.connect(out); } else g.connect(out);
    const notes = [60, 60, 62, 62, 64, 67, 64, 60, 60, 60, 62, 62, 64, 60, 55, 55, 60, 60, 62, 62, 64, 67, 64, 60, 69, 62, 65, 64, 60];
    let i = 0, step = 0.32, alive = true;
    const tick = () => {
      if (!alive) return;
      const t = ctx.currentTime, f = 440 * Math.pow(2, (notes[i % notes.length] + 12 - 69) / 12);
      for (const [mul, a] of [[1, 0.5], [2, 0.15], [3.01, 0.06]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mul;
        const e = ctx.createGain(); env(e, t, 0.003, a, 0.5); o.connect(e); e.connect(g); o.start(t); o.stop(t + 0.6);
      }
      i++; step = Math.max(0.11, step * 0.985);
      setTimeout(tick, step * 1000);
    };
    tick();
    return {
      set(v, p) { g.gain.setTargetAtTime(v, ctx.currentTime, 0.1); if (pn) pn.pan.setTargetAtTime(Math.max(-1, Math.min(1, p)), ctx.currentTime, 0.1); },
      stop() { alive = false; g.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => { try { g.disconnect(); } catch (_) { } }, 400); },
    };
  },
  // voce registrata (mu-law 8 bit) riprodotta nel mondo, per il mimo
  playClip(clip, v, p, muffled) {
    if (!ctx || !clip) return 0;
    if (!clip.buf) {
      const n = clip.data.length, b = ctx.createBuffer(1, n, clip.sr || 16000), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) {
        const u = ~clip.data[i] & 0xff, sign = u & 0x80, exp = (u >> 4) & 7, man = u & 15;
        let x = ((man << 3) + 0x84) << exp; x -= 0x84;
        d[i] = (sign ? -x : x) / 32768;
      }
      clip.buf = b;
    }
    const s = ctx.createBufferSource(); s.buffer = clip.buf;
    s.playbackRate.value = 0.94 + Math.random() * 0.08;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = muffled ? 650 : 7000;
    const g = ctx.createGain(); g.gain.value = v * 1.6;
    s.connect(f); f.connect(g); g.connect(dest(p));
    s.start();
    return clip.buf.duration;
  },

  ui() { if (ctx) tone(ctx.currentTime, 'square', 880, 880, 0.03, 0.06, 0); },
};

// accesso al contesto audio per la chat vocale
export const audioCtx = () => ctx;
export const audioOut = () => out;
