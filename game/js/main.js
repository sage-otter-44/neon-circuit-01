// main.js — boot for NEON CIRCUIT. Wires the canvas and HUD elements into the Game,
// honours the ?autopilot=1 test drive, and exposes a small read-only debug hook
// (window.__neon) so automated playtests can watch the race without touching the game.

import { Game } from './game.js';

const els = {
  hud: document.getElementById('hud'),
  lap: document.getElementById('lap'),
  speed: document.getElementById('speed'),
  time: document.getElementById('time'),
  best: document.getElementById('best'),
  pos: document.getElementById('pos'),
  msg: document.getElementById('msg'),
  minimap: document.getElementById('minimap'),
  title: document.getElementById('title'),
  paused: document.getElementById('paused'),
  finish: document.getElementById('finish'),
  finishTitle: document.getElementById('finish-title'),
  results: document.getElementById('results'),
  startBtn: document.getElementById('start-btn'),
  againBtn: document.getElementById('again-btn'),
  status: document.getElementById('status'),
};

const canvas = document.getElementById('game');
const game = new Game(canvas, els);
game.start();

// Autopilot: ?autopilot=1 starts a race at once and drives the player's car along
// the racing line. Used by automated playtests and screenshots, never by default.
const params = new URLSearchParams(window.location.search);
if (params.get('autopilot') === '1') {
  game.autopilot = true;
  game.startRace();
}

// Read-only hook for playtests: state snapshots and nothing that changes the race.
window.__neon = {
  game,
  snapshot: () => game.snapshot(),
};
