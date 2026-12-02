// game.js — NEON CIRCUIT: the race itself. State machine (title → countdown → racing
// → finished, with pause), the render loop, the camera, the HUD, the minimap, lap and
// gate bookkeeping, and the particle / audio hooks. Top-down 2D canvas, DOM HUD.

import {
  TRACK_HALF_WIDTH, TRACK_LENGTH, TRACK_SAMPLES, GATE_COUNT,
  pointAt, gateDistance, nearestOnTrack, trackBounds,
} from './track.js';
import { CAR_LENGTH, CAR_WIDTH, makeCar, placeOnGrid, stepCar, driveLineInput } from './car.js';
import { makeAudio } from './audio.js';
import { makeParticles } from './particles.js';

const TOTAL_LAPS = 3;
const CAMERA_ZOOM = 0.58;

function formatTime(t) {
  if (t === null || t === undefined || !Number.isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

// Deterministic star field for the backdrop (fixed seed, so every run looks the same).
function makeStars(bounds) {
  let seed = 1337;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stars = [];
  for (let i = 0; i < 260; i++) {
    stars.push({
      x: bounds.minX - 300 + next() * (bounds.maxX - bounds.minX + 600),
      y: bounds.minY - 300 + next() * (bounds.maxY - bounds.minY + 600),
      r: 1 + next() * 2.2,
      tw: next() * Math.PI * 2,
    });
  }
  return stars;
}

export class Game {
  constructor(canvas, els) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.els = els;
    this.audio = makeAudio();
    this.particles = makeParticles();
    this.state = 'title';
    this.raceTime = 0;
    this.countdownT = 0;
    this.lastCount = 4;
    this.goFlashT = 0;
    this.msgT = 0;
    this.cars = [];
    this.player = null;
    this.stars = makeStars(trackBounds());
    this.bounds = trackBounds();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewW = 0;
    this.viewH = 0;
    this.camX = 0;
    this.camY = 0;
    this.keys = new Set();
    this.autopilot = false;
    this.lastTs = 0;
    this.raf = 0;
    this._lapFlash = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.bindInput();
    this.buildGrid();
  }

  resize() {
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
  }

  bindInput() {
    const prevent = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']);
    window.addEventListener('keydown', (e) => {
      if (prevent.has(e.key)) e.preventDefault();
      this.audio.unlock();
      if (e.repeat) return;
      this.keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
      if (e.key === 'p' || e.key === 'P') this.togglePause();
      if (e.key === 'r' || e.key === 'R') {
        if (this.state !== 'title') this.startRace();
      }
      if (e.key === 'm' || e.key === 'M') {
        const muted = this.audio.toggleMute();
        this.flash(muted ? 'MUTED' : 'SOUND ON', 1);
      }
      if ((e.key === 'Enter' || e.key === ' ') && this.state === 'title') this.startRace();
      if (e.key === 'Enter' && this.state === 'finished') this.startRace();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    this.els.startBtn.addEventListener('click', () => { this.audio.unlock(); this.startRace(); });
    this.els.againBtn.addEventListener('click', () => { this.audio.unlock(); this.startRace(); });
  }

  buildGrid() {
    // The four cars: the player plus three rivals, each with its own neon colour.
    this.cars = [
      makeCar({ name: 'YOU', color: '#00e5ff', glow: '#00e5ff', x: 0, y: 0, angle: 0, cruiseSpeed: 640 }),
      makeCar({ name: 'VOLT', color: '#ff2d95', glow: '#ff2d95', x: 0, y: 0, angle: 0, cruiseSpeed: 468, laneOffset: -38, wobbleSeed: 11 }),
      makeCar({ name: 'NOVA', color: '#ffd94d', glow: '#ffd94d', x: 0, y: 0, angle: 0, cruiseSpeed: 442, laneOffset: 40, wobbleSeed: 47 }),
      makeCar({ name: 'PULSE', color: '#7CFC00', glow: '#7CFC00', x: 0, y: 0, angle: 0, cruiseSpeed: 415, laneOffset: 0, wobbleSeed: 83 }),
    ];
    this.player = this.cars[0];
    this.cars.forEach((car, i) => {
      placeOnGrid(car, i);
      car.u = 0;
      car.prevS = car._near ? car._near.s : 0;
      const near = nearestOnTrack(car.x, car.y);
      car.prevS = near.s;
      car.u = 0;
      car.nextGate = 1;
    });
    const start = pointAt(0);
    this.camX = start.x;
    this.camY = start.y;
  }

  startRace() {
    this.buildGrid();
    this.raceTime = 0;
    this.state = 'countdown';
    this.countdownT = 3.2;
    this.lastCount = 4;
    this.goFlashT = 0;
    this.els.title.classList.add('hidden');
    this.els.finish.classList.add('hidden');
    this.els.paused.classList.add('hidden');
    this.els.hud.classList.remove('hidden');
    this.setMsg('3', false);
    this.updateHud();
    this.announce('Race starting. Three laps of the Neon Circuit.');
  }

  togglePause() {
    if (this.state === 'racing' || this.state === 'countdown') {
      this.state = 'paused';
      this.els.paused.classList.remove('hidden');
    } else if (this.state === 'paused') {
      this.state = this._pausedFrom;
      this.els.paused.classList.add('hidden');
    }
  }

  flash(text, seconds) {
    this.setMsg(text, true);
    this.msgT = seconds;
  }

  setMsg(text, small) {
    this.els.msg.textContent = text;
    this.els.msg.classList.toggle('small', !!small);
  }

  announce(text) {
    this.els.status.textContent = text;
  }

  playerInput() {
    const k = this.keys;
    const throttle = (k.has('w') || k.has('ArrowUp')) ? 1 : 0;
    const brake = (k.has('s') || k.has('ArrowDown')) ? 1 : 0;
    let steer = 0;
    if (k.has('a') || k.has('ArrowLeft')) steer -= 1;
    if (k.has('d') || k.has('ArrowRight')) steer += 1;
    return { throttle, brake, steer };
  }

  /** Advance one car's lap/gate bookkeeping from its wrapped arc distance. */
  advanceCar(car, dt) {
    const now = nearestOnTrack(car.x, car.y);
    let ds = now.s - car.prevS;
    if (ds < -TRACK_LENGTH / 2) ds += TRACK_LENGTH;
    if (ds > TRACK_LENGTH / 2) ds -= TRACK_LENGTH;
    car.prevS = now.s;
    car.u += ds;
    if (car.finished) return;

    // Gates: the next gate sits at (lap - 1) * L + nextGate * L / 8.
    const nextGateU = (car.lap - 1) * TRACK_LENGTH + car.nextGate * (TRACK_LENGTH / GATE_COUNT);
    if (car.u >= nextGateU) {
      car.nextGate += 1;
      if (car === this.player) {
        this.audio.gate();
        if (car.nextGate <= GATE_COUNT) this.flash(`GATE ${car.nextGate - 1}/${GATE_COUNT - 1}`, 0.7);
      }
    }
    // Start/finish line: u crosses lap * L.
    if (car.u >= car.lap * TRACK_LENGTH) {
      if (car.nextGate > GATE_COUNT) {
        // All gates passed: the lap counts.
        const lapTime = this.raceTime - car.lapStart;
        car.lapTimes.push(lapTime);
        car.lap += 1;
        car.nextGate = 1;
        car.lapStart = this.raceTime;
        if (car === this.player) {
          this.audio.gate();
          if (car.lap <= TOTAL_LAPS) {
            this.flash(`LAP ${car.lap}`, 1.1);
            this.announce(`Lap ${car.lap} of ${TOTAL_LAPS}. Last lap ${formatTime(lapTime)}.`);
          }
        }
        if (car.lap > TOTAL_LAPS) {
          car.finished = true;
          car.finishTime = this.raceTime;
          if (car === this.player) this.finishRace();
        }
      } else {
        // Crossed the line with a gate missed: this lap does not count.
        // The gates reset for the lap just started; go around again.
        car.nextGate = 1;
        car.lapStart = this.raceTime;
        if (car === this.player) {
          this.flash('MISSED A GATE — LAP VOID', 1.4);
          this.announce('Missed a gate. That lap does not count.');
        }
      }
    }
  }

  finishRace() {
    this.state = 'finished';
    this.audio.finish();
    this.audio.engine(0, 0);
    this.particles.confetti(this.player.x, this.player.y);
    const pos = this.positionOf(this.player);
    const best = this.player.lapTimes.length ? Math.min(...this.player.lapTimes) : null;
    this.els.finishTitle.textContent = pos === 1 ? 'YOU WIN!' : 'RACE COMPLETE';
    this.els.results.innerHTML =
      `<div>Position: <b class="gold">${ordinal(pos)} of ${this.cars.length}</b></div>` +
      `<div>Total time: <b>${formatTime(this.player.finishTime)}</b></div>` +
      `<div>Best lap: <b>${formatTime(best)}</b></div>` +
      this.player.lapTimes.map((t, i) => `<div>Lap ${i + 1}: ${formatTime(t)}</div>`).join('');
    this.els.finish.classList.remove('hidden');
    this.setMsg('', false);
    this.announce(`Race complete. You finished ${ordinal(pos)}. Total time ${formatTime(this.player.finishTime)}.`);
  }

  rankKey(car) {
    if (car.finished) return TOTAL_LAPS * TRACK_LENGTH + 100000 - car.finishTime;
    return car.u;
  }

  positionOf(car) {
    const key = this.rankKey(car);
    let pos = 1;
    for (const other of this.cars) {
      if (other !== car && this.rankKey(other) > key) pos += 1;
    }
    return pos;
  }

  update(dt) {
    if (this.state === 'countdown') {
      this.countdownT -= dt;
      const count = Math.ceil(this.countdownT);
      if (count !== this.lastCount && count > 0) {
        this.lastCount = count;
        this.setMsg(String(count), false);
        this.audio.countdown(false);
      }
      if (this.countdownT <= 0) {
        this.state = 'racing';
        this.raceTime = 0;
        this.cars.forEach((c) => { c.lapStart = 0; });
        this.setMsg('GO!', false);
        this.goFlashT = 0.9;
        this.audio.countdown(true);
        this.announce('Go!');
      }
      // Cars hold still on the grid during the countdown.
      this.particles.update(dt);
      return;
    }
    if (this.state !== 'racing') {
      this.particles.update(dt);
      return;
    }

    this.raceTime += dt;
    if (this.goFlashT > 0) {
      this.goFlashT -= dt;
      if (this.goFlashT <= 0) this.setMsg('', false);
    }
    if (this.msgT > 0) {
      this.msgT -= dt;
      if (this.msgT <= 0 && this.goFlashT <= 0) this.setMsg('', false);
    }

    // Player.
    const input = this.autopilot
      ? driveLineInput(this.player, dt, 560)
      : this.playerInput();
    stepCar(this.player, input, dt);
    this.advanceCar(this.player, dt);

    // Rivals, with a gentle rubber band so the field stays close.
    for (let i = 1; i < this.cars.length; i++) {
      const rival = this.cars[i];
      if (rival.finished) { stepCar(rival, { throttle: 0, brake: 0.4, steer: 0 }, dt); continue; }
      const gap = this.player.u - rival.u;
      const wobble = Math.sin(this.raceTime * 0.5 + rival.wobbleSeed) * 22;
      const target = Math.max(300, Math.min(560, rival.cruiseSpeed + gap * 0.03 + wobble));
      stepCar(rival, driveLineInput(rival, dt, target), dt);
      this.advanceCar(rival, dt);
    }

    // Effects: exhaust, off-track sparks, drift smoke.
    const p = this.player;
    if (input.throttle > 0 && Math.abs(p.speed) > 60) this.particles.exhaust(p.x, p.y, p.angle, p.speed);
    if (p.offTrack && Math.abs(p.speed) > 80) {
      this.particles.sparks(p.x, p.y, 2);
      if (Math.random() < 0.1) this.flash('OFF TRACK!', 0.6);
    }
    if (Math.abs(p.steer) > 0.85 && Math.abs(p.speed) > 380) this.particles.smoke(p.x, p.y);
    this.particles.update(dt);

    // Engine hum follows speed.
    this.audio.engine(Math.min(1, Math.abs(p.speed) / 640), input.throttle);

    // Camera chases the player, looking a little way down the road.
    const look = 0.22;
    this.camX += ((p.x + Math.cos(p.angle) * p.speed * look) - this.camX) * Math.min(1, dt * 5);
    this.camY += ((p.y + Math.sin(p.angle) * p.speed * look) - this.camY) * Math.min(1, dt * 5);

    this.updateHud();
  }

  updateHud() {
    const p = this.player;
    this.els.lap.textContent = `${Math.min(p.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
    this.els.speed.textContent = String(Math.round(Math.abs(p.speed) * 0.32));
    this.els.time.textContent = formatTime(this.state === 'racing' || this.state === 'finished' ? this.raceTime : 0);
    const best = p.lapTimes.length ? Math.min(...p.lapTimes) : null;
    this.els.best.textContent = formatTime(best);
    this.els.pos.textContent = ordinal(this.positionOf(p));
  }

  // ---- rendering ----

  drawTrack(ctx) {
    const pts = TRACK_SAMPLES;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    };
    // Neon glow under the road.
    path();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.20)';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 26;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // Asphalt.
    path();
    ctx.strokeStyle = '#181b31';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2;
    ctx.stroke();
    path();
    ctx.strokeStyle = '#10122a';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2 - 16;
    ctx.stroke();
    // Centre dashes.
    path();
    ctx.strokeStyle = 'rgba(220, 240, 255, 0.28)';
    ctx.lineWidth = 4;
    ctx.setLineDash([30, 34]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Edge lines: offset polylines along the spline normals.
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= pts.length; i++) {
        const a = pts[i % pts.length];
        const b = pts[(i + 1) % pts.length];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const nx = Math.cos(ang + Math.PI / 2) * side * (TRACK_HALF_WIDTH - 4);
        const ny = Math.sin(ang + Math.PI / 2) * side * (TRACK_HALF_WIDTH - 4);
        if (i === 0) ctx.moveTo(a.x + nx, a.y + ny);
        else ctx.lineTo(a.x + nx, a.y + ny);
      }
      ctx.strokeStyle = side < 0 ? '#00e5ff' : '#ff2d95';
      ctx.lineWidth = 4;
      ctx.shadowColor = side < 0 ? '#00e5ff' : '#ff2d95';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Checkpoint gates: small glowing pylons at each gate.
    for (let g = 1; g < GATE_COUNT; g++) {
      const s = gateDistance(g);
      const pt = pointAt(s);
      const nx = Math.cos(pt.angle + Math.PI / 2);
      const ny = Math.sin(pt.angle + Math.PI / 2);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(pt.x + nx * side * (TRACK_HALF_WIDTH - 4), pt.y + ny * side * (TRACK_HALF_WIDTH - 4), 7, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd94d';
        ctx.shadowColor = '#ffd94d';
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    this.drawStartLine(ctx);
  }

  drawStartLine(ctx) {
    const pt = pointAt(0);
    const nx = Math.cos(pt.angle + Math.PI / 2);
    const ny = Math.sin(pt.angle + Math.PI / 2);
    const cols = 12;
    const rows = 2;
    const cellW = (TRACK_HALF_WIDTH * 2) / cols;
    const cellH = 11;
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(pt.angle);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f8ff' : '#0a0c18';
        ctx.fillRect(-TRACK_HALF_WIDTH + c * cellW, -cellH + r * cellH, cellW, cellH);
      }
    }
    ctx.restore();
  }

  drawCar(ctx, car, isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y);
    // Ground shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 6, CAR_LENGTH * 0.62, CAR_WIDTH * 0.62, car.angle, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.angle);
    // Headlight beam.
    const beam = ctx.createLinearGradient(CAR_LENGTH / 2, 0, CAR_LENGTH / 2 + 130, 0);
    beam.addColorStop(0, 'rgba(255, 244, 200, 0.30)');
    beam.addColorStop(1, 'rgba(255, 244, 200, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(CAR_LENGTH / 2, -8);
    ctx.lineTo(CAR_LENGTH / 2 + 130, -34);
    ctx.lineTo(CAR_LENGTH / 2 + 130, 34);
    ctx.lineTo(CAR_LENGTH / 2, 8);
    ctx.closePath();
    ctx.fill();
    // Body: a neon hover-car silhouette.
    ctx.shadowColor = car.glow;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0d1024';
    ctx.strokeStyle = car.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(CAR_LENGTH / 2, 0);
    ctx.lineTo(CAR_LENGTH * 0.28, -CAR_WIDTH / 2);
    ctx.lineTo(-CAR_LENGTH * 0.32, -CAR_WIDTH / 2);
    ctx.lineTo(-CAR_LENGTH / 2, -CAR_WIDTH * 0.28);
    ctx.lineTo(-CAR_LENGTH / 2, CAR_WIDTH * 0.28);
    ctx.lineTo(-CAR_LENGTH * 0.32, CAR_WIDTH / 2);
    ctx.lineTo(CAR_LENGTH * 0.28, CAR_WIDTH / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Cockpit canopy.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.ellipse(CAR_LENGTH * 0.08, 0, 11, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // Rear wing.
    ctx.fillStyle = car.color;
    ctx.fillRect(-CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 - 3, 5, CAR_WIDTH + 6);
    // Underglow.
    ctx.fillStyle = car.glow;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(0, 0, CAR_LENGTH * 0.55, CAR_WIDTH * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    if (isPlayer) {
      // Floating marker so the player's car is always easy to find.
      const bob = Math.sin(performance.now() / 280) * 3;
      ctx.save();
      ctx.translate(car.x, car.y - 44 + bob);
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(0, 10);
      ctx.lineTo(-8, -4);
      ctx.lineTo(8, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  drawMinimap() {
    const mm = this.els.minimap;
    const mctx = mm.getContext('2d');
    const W = mm.width;
    const H = mm.height;
    mctx.clearRect(0, 0, W, H);
    const pad = 12;
    const sx = (W - pad * 2) / (this.bounds.maxX - this.bounds.minX);
    const sy = (H - pad * 2) / (this.bounds.maxY - this.bounds.minY);
    const scale = Math.min(sx, sy);
    const ox = pad + ((W - pad * 2) - (this.bounds.maxX - this.bounds.minX) * scale) / 2;
    const oy = pad + ((H - pad * 2) - (this.bounds.maxY - this.bounds.minY) * scale) / 2;
    const X = (x) => ox + (x - this.bounds.minX) * scale;
    const Y = (y) => oy + (y - this.bounds.minY) * scale;
    mctx.beginPath();
    TRACK_SAMPLES.forEach((p, i) => {
      if (i === 0) mctx.moveTo(X(p.x), Y(p.y));
      else mctx.lineTo(X(p.x), Y(p.y));
    });
    mctx.closePath();
    mctx.strokeStyle = '#00e5ff';
    mctx.lineWidth = 3;
    mctx.stroke();
    // Start line tick.
    const s0 = pointAt(0);
    mctx.fillStyle = '#ffffff';
    mctx.fillRect(X(s0.x) - 4, Y(s0.y) - 4, 8, 8);
    // Cars.
    for (const car of this.cars) {
      mctx.beginPath();
      mctx.arc(X(car.x), Y(car.y), car === this.player ? 5 : 3.5, 0, Math.PI * 2);
      mctx.fillStyle = car.color;
      mctx.fill();
      if (car === this.player) {
        mctx.strokeStyle = '#ffffff';
        mctx.lineWidth = 1.5;
        mctx.stroke();
      }
    }
  }

  render() {
    const ctx = this.ctx;
    const t = performance.now() / 1000;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Camera: world → screen.
    const zoom = CAMERA_ZOOM;
    const cx = this.viewW / 2;
    const cy = this.viewH / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.camX, -this.camY);

    // Stars (twinkling backdrop).
    for (const s of this.stars) {
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t * 1.4 + s.tw);
      ctx.fillStyle = '#cfe9ff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    this.drawTrack(ctx);
    this.particles.draw(ctx);
    // Rivals first, player on top.
    for (let i = 1; i < this.cars.length; i++) this.drawCar(ctx, this.cars[i], false);
    this.drawCar(ctx, this.player, true);
    ctx.restore();

    if (this.state !== 'title') this.drawMinimap();
  }

  frame(ts) {
    const dt = Math.min(0.05, this.lastTs ? (ts - this.lastTs) / 1000 : 0.016);
    this.lastTs = ts;
    if (this.state === 'paused') {
      this.render();
      this.raf = requestAnimationFrame((t) => this.frame(t));
      return;
    }
    // On the title screen the camera slowly orbits the start line.
    if (this.state === 'title') {
      const start = pointAt(0);
      const a = ts / 9000;
      this.camX = start.x + Math.cos(a) * 260;
      this.camY = start.y + Math.sin(a) * 260;
      this.particles.update(dt);
    }
    this.update(dt);
    this.render();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  start() {
    this._pausedFrom = 'racing';
    // Remember which state pause returns to.
    const origToggle = this.togglePause.bind(this);
    this.togglePause = () => {
      if (this.state === 'racing' || this.state === 'countdown') {
        this._pausedFrom = this.state;
        this.state = 'paused';
        this.els.paused.classList.remove('hidden');
      } else if (this.state === 'paused') {
        this.state = this._pausedFrom;
        this.els.paused.classList.add('hidden');
      }
    };
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** Small read-only snapshot for automated playtests. */
  snapshot() {
    const p = this.player;
    return {
      state: this.state,
      lap: p.lap,
      lapTimes: [...p.lapTimes],
      raceTime: this.raceTime,
      speed: Math.abs(p.speed),
      x: p.x,
      y: p.y,
      finished: p.finished,
      finishTime: p.finishTime,
      position: this.positionOf(p),
      offTrack: p.offTrack,
      nextGate: p.nextGate,
      rivals: this.cars.slice(1).map((c) => ({ name: c.name, lap: c.lap, finished: c.finished, u: Math.round(c.u) })),
    };
  }
}
