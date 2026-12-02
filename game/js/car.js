// car.js — hover-car physics and the AI rival driver. One arcade model drives the
// player car, the three rivals and the autopilot: throttle, brake, steering that bites
// harder at low speed, drag, and a heavy penalty for leaving the glowing road.

import { TRACK_HALF_WIDTH, nearestOnTrack, pointAt } from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;

const MAX_SPEED = 640;        // world units / second, on the road
const OFFTRACK_MAX_SPEED = 230;
const ACCEL = 460;
const BRAKE = 780;
const REVERSE_MAX = 170;
const DRAG = 0.22;            // per second, gentle rolling drag
const OFFTRACK_DRAG = 1.15;   // per second, gravel grabs the car

export function makeCar(opts) {
  return {
    name: opts.name,
    color: opts.color,
    glow: opts.glow,
    x: opts.x,
    y: opts.y,
    angle: opts.angle,
    speed: 0,
    steer: 0,
    offTrack: false,
    // Race progress, measured along the spline so positions stay honest.
    lap: 1,
    nextGate: 1,
    progress: 0,
    lapStart: 0,
    lapTimes: [],
    finished: false,
    finishTime: 0,
    // AI tuning (rivals only).
    cruiseSpeed: opts.cruiseSpeed ?? MAX_SPEED,
    laneOffset: opts.laneOffset ?? 0,
    wobbleSeed: opts.wobbleSeed ?? 0,
  };
}

/** Place a car on the start grid, just behind the start/finish line. */
export function placeOnGrid(car, slot) {
  const start = pointAt(-60 - slot * 70);
  const nx = Math.cos(start.angle + Math.PI / 2);
  const ny = Math.sin(start.angle + Math.PI / 2);
  const lane = (slot % 2 === 0 ? -1 : 1) * 34;
  car.x = start.x + nx * lane;
  car.y = start.y + ny * lane;
  car.angle = start.angle;
  car.speed = 0;
  car.lap = 1;
  car.nextGate = 1;
  car.progress = 0;
  car.lapTimes = [];
  car.finished = false;
  car.finishTime = 0;
}

/**
 * One physics step. `input` is { throttle: 0..1, brake: 0..1, steer: -1..1 }.
 * Returns nothing; mutates the car.
 */
export function stepCar(car, input, dt) {
  const near = nearestOnTrack(car.x, car.y);
  car.offTrack = near.dist > TRACK_HALF_WIDTH;
  const topSpeed = car.offTrack ? OFFTRACK_MAX_SPEED : MAX_SPEED;

  if (input.throttle > 0) {
    car.speed += ACCEL * input.throttle * dt;
  }
  if (input.brake > 0) {
    if (car.speed > 5) car.speed -= BRAKE * input.brake * dt;
    else car.speed -= ACCEL * 0.55 * input.brake * dt; // reverse
  }
  // Drag: light on the road, heavy in the gravel.
  const drag = car.offTrack ? OFFTRACK_DRAG : DRAG;
  car.speed -= car.speed * drag * dt;
  if (car.speed > topSpeed) car.speed = Math.max(topSpeed, car.speed - 900 * dt);
  if (car.speed < -REVERSE_MAX) car.speed = -REVERSE_MAX;
  if (Math.abs(car.speed) < 2 && input.throttle === 0 && input.brake === 0) car.speed = 0;

  // Steering bites less the faster the car goes, so high speed stays stable.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 240);
  const turnRate = (2.9 / (1 + Math.abs(car.speed) / 420)) * speedFactor;
  const direction = car.speed >= 0 ? 1 : -1;
  car.angle += input.steer * turnRate * direction * dt;
  car.steer = input.steer;

  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;

  // Track progress for laps and positions: the arc distance along the spline.
  // Combined with the lap count it stays monotonic across the start line.
  const now = nearestOnTrack(car.x, car.y);
  car.progress = now.s;
  car._near = now;
}

/**
 * AI / autopilot input: steer toward a point a little way ahead on the centreline,
 * throttle when the nose is roughly on line, brake for sharp corners.
 */
export function driveLineInput(car, dt, targetSpeed) {
  const near = nearestOnTrack(car.x, car.y);
  const lookAhead = 130 + Math.abs(car.speed) * 0.35;
  const target = pointAt(near.s + lookAhead);
  // Rivals hold their own lane; the autopilot holds the centre.
  const nx = Math.cos(target.angle + Math.PI / 2);
  const ny = Math.sin(target.angle + Math.PI / 2);
  const tx = target.x + nx * car.laneOffset;
  const ty = target.y + ny * car.laneOffset;
  const desired = Math.atan2(ty - car.y, tx - car.x);
  let diff = desired - car.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, diff * 2.4));
  // Brake when the corner ahead is sharp or the nose is well off line.
  const ahead = pointAt(near.s + lookAhead + 120);
  let turn = ahead.angle - target.angle;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  const sharp = Math.abs(turn) > 0.55;
  const wantSpeed = sharp ? Math.min(targetSpeed, 330) : targetSpeed;
  const throttle = car.speed < wantSpeed && Math.abs(diff) < 1.1 ? 1 : 0;
  const brake = (car.speed > wantSpeed + 30 || Math.abs(diff) > 1.4) ? 1 : 0;
  return { throttle, brake, steer };
}
