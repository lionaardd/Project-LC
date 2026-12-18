import { Renderer } from './render.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { audio } from './audio.js';
import { hostRoom, joinRoom } from './net.js';

const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const transport = params.get('net') === 'local' ? 'local' : 'peer';
const MAX_PLAYERS = 6;

const renderer = new Renderer($('#screen'));
const input = new Input($('#touch'), (x, y) => renderer.toCanvas(x, y));
input.onTap = (x, y) => (game ? game.tap(x, y) : false);
let game = null, session = null, hostStart = null;

try { $('#name').value = localStorage.getItem('plc-name') || ''; } catch (_) { }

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
  game = new Game({ ...opts, renderer, input });
  window.__plc = game;
}

function exitToMenu(reason) {
  const s = session;
  session = null; hostStart = null;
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
  startGame({ isHost: true, net: null, localId: 0, roster: [{ id: 0, name: getName() }] });
  game.startDay();
}

function startHost() {
  const code = params.get('code') || randCode();
  const roster = [{ id: 0, name: getName() }];
  const byKey = new Map();
  let nextId = 1;
  setMsg('CREAZIONE STANZA...');
  const pushRoster = () => {
    session.broadcast({ t: 'roster', roster });
    if (game) game.setRoster(roster); else renderRoster(roster);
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
        roster.push({ id, name: clean(msg.name) });
        session.sendTo(key, { t: 'welcome', id });
        pushRoster();
        if (game) { session.sendTo(key, { t: 'start' }); session.sendTo(key, game.dayMsg()); }
        return;
      }
      const id = byKey.get(key);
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
  setMsg('CONNESSIONE...');
  let myId = null, roster = [];
  session = joinRoom(transport, code, {
    onOpen() { session.send({ t: 'hello', name: getName() }); },
    onError(e) { exitToMenu(e === 'notfound' ? 'STANZA NON TROVATA' : e === 'timeout' ? 'TIMEOUT: HOST NON RAGGIUNGIBILE' : 'ERRORE RETE: ' + e); },
    onClose() { if (session) exitToMenu("L'HOST HA CHIUSO LA PARTITA"); },
    onMsg(msg) {
      if (msg.t === 'welcome') {
        myId = msg.id;
        show('lobby');
        $('#lcode').textContent = code;
        $('#bstart').classList.add('hidden');
        $('#lmsg').textContent = "IN ATTESA DELL'HOST...";
      } else if (msg.t === 'full') exitToMenu('STANZA PIENA');
      else if (msg.t === 'roster') { roster = msg.roster; if (game) game.setRoster(roster); else renderRoster(roster); }
      else if (msg.t === 'start') { if (!game) startGame({ isHost: false, net: session, localId: myId, roster }); }
      else if (game) game.onHostMsg(msg);
    },
  });
}

$('#ui').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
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
    game.update(dt);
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
