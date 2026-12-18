// Trasporto: 'peer' = PeerJS/WebRTC (online), 'local' = BroadcastChannel (test su più schede)
const ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};
const PREFIX = 'projlc-';

export function hostRoom(kind, code, h) { return kind === 'local' ? localHost(code, h) : peerHost(code, h); }
export function joinRoom(kind, code, h) { return kind === 'local' ? localJoin(code, h) : peerJoin(code, h); }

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
  setTimeout(() => h.onOpen(), 30);
  return {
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
  bc.postMessage({ to: 'host', k: 'join', from: id });
  setTimeout(() => { if (!ok && !closed) h.onError('notfound'); }, 3000);
  return {
    send(d) { bc.postMessage({ to: 'host', k: 'd', from: id, d }); },
    close() { closed = true; bc.postMessage({ to: 'host', k: 'bye', from: id }); bc.close(); },
  };
}
