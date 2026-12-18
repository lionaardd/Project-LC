// Trasporto: 'peer' = PeerJS/WebRTC (online), 'local' = BroadcastChannel (test su più schede)
const ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};
const PREFIX = 'projlc-';

export function hostRoom(kind, code, h) { return kind === 'local' ? localHost(code, h) : kind === 'peer' ? peerHost(code, h) : mqttHost(code, h); }
export function joinRoom(kind, code, h) { return kind === 'local' ? localJoin(code, h) : kind === 'peer' ? peerJoin(code, h) : mqttJoin(code, h); }

// ---------------- relay MQTT (default) ----------------
// I dati di gioco passano da broker MQTT pubblici (WebSocket sicuro), collegati in parallelo per ridondanza.
// Funziona anche dove il collegamento diretto tra telefoni (WebRTC) viene bloccato, es. in 4G/5G.
const BROKERS = (() => {
  try { const q = new URLSearchParams(location.search).getAll('broker'); if (q.length) return q; } catch (_) { }
  return ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
})();
const TP = 'projectlc/v1/';
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
const enc = o => JSON.stringify(o, (k, v) => v instanceof ArrayBuffer ? { __b: b64(v) } : ArrayBuffer.isView(v) ? { __b: b64(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)) } : v);
const dec = s => JSON.parse(s, (k, v) => v && typeof v === 'object' && typeof v.__b === 'string' ? unb64(v.__b) : v);

function links(cid, subs, onMsg, will) {
  const cl = [], up = [];
  BROKERS.forEach((url, i) => {
    let c;
    try {
      c = mqtt.connect(url, { clientId: 'plc_' + cid + '_' + i + '_' + Math.random().toString(36).slice(2, 6), clean: true, keepalive: 20, reconnectPeriod: 2500, connectTimeout: 9000, ...(will ? { will } : {}) });
    } catch (_) { return; }
    cl.push(c);
    c.on('connect', () => { up[i] = true; c.subscribe(subs, { qos: 1 }); if (links.onUp) links.onUp(); cl.onUp && cl.onUp(); });
    c.on('close', () => { up[i] = false; });
    c.on('error', () => { });
    c.on('message', (topic, buf) => onMsg(topic, buf));
  });
  return {
    pub(topic, payload, qos = 0, retain = false) { for (const c of cl) if (c.connected) try { c.publish(topic, payload, { qos, retain }); } catch (_) { } },
    up: () => up.some(Boolean),
    end(lastTopic, lastPayload) {
      for (const c of cl) try {
        if (c.connected && lastTopic) c.publish(lastTopic, lastPayload, { qos: 1, retain: true }, () => c.end(true)); else c.end(true);
      } catch (_) { }
    },
    set onUp(f) { cl.onUp = f; },
  };
}

// messaggi deduplicati (arrivano da più broker)
function deduper() {
  const seen = new Map(), snap = new Map();
  return (w, isSnap) => {
    if (isSnap) { if ((snap.get(w.f) ?? -1) >= w.n) return false; snap.set(w.f, w.n); return true; }
    let s = seen.get(w.f);
    if (!s) seen.set(w.f, s = new Set());
    if (s.has(w.n)) return false;
    s.add(w.n);
    if (s.size > 600) s.delete(s.values().next().value);
    return true;
  };
}

function mqttHost(code, h) {
  if (!window.mqtt) { setTimeout(() => h.onError('mqtt'), 0); return { broadcast() { }, sendTo() { }, close() { } }; }
  const T = TP + code + '/', seenAt = new Map(), fresh = deduper();
  let seq = 0, opened = false, closed = false;
  const vfresh = deduper();
  const L = links('h' + code, [T + 'c/+', T + 'v'], (topic, buf) => {
    if (topic === T + 'v') { let w; try { w = dec(buf.toString()); } catch (_) { return; } if (w && w.m && vfresh(w) && h.onVoice) h.onVoice(w.m); return; }
    const cid = topic.slice((T + 'c/').length);
    let w; try { w = dec(buf.toString()); } catch (_) { return; }
    if (!w || !w.m || !fresh(w, w.m.t === 'st')) return;
    if (!seenAt.has(cid) && w.m.t !== 'hello') return;
    seenAt.set(cid, performance.now());
    if (w.m.t === 'bye') { seenAt.delete(cid); h.onLeave(cid); return; }
    h.onMsg(cid, w.m);
  }, { topic: T + 'host', payload: '', qos: 1, retain: true });
  L.onUp = () => { L.pub(T + 'host', '1', 1, true); if (!opened) { opened = true; h.onOpen(); } };
  const to = setTimeout(() => { if (!opened && !closed) h.onError('network'); }, 12000);
  const watch = setInterval(() => {
    const now = performance.now();
    for (const [cid, t] of seenAt) if (now - t > 12000) { seenAt.delete(cid); h.onLeave(cid); }
  }, 1000);
  const send = (topic, m) => L.pub(topic, enc({ f: 'H', n: seq++, m }), m.t === 's' ? 0 : 1);
  let vseq = 0;
  return {
    broadcast(m) { send(T + 'h', m); },
    sendTo(cid, m) { send(T + 'd/' + cid, m); },
    voice(m) { L.pub(T + 'v', enc({ f: 'H', n: vseq++, m }), 0); },
    close() { send(T + 'h', { t: 'end' }); closed = true; clearTimeout(to); clearInterval(watch); setTimeout(() => L.end(T + 'host', ''), 300); },
  };
}

function mqttJoin(code, h) {
  if (!window.mqtt) { setTimeout(() => h.onError('mqtt'), 0); return { send() { }, close() { } }; }
  const T = TP + code + '/', cid = Math.random().toString(36).slice(2, 10), fresh = deduper();
  let seq = 0, opened = false, closed = false, last = 0;
  const vfresh = deduper();
  let vseq = 0;
  const L = links('c' + cid, [T + 'h', T + 'd/' + cid, T + 'host', T + 'v'], (topic, buf) => {
    if (closed) return;
    if (topic === T + 'v') { let w; try { w = dec(buf.toString()); } catch (_) { return; } if (w && w.m && w.f !== cid && vfresh(w) && h.onVoice) h.onVoice(w.m); return; }
    if (topic === T + 'host') {
      if (buf.length && !opened) { opened = true; clearTimeout(to); last = performance.now(); h.onOpen(); }
      return;
    }
    let w; try { w = dec(buf.toString()); } catch (_) { return; }
    if (!w || !w.m || !fresh(w, w.m.t === 's')) return;
    last = performance.now();
    h.onMsg(w.m);
  });
  const to = setTimeout(() => { if (!opened && !closed) h.onError(L.up() ? 'notfound' : 'network'); }, 10000);
  const watch = setInterval(() => { if (opened && !closed && performance.now() - last > 15000) { closed = true; h.onClose(); } }, 1000);
  return {
    send(m) { L.pub(T + 'c/' + cid, enc({ f: cid, n: seq++, m }), m.t === 'st' ? 0 : 1); },
    voice(m) { L.pub(T + 'v', enc({ f: cid, n: vseq++, m }), 0); },
    close() { if (!closed) L.pub(T + 'c/' + cid, enc({ f: cid, n: seq++, m: { t: 'bye' } }), 1); closed = true; clearTimeout(to); clearInterval(watch); setTimeout(() => L.end(), 300); },
  };
}

function peerHost(code, h) {
  const conns = new Map();
  let closed = false;
  const peer = new Peer(PREFIX + code, { config: ICE, debug: 0 });
  peer.on('open', () => !closed && h.onOpen());
  peer.on('disconnected', () => { if (!closed) try { peer.reconnect(); } catch (_) { } });
  peer.on('error', e => {
    if (closed) return;
    if (e.type === 'unavailable-id') h.onError('taken');
    else if (!conns.size && ['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(e.type)) h.onError(e.type);
    else console.warn('peer', e.type);
  });
  peer.on('connection', c => {
    c.on('open', () => conns.set(c.peer, c));
    c.on('data', d => h.onMsg(c.peer, d));
    const bye = () => { if (conns.delete(c.peer)) h.onLeave(c.peer); };
    c.on('close', bye);
    c.on('error', bye);
  });
  return {
    peer, pid: PREFIX + code,
    broadcast(m) { for (const c of conns.values()) if (c.open) c.send(m); },
    sendTo(k, m) { const c = conns.get(k); if (c && c.open) c.send(m); },
    close() { closed = true; try { peer.destroy(); } catch (_) { } },
  };
}

function peerJoin(code, h) {
  let closed = false, conn = null, opened = false;
  const peer = new Peer({ config: ICE, debug: 0 });
  const to = setTimeout(() => { if (!opened && !closed) h.onError('timeout'); }, 15000);
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code, { reliable: true });
    conn.on('open', () => { opened = true; clearTimeout(to); h.onOpen(); });
    conn.on('data', d => h.onMsg(d));
    conn.on('close', () => { if (!closed) h.onClose(); });
    conn.on('error', () => { if (!closed && opened) h.onClose(); });
  });
  peer.on('error', e => {
    if (closed) return;
    if (e.type === 'peer-unavailable') h.onError('notfound');
    else if (!opened) h.onError(e.type);
  });
  return {
    peer, get pid() { return peer.id; },
    send(m) { if (conn && conn.open) conn.send(m); },
    close() { closed = true; clearTimeout(to); try { peer.destroy(); } catch (_) { } },
  };
}

function localHost(code, h) {
  const bc = new BroadcastChannel('plc-' + code), peers = new Set();
  bc.onmessage = e => {
    const m = e.data;
    if (m.to !== 'host') return;
    if (m.k === 'join') { peers.add(m.from); bc.postMessage({ to: m.from, k: 'ok' }); }
    else if (m.k === 'bye') { if (peers.delete(m.from)) h.onLeave(m.from); }
    else if (m.k === 'd') h.onMsg(m.from, m.d);
  };
  bc.addEventListener('message', e => { if (e.data.k === 'v' && e.data.from !== 'host' && h.onVoice) h.onVoice(e.data.d); });
  setTimeout(() => h.onOpen(), 30);
  return {
    voice(d) { bc.postMessage({ k: 'v', from: 'host', d }); },
    broadcast(d) { for (const p of peers) bc.postMessage({ to: p, k: 'd', d }); },
    sendTo(p, d) { bc.postMessage({ to: p, k: 'd', d }); },
    close() { for (const p of peers) bc.postMessage({ to: p, k: 'bye' }); bc.close(); },
  };
}

function localJoin(code, h) {
  const id = 'c' + Math.random().toString(36).slice(2, 8), bc = new BroadcastChannel('plc-' + code);
  let ok = false, closed = false;
  bc.onmessage = e => {
    const m = e.data;
    if (m.to !== id || closed) return;
    if (m.k === 'ok') { ok = true; h.onOpen(); }
    else if (m.k === 'd') h.onMsg(m.d);
    else if (m.k === 'bye') h.onClose();
  };
  bc.addEventListener('message', e => { if (e.data.k === 'v' && e.data.from !== id && h.onVoice) h.onVoice(e.data.d); });
  bc.postMessage({ to: 'host', k: 'join', from: id });
  setTimeout(() => { if (!ok && !closed) h.onError('notfound'); }, 3000);
  return {
    send(d) { bc.postMessage({ to: 'host', k: 'd', from: id, d }); },
    voice(d) { bc.postMessage({ k: 'v', from: id, d }); },
    close() { closed = true; bc.postMessage({ to: 'host', k: 'bye', from: id }); bc.close(); },
  };
}
