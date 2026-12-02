// track.js — the NEON CIRCUIT loop: a closed Catmull-Rom spline through hand-placed
// control points, sampled into a dense polyline. All lap / checkpoint / off-track logic
// reads distances along this spline, so the road, the gates and the minimap agree.

export const TRACK_HALF_WIDTH = 92;
export const GATE_COUNT = 8;

// Control points of the circuit (world units, y grows downwards). The loop has a long
// main straight, a fast right kink, a hairpin, an S-section and a sweeping final turn.
const CONTROL_POINTS = [
  { x: 806, y: 676 },
  { x: 1755, y: 520 },
  { x: 2925, y: 559 },
  { x: 3874, y: 884 },
  { x: 4316, y: 1534 },
  { x: 4004, y: 2236 },
  { x: 3094, y: 2548 },
  { x: 2366, y: 2236 },
  { x: 2028, y: 2704 },
  { x: 1196, y: 2678 },
  { x: 611, y: 2106 },
  { x: 468, y: 1326 },
];

const SAMPLES_PER_SEGMENT = 64;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildSamples() {
  const n = CONTROL_POINTS.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let k = 0; k < SAMPLES_PER_SEGMENT; k++) {
      pts.push(catmullRom(p0, p1, p2, p3, k / SAMPLES_PER_SEGMENT));
    }
  }
  return pts;
}

// Cumulative arc length at each sample, plus the total loop length.
function buildLengths(pts) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cum.push(total);
  }
  return { cum, total };
}

const SAMPLES = buildSamples();
const { cum: CUM_LENGTH, total: TOTAL_LENGTH } = buildLengths(SAMPLES);

export const TRACK_LENGTH = TOTAL_LENGTH;
export const TRACK_SAMPLES = SAMPLES;

/** Point and heading on the centreline at arc distance s (wraps around the loop). */
export function pointAt(s) {
  const wrapped = ((s % TOTAL_LENGTH) + TOTAL_LENGTH) % TOTAL_LENGTH;
  // Binary search the sample whose cumulative length brackets `wrapped`.
  let lo = 0;
  let hi = CUM_LENGTH.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (CUM_LENGTH[mid] <= wrapped) lo = mid; else hi = mid;
  }
  const segLen = CUM_LENGTH[lo + 1] - CUM_LENGTH[lo];
  const f = segLen > 0 ? (wrapped - CUM_LENGTH[lo]) / segLen : 0;
  const a = SAMPLES[lo % SAMPLES.length];
  const b = SAMPLES[(lo + 1) % SAMPLES.length];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/** Arc distance of the gate with index i (0 is the start/finish line). */
export function gateDistance(i) {
  return (i / GATE_COUNT) * TOTAL_LENGTH;
}

/**
 * Nearest point on the centreline to (x, y). Returns the arc distance s, the signed
 * lateral distance (positive = left of travel direction) and the heading there.
 * Coarse-to-fine search: every 8th sample first, then refine around the best one.
 */
export function nearestOnTrack(x, y) {
  let best = -1;
  let bestD2 = Infinity;
  for (let i = 0; i < SAMPLES.length; i += 8) {
    const dx = SAMPLES[i].x - x;
    const dy = SAMPLES[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  for (let k = -8; k <= 8; k++) {
    const i = (best + k + SAMPLES.length) % SAMPLES.length;
    const dx = SAMPLES[i].x - x;
    const dy = SAMPLES[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  const p = SAMPLES[best];
  const q = SAMPLES[(best + 1) % SAMPLES.length];
  const segX = q.x - p.x;
  const segY = q.y - p.y;
  const segLen2 = segX * segX + segY * segY;
  let f = segLen2 > 0 ? ((x - p.x) * segX + (y - p.y) * segY) / segLen2 : 0;
  f = Math.max(0, Math.min(1, f));
  const cx = p.x + segX * f;
  const cy = p.y + segY * f;
  const s = CUM_LENGTH[best] + Math.hypot(cx - p.x, cy - p.y);
  // Signed lateral distance: cross product of travel direction and offset.
  const len = Math.hypot(segX, segY) || 1;
  const lateral = ((x - cx) * (-segY) + (y - cy) * segX) / len;
  return { s, lateral, dist: Math.abs(lateral), angle: Math.atan2(segY, segX), x: cx, y: cy };
}

/** True when the point is on the asphalt (inside the road edges). */
export function isOnTrack(x, y) {
  return nearestOnTrack(x, y).dist <= TRACK_HALF_WIDTH;
}

/** World bounds of the whole circuit, for the minimap and the backdrop. */
export function trackBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of SAMPLES) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}
