// STORM RIDER engine: seeded course generation and the storm-front economy.
// Pure logic only — no DOM, no rendering — so Node can import it and prove
// the course inventory (48 rings, 6 zones, 14 wind shifts, 5 surges) and the
// safe-flight-loses dilemma before a single pixel is drawn.

export const COURSE = {
  zones: 6,
  ringsPerZone: 8,
  ringCount: 48,
  windShifts: 14,
  surges: 5,
  surgeGates: [6, 15, 24, 33, 42],
  gapStart: 0.34,
  gapStep: 0.028,
};

export const STORM = {
  frontStart: 2.4,
  frontClose: 0.16,
  pushCenter: 0.10,
  pushNearMiss: 0.45,
  surgeHit: 0.35,
  nearBand: 0.045,
};

export const ZONE_NAMES = [
  'Calm Shelf',
  'Crosswind Belt',
  'Rain Wall',
  'Narrow Pass',
  'Surge Alley',
  "Front's Teeth",
];

export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gapForZone(zone) {
  return COURSE.gapStart - zone * COURSE.gapStep;
}

export function streakMultiplier(streak) {
  if (streak >= 5) return 5;
  if (streak >= 3) return 3;
  if (streak >= 2) return 2;
  return 1;
}

// A ring sits at (x, y) in normalised course space: x runs left-to-right
// across the sky, y is altitude. The glider must cross inside `gap` of the
// ring centre; within STORM.nearBand of the rim it counts as a near-miss.
export function generateCourse(seed) {
  const rand = makeRng(seed);
  const rings = [];
  let x = 0.5;
  let y = 0.55;
  for (let zone = 0; zone < COURSE.zones; zone++) {
    for (let r = 0; r < COURSE.ringsPerZone; r++) {
      x = clamp(x + (rand() - 0.5) * 0.52, 0.16, 0.84);
      y = clamp(y + (rand() - 0.5) * 0.42, 0.22, 0.82);
      rings.push({
        index: rings.length,
        zone,
        x,
        y,
        gap: gapForZone(zone),
        passed: false,
        result: null,
      });
    }
  }
  const windShifts = [];
  for (let i = 0; i < COURSE.windShifts; i++) {
    windShifts.push({
      atRing: Math.floor(rand() * rings.length),
      dir: rand() < 0.5 ? -1 : 1,
      strength: 0.4 + rand() * 0.8,
    });
  }
  windShifts.sort((a, b) => a.atRing - b.atRing);
  const surges = COURSE.surgeGates.map((atRing) => ({ atRing, hit: STORM.surgeHit }));
  return { rings, windShifts, surges };
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function createRun(seed) {
  const course = generateCourse(seed);
  return {
    seed,
    course,
    phase: 'title',
    ringIndex: 0,
    // Glider state in normalised space; altitude/speed/heading derive from it.
    px: 0.5,
    py: 0.55,
    vx: 0,
    vy: 0,
    throttle: 0.62,
    wind: 0,
    windTelegraph: null,
    surgeLeft: 0,
    frontGap: STORM.frontStart,
    score: 0,
    threaded: 0,
    nearMisses: 0,
    streak: 0,
    bestStreak: 0,
    lastResult: null,
    burst: 0,
    zoneBanner: 0,
    zoneSeen: -1,
    failReason: null,
    grade: null,
    time: 0,
    ringTimer: 0,
  };
}

// Seconds between rings at cruise; throttle shortens it, brake lengthens it.
export function ringInterval(run) {
  return 2.6 - run.throttle * 1.1;
}

// One simulation step. input = { steerX, steerY, boost, brake } in -1..1.
export function stepRun(run, input, dt) {
  if (run.phase !== 'playing') return run;
  run.time += dt;
  const ring = run.course.rings[run.ringIndex];
  if (!ring) return finishRun(run);

  if (ring.zone !== run.zoneSeen) {
    run.zoneSeen = ring.zone;
    run.zoneBanner = 2.2;
  }
  run.zoneBanner = Math.max(0, run.zoneBanner - dt);
  run.burst = Math.max(0, run.burst - dt * 1.6);

  // Wind: telegraph one second before the shift lands.
  const shift = run.course.windShifts.find((s) => s.atRing === run.ringIndex);
  run.windTelegraph = null;
  if (shift && run.ringTimer < ringInterval(run) - 1) {
    run.windTelegraph = shift;
  }
  if (shift && run.ringTimer >= ringInterval(run) - 1) {
    run.wind = shift.dir * shift.strength;
  }

  // Steering: damped springs toward the pilot's aim, wind pushes sideways.
  const steerX = clamp(input.steerX || 0, -1, 1);
  const steerY = clamp(input.steerY || 0, -1, 1);
  run.vx += (steerX * 2.6 + run.wind * 0.22 - run.vx * 2.6) * dt;
  run.vy += (steerY * 2.3 - run.vy * 2.6) * dt;
  run.px = clamp(run.px + run.vx * dt, 0.03, 0.97);
  run.py = clamp(run.py + run.vy * dt, 0.06, 0.94);
  if (input.boost) run.throttle = clamp(run.throttle + dt * 0.8, 0.35, 1);
  if (input.brake) run.throttle = clamp(run.throttle - dt * 0.8, 0.35, 1);

  // The storm front creeps closer the whole flight; surges spike it.
  const surgeFactor = run.surgeLeft > 0 ? 1.9 : 1;
  run.frontGap -= (STORM.frontClose / ringInterval(run)) * surgeFactor * dt;
  if (run.frontGap <= 0) return failRun(run, 'storm');

  run.ringTimer += dt;
  if (run.ringTimer >= ringInterval(run)) {
    run.ringTimer = 0;
    resolveRing(run, ring);
  }
  return run;
}

export function resolveRing(run, ring) {
  const dx = run.px - ring.x;
  const dy = run.py - ring.y;
  const off = Math.hypot(dx, dy);
  const half = ring.gap / 2;
  if (off > half) {
    ring.result = 'miss';
    return failRun(run, 'ring');
  }
  ring.passed = true;
  run.threaded++;
  const edgeDist = half - off;
  if (edgeDist < STORM.nearBand) {
    ring.result = 'near';
    run.nearMisses++;
    run.streak++;
    run.bestStreak = Math.max(run.bestStreak, run.streak);
    run.score += 25 * streakMultiplier(run.streak);
    run.frontGap += STORM.pushNearMiss;
    run.burst = 1;
    run.lastResult = 'near';
  } else {
    ring.result = 'center';
    run.streak = 0;
    run.score += 10;
    run.frontGap += STORM.pushCenter;
    run.lastResult = 'center';
  }
  const surge = run.course.surges.find((s) => s.atRing === ring.index);
  if (surge) {
    run.frontGap -= surge.hit;
    run.surgeLeft = 3;
    run.lastResult = 'surge';
  } else if (run.surgeLeft > 0) {
    run.surgeLeft--;
  }
  run.ringIndex++;
  if (run.frontGap <= 0) return failRun(run, 'storm');
  if (run.ringIndex >= run.course.rings.length) return finishRun(run);
  return run;
}

export function finishRun(run) {
  run.phase = 'finished';
  run.grade = gradeFor(run);
  return run;
}

export function failRun(run, reason) {
  run.phase = 'crashed';
  run.failReason = reason;
  run.grade = gradeFor(run);
  return run;
}

export function gradeFor(run) {
  const ratio = run.threaded / COURSE.ringCount;
  if (run.phase === 'finished' && run.bestStreak >= 6 && run.frontGap > 1.2) return 'S';
  if (run.phase === 'finished' && run.bestStreak >= 4) return 'A';
  if (ratio >= 0.6) return 'B';
  return 'C';
}

// Instrument readings derived from the simulation state.
export function instruments(run) {
  const altFt = Math.round(400 + run.py * 2600);
  const spdKt = Math.round(38 + run.throttle * 74 + Math.abs(run.vx) * 6);
  const hdgDeg = Math.round(((run.vx * 38 + run.wind * 9) % 360 + 360) % 360);
  return { altFt, spdKt, hdgDeg };
}
