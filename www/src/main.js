import { Renderer } from './render.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { audio } from './audio.js';
import { hostRoom, joinRoom } from './net.js';
import { voice } from './voice.js';
import { TOOLS, TOOL_KEYS } from './data.js';

const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const transport = params.get('net') === 'local' ? 'local' : params.get('net') === 'peer' ? 'peer' : 'mqtt';
let roomCode = '';
const MAX_PLAYERS = 6;

const renderer = new Renderer($('#screen'));
const input = new Input($('#touch'), (x, y) => renderer.toCanvas(x, y));
input.onTap = (x, y) => (game ? game.tap(x, y) : false);
let game = null, session = null, hostStart = null, roster = [], myId = 0;

try { $('#name').value = localStorage.getItem('plc-name') || ''; } catch (_) { }
try { $('#mimicok').checked = localStorage.getItem('plc-mimic') !== '0'; } catch (_) { }
$('#mimicok').addEventListener('change', e => { try { localStorage.setItem('plc-mimic', e.target.checked ? '1' : '0'); } catch (_) { } });

const clean = n => String(n || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, 10) || 'ANONIMO';
function getName() {
  const n = clean($('#name').value);
  try { localStorage.setItem('plc-name', n); } catch (_) { }
  return n;
}

function show(id) {
  for (const p of document.querySelectorAll('.panel')) p.classList.toggle('hidden', p.id !== id);
  $('#ui').classList.toggle('hidden', !id);
}
const setMsg = t => { $('#msg').textContent = t || ''; };

function renderRoster(roster) {
  $('#lplayers').innerHTML = '';
  for (const r of roster) {
    const li = document.createElement('li');
    li.textContent = r.name;
    $('#lplayers').appendChild(li);
  }
}

function startGame(opts) {
  show(null);
  input.setVisible(true);
  game = new Game({ ...opts, renderer, input, onTerminal: openTerminal, netDt: transport === 'mqtt' ? 0.1 : 1 / 15 });
  window.__plc = game;
  const online = opts.net && transport !== 'local';
  $('#mic').classList.toggle('hidden', !online);
  if (online && window.Peer) {
    // la voce viaggia a parte, in diretto tra i telefoni (WebRTC); i dati di gioco usano il relay
    const vp = transport === 'peer' && session.peer ? session.peer : new Peer(voiceId(myId), { config: { iceServers: ICE_SERVERS }, debug: 0 });
    voicePeer = vp === session.peer ? null : vp;
    const go = () => voice.start(vp).then(() => { syncVoice(); updateMicBtn(); });
    if (vp.open || vp === session.peer) go(); else { vp.on('open', go); vp.on('error', () => updateMicBtn()); }
  } else if (opts.net && params.get('mic') === '1') voice.initMic();
  // frasi registrate: vanno all'host, che le gira a tutti (servono al mimo)
  voice.onClip = (data, sr) => {
    if (!game || !session) return;
    if (game.isHost) shareClip(myId, data, sr);
    else session.send({ t: 'clip', data: data.buffer.slice(0), sr });
  };
}

let clipSeq = 0;
function shareClip(pid, data, sr) {
  const id = clipSeq++;
  game.addClip(pid, id, data, sr);
  session.broadcast({ t: 'clip', pid, id, data: data.buffer.slice(0), sr });
}

// ---------- chat vocale ----------
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
let voicePeer = null;
const voiceId = id => `projlc-v-${roomCode}-${id}`;
const idOfPid = pid => {
  const r = roster.find(r => r.pid === pid);
  if (r) return r.id;
  const m = /-(\d+)$/.exec(pid || '');
  return m && pid.startsWith(`projlc-v-${roomCode}-`) ? +m[1] : -1;
};
function syncVoice() {
  if (!voice.enabled) return;
  // chiama solo chi ha un id più alto del mio, per non duplicare le chiamate
  const ids = roster.filter(r => r.id > myId).map(r => transport === 'peer' ? r.pid : voiceId(r.id));
  voice.connectTo(ids);
}
// riprova le chiamate mancanti (qualcuno può essersi collegato dopo)
setInterval(() => { if (game && voice.enabled) syncVoice(); }, 5000);
function updateMicBtn() {
  const b = $('#mic');
  b.textContent = !voice.micOk ? 'NO MIC' : voice.muted ? 'MIC OFF' : 'MIC';
  b.classList.toggle('off', !voice.micOk || voice.muted);
}
$('#mic').addEventListener('pointerdown', e => {
  e.stopPropagation();
  if (!voice.micOk) return;
  voice.setMuted(!voice.muted); updateMicBtn();
});

// ---------- terminale della nave ----------
let termOpen = false, launchArm = 0, termAt = 0;
function openTerminal() {
  if (!game || !game.me || !game.me.alive) return;
  termOpen = true; launchArm = 0; termAt = performance.now();
  const box = $('#tshop');
  box.innerHTML = '';
  for (const k of TOOL_KEYS) {
    const b = document.createElement('button');
    b.dataset.buy = k;
    b.textContent = `${TOOLS[k].n} - ${TOOLS[k].price}`;
    box.appendChild(b);
  }
  $('#tlaunch').textContent = 'DECOLLA';
  $('#term').classList.remove('hidden');
  refreshTerminal();
}
function closeTerminal() { termOpen = false; $('#term').classList.add('hidden'); }
function refreshTerminal() {
  if (!termOpen || !game) return;
  $('#tcred').textContent = `CREDITI: ${game.credits}   QUOTA: ${game.total + game.gain}/${game.quota}$`;
  for (const b of document.querySelectorAll('#tshop button')) b.disabled = game.credits < TOOLS[b.dataset.buy].price;
  const me = game.me;
  if (!me || !me.alive || !me.inShip || game.phase !== 'play') closeTerminal();
}
$('#term').addEventListener('click', e => {
  const b = e.target.closest('button');
  // ignora il "click fantasma" del tocco che ha aperto il terminale
  if (!b || !game || performance.now() - termAt < 400) return;
  audio.ui();
  if (b.dataset.buy) game.buy(b.dataset.buy);
  else if (b.id === 'tlaunch') {
    if (launchArm > performance.now()) { game.launch(); closeTerminal(); }
    else { launchArm = performance.now() + 3000; b.textContent = 'CONFERMI? TOCCA DI NUOVO'; }
  } else if (b.id === 'tclose') closeTerminal();
});

function exitToMenu(reason) {
  const s = session;
  session = null; hostStart = null;
  voice.stop(); closeTerminal(); $('#mic').classList.add('hidden');
  if (voicePeer) { try { voicePeer.destroy(); } catch (_) { } voicePeer = null; }
  if (game) { game.destroy(); game = null; }
  if (s) s.close();
  input.setVisible(false);
  show('menu');
  setMsg(reason || '');
}

function randCode() {
  const A = 'ACDEFGHJKLMNPQRTUVWXY';
  let s = '';
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

function startSolo() {
  myId = 0; roster = [{ id: 0, name: getName() }];
  startGame({ isHost: true, net: null, localId: 0, roster });
  game.startDay();
}

function startHost() {
  const code = params.get('code') || randCode();
  roomCode = code;
  myId = 0;
  roster = [{ id: 0, name: getName(), pid: transport === 'peer' ? 'projlc-' + code : null }];
  const byKey = new Map();
  let nextId = 1;
  setMsg('CREAZIONE STANZA...');
  const pushRoster = () => {
    session.broadcast({ t: 'roster', roster });
    if (game) { game.setRoster(roster); syncVoice(); } else renderRoster(roster);
  };
  session = hostRoom(transport, code, {
    onOpen() {
      show('lobby');
      $('#lcode').textContent = code;
      $('#bstart').classList.remove('hidden');
      $('#lmsg').textContent = 'DAI IL CODICE AI TUOI AMICI';
      renderRoster(roster);
    },
    onError(e) {
      if (e === 'taken') { exitToMenu(); startHost(); }
      else exitToMenu('ERRORE RETE: ' + e);
    },
    onMsg(key, msg) {
      if (msg.t === 'hello') {
        if (byKey.has(key)) return;
        if (roster.length >= MAX_PLAYERS) { session.sendTo(key, { t: 'full' }); return; }
        const id = nextId++;
        byKey.set(key, id);
        roster.push({ id, name: clean(msg.name), pid: transport === 'peer' ? key : null });
        session.sendTo(key, { t: 'welcome', id });
        pushRoster();
        if (game) { session.sendTo(key, { t: 'start' }); session.sendTo(key, game.dayMsg()); }
        return;
      }
      const id = byKey.get(key);
      if (id != null && game && msg.t === 'clip') { shareClip(id, new Uint8Array(msg.data), msg.sr); return; }
      if (id != null && game) game.onClientMsg(id, msg);
    },
    onLeave(key) {
      const id = byKey.get(key);
      if (id == null) return;
      byKey.delete(key);
      const i = roster.findIndex(r => r.id === id);
      if (i >= 0) roster.splice(i, 1);
      pushRoster();
    },
  });
  hostStart = () => {
    session.broadcast({ t: 'start' });
    startGame({ isHost: true, net: session, localId: 0, roster });
    game.startDay();
  };
}

function startJoin() {
  const code = ($('#code').value || '').toUpperCase().trim();
  if (code.length !== 4) { setMsg('IL CODICE HA 4 LETTERE'); return; }
  roomCode = code;
  setMsg('CONNESSIONE...');
  myId = null; roster = [];
  session = joinRoom(transport, code, {
    onOpen() { session.send({ t: 'hello', name: getName() }); },
    onError(e) { exitToMenu(e === 'notfound' ? 'STANZA NON TROVATA: CONTROLLA IL CODICE' : e === 'timeout' ? 'TIMEOUT: HOST NON RAGGIUNGIBILE' : e === 'network' ? 'SERVER ONLINE NON RAGGIUNGIBILI: CONTROLLA INTERNET' : 'ERRORE RETE: ' + e); },
    onClose() { if (session) exitToMenu("L'HOST HA CHIUSO LA PARTITA"); },
    onMsg(msg) {
      if (msg.t === 'welcome') {
        myId = msg.id;
        show('lobby');
        $('#lcode').textContent = code;
        $('#bstart').classList.add('hidden');
        $('#lmsg').textContent = "IN ATTESA DELL'HOST...";
      } else if (msg.t === 'full') exitToMenu('STANZA PIENA');
      else if (msg.t === 'end') exitToMenu("L'HOST HA CHIUSO LA PARTITA");
      else if (msg.t === 'roster') { roster = msg.roster; if (game) { game.setRoster(roster); syncVoice(); } else renderRoster(roster); }
      else if (msg.t === 'start') { if (!game) startGame({ isHost: false, net: session, localId: myId, roster }); }
      else if (msg.t === 'clip') { if (game) game.addClip(msg.pid, msg.id, new Uint8Array(msg.data), msg.sr); }
      else if (game) game.onHostMsg(msg);
    },
  });
}

// versione web: schermo intero e orizzontale (l'APK lo fa già in nativo)
function goFullscreen() {
  if (window.Capacitor) return;
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => { })).catch(() => { });
    }
  } catch (_) { }
}

$('#ui').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act !== 'leave') goFullscreen();
  audio.init();
  audio.ui();
  const a = b.dataset.act;
  if (a === 'solo') startSolo();
  else if (a === 'host') startHost();
  else if (a === 'join') startJoin();
  else if (a === 'start' && hostStart) hostStart();
  else if (a === 'leave') exitToMenu();
});
$('#code').addEventListener('keydown', e => { if (e.key === 'Enter') { audio.init(); startJoin(); } });
// iOS/Android: l'audio parte solo dopo un tocco
addEventListener('pointerdown', () => audio.init(), { passive: true });

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  input.poll();
  if (game) {
    if (voice.enabled && game.me) { game.me.talk = game.me.alive && voice.speaking(); voice.update(game, idOfPid); }
    game.update(dt);
    if (termOpen) refreshTerminal();
    if (input.consume('exit') && confirm('Uscire dalla partita?')) exitToMenu();
  } else renderer.menu(t / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function checkOrient() { $('#rotate').classList.toggle('hidden', innerWidth >= innerHeight); }
addEventListener('resize', checkOrient);
checkOrient();

if ('serviceWorker' in navigator && !window.Capacitor && location.protocol === 'https:')
  navigator.serviceWorker.register('sw.js').catch(() => { });

if (params.get('test') === 'solo') { audio.init(); startSolo(); }
window.__plcApp = { startSolo, startHost, startJoin, exitToMenu, get game() { return game; } };
