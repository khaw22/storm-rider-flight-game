// STORM RIDER presentation: chase-view canvas rendering, lit instrument HUD,
// keyboard/mouse flight controls, title and end panels, deterministic
// screenshot scenes, and window.__SR hooks for headless playtests.
import {
  COURSE, STORM, ZONE_NAMES, createRun, stepRun, resolveRing,
  streakMultiplier, instruments, clamp,
} from './engine.js';
import {
  toggleMute, isMuted, soundThread, soundNearMiss, soundSurge,
  soundWind, soundCrash, soundFinish,
} from './audio.js';

const W = 1280;
const H = 720;
const HORIZON = 308;

const ZONE_PALETTES = [
  { skyTop: '#7fb2e8', skyBot: '#f6d9a8', far: '#8fa8c8', near: '#5d7d5a', fieldA: '#7fae5f', fieldB: '#c9b458', sea: '#3f7fbf', chip: '#f6d9a8' },
  { skyTop: '#3f9db5', skyBot: '#bfe8dd', far: '#4d8a96', near: '#3f6e5e', fieldA: '#5f9e6e', fieldB: '#a8b45e', sea: '#2f6f9f', chip: '#7fd8c8' },
  { skyTop: '#5a6d8f', skyBot: '#a9b6c9', far: '#5d6f8a', near: '#46586b', fieldA: '#5c7355', fieldB: '#7d8464', sea: '#3a5a7d', chip: '#a9b6c9' },
  { skyTop: '#e08a4e', skyBot: '#f7c873', far: '#9a6a5e', near: '#6e4f3f', fieldA: '#8a7a45', fieldB: '#b58a4e', sea: '#7d5a6e', chip: '#f7c873' },
  { skyTop: '#6e4e9e', skyBot: '#c98ad9', far: '#5e4e7d', near: '#43365e', fieldA: '#5e5e7d', fieldB: '#7d6e9e', sea: '#4e3a7d', chip: '#c98ad9' },
  { skyTop: '#3a1420', skyBot: '#8f2e2e', far: '#4e1e28', near: '#2e1218', fieldA: '#4e2e28', fieldB: '#6e3a2e', sea: '#2e1e3a', chip: '#ff8a5c' },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const titlePanel = document.getElementById('title-panel');
const endPanel = document.getElementById('end-panel');
const endTitle = document.getElementById('end-title');
const endGrade = document.getElementById('end-grade');
const endStats = document.getElementById('end-stats');

const routeMap = document.getElementById('route-map');
ZONE_NAMES.forEach((name, i) => {
  const chip = document.createElement('span');
  chip.className = 'zone-chip';
  chip.style.background = ZONE_PALETTES[i].chip;
  chip.textContent = `${i + 1}. ${name}`;
  routeMap.appendChild(chip);
});

let run = createRun(20261219);
let keys = {};
let drag = null;
let trail = [];
let lastRingIndex = 0;
let lastResultSeen = null;

const shotParam = (typeof window !== 'undefined' && window.__SHOT)
  || new URLSearchParams(location.search).get('shot');

function startRun(seed) {
  run = createRun(seed || 20261219);
  run.phase = 'playing';
  trail = [];
  lastRingIndex = 0;
  lastResultSeen = null;
  titlePanel.style.display = 'none';
  endPanel.hidden = true;
}

function showEnd() {
  const won = run.phase === 'finished';
  endTitle.textContent = won ? 'FRONT OUTRUN' : (run.failReason === 'storm' ? 'SWALLOWED BY THE FRONT' : 'RING MISSED — DOWN');
  endGrade.textContent = run.grade || 'C';
  const inst = instruments(run);
  endStats.innerHTML =
    `Rings threaded: <b>${run.threaded} / ${COURSE.ringCount}</b> &nbsp;·&nbsp; Near-misses: <b>${run.nearMisses}</b><br>` +
    `Best streak: <b>${run.bestStreak}</b> &nbsp;·&nbsp; Score: <b>${run.score}</b><br>` +
    `Final storm distance: <b>${Math.max(0, run.frontGap).toFixed(2)}</b> &nbsp;·&nbsp; ALT ${inst.altFt} ft · SPD ${inst.spdKt} kt · HDG ${String(inst.hdgDeg).padStart(3, '0')}°`;
  endPanel.hidden = false;
  titlePanel.style.display = 'none';
}

document.getElementById('start-btn').addEventListener('click', () => startRun());
document.getElementById('again-btn').addEventListener('click', () => startRun());

window.addEventListener('keydown', (e) => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === 'Enter') {
    if (run.phase === 'title' || run.phase === 'finished' || run.phase === 'crashed') startRun();
  }
  if (e.key.toLowerCase() === 'm') toggleMute();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.dx = (e.clientX - drag.x) / 120;
  drag.dy = (e.clientY - drag.y) / 120;
});
window.addEventListener('pointerup', () => { drag = null; });

function readInput() {
  let steerX = 0;
  let steerY = 0;
  if (keys['arrowleft'] || keys['a']) steerX -= 1;
  if (keys['arrowright'] || keys['d']) steerX += 1;
  if (keys['arrowup'] || keys['w']) steerY += 1;
  if (keys['arrowdown'] || keys['s']) steerY -= 1;
  if (drag && drag.dx !== undefined) {
    steerX += clamp(drag.dx, -1, 1);
    steerY -= clamp(drag.dy, -1, 1);
  }
  return {
    steerX: clamp(steerX, -1, 1),
    steerY: clamp(steerY, -1, 1),
    boost: !!keys['shift'],
    brake: !!keys[' '],
  };
}

function ringScreenPos(ring, depth) {
  // depth 0 = next ring (largest), 1, 2 = farther rings.
  const scale = [1, 0.55, 0.32][depth] || 0.2;
  const cx = W / 2 + (ring.x - 0.5) * 980 * scale;
  const cy = HORIZON + 40 + (0.55 - ring.y) * 560 * scale;
  const r = ring.gap * 620 * scale;
  return { cx, cy, r };
}

function gliderScreenPos() {
  return {
    x: W / 2 + (run.px - 0.5) * 980,
    y: HORIZON + 40 + (0.55 - run.py) * 560,
  };
}

function trailColor() {
  if (run.streak >= 5) return '#ff4b3a';
  if (run.streak >= 2) return '#ffd25a';
  return '#ffffff';
}

function drawSky(pal) {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON + 30);
  g.addColorStop(0, pal.skyTop);
  g.addColorStop(1, pal.skyBot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HORIZON + 30);
  // Sun disc with glow.
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(1060, 96, 44, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.25;
  ctx.beginPath(); ctx.arc(1060, 96, 84, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawMountains(pal, scroll) {
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = layer === 0 ? pal.far : pal.near;
    ctx.beginPath();
    ctx.moveTo(0, HORIZON + 26);
    const base = HORIZON + 26 - layer * 6;
    for (let x = 0; x <= W; x += 32) {
      const n = Math.sin((x + scroll * (0.12 + layer * 0.1)) * 0.011 + layer * 2.1)
        + 0.6 * Math.sin((x + scroll * 0.2) * 0.027 + layer);
      const peak = base - (layer === 0 ? 86 : 52) * (0.5 + 0.5 * n / 1.6);
      ctx.lineTo(x, peak);
    }
    ctx.lineTo(W, HORIZON + 26);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTerrain(pal, scroll, zone) {
  // Ground plane below the horizon: sea band, patchwork fields, runway.
  ctx.fillStyle = pal.sea;
  ctx.fillRect(0, HORIZON + 24, W, 46);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 26; i++) {
    const x = ((i * 173 + scroll * 0.6) % (W + 60)) - 30;
    ctx.fillRect(x, HORIZON + 32 + (i % 4) * 8, 34, 3);
  }
  const rows = 7;
  for (let r = 0; r < rows; r++) {
    const t = r / rows;
    const y0 = HORIZON + 70 + Math.pow(t, 1.7) * (H - HORIZON - 70);
    const y1 = HORIZON + 70 + Math.pow((r + 1) / rows, 1.7) * (H - HORIZON - 70);
    const cols = 8;
    for (let c = 0; c < cols; c++) {
      const spread = 0.5 + t * 1.9;
      const x0 = W / 2 + (c / cols - 0.5) * W * spread + ((scroll * (0.4 + t)) % 90) * (c % 2 ? 1 : -1) * 0.2;
      const x1 = W / 2 + ((c + 1) / cols - 0.5) * W * spread;
      ctx.fillStyle = (r + c) % 2 === 0 ? pal.fieldA : pal.fieldB;
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1 + (x1 - W / 2) * 0.12, y1); ctx.lineTo(x0 + (x0 - W / 2) * 0.12, y1);
      ctx.closePath(); ctx.fill();
    }
  }
  // Runway strip receding to the horizon (zone 1 landmark, fades later).
  if (zone <= 1) {
    ctx.fillStyle = '#3c4450';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 130, H); ctx.lineTo(W / 2 - 16, HORIZON + 74);
    ctx.lineTo(W / 2 + 16, HORIZON + 74); ctx.lineTo(W / 2 + 130, H);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f4f7ff';
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const y = HORIZON + 84 + Math.pow(t, 1.6) * (H - HORIZON - 100);
      ctx.fillRect(W / 2 - 3 - t * 5, y, 6 + t * 10, 4 + t * 12);
    }
  }
}

function drawStormWalls() {
  const closeness = clamp(1 - run.frontGap / STORM.frontStart, 0, 1);
  const wallW = 40 + closeness * 240;
  for (const side of [0, 1]) {
    const x0 = side === 0 ? 0 : W - wallW;
    const g = ctx.createLinearGradient(x0, 0, side === 0 ? wallW : W - wallW, 0);
    g.addColorStop(0, 'rgba(16,12,28,0.96)');
    g.addColorStop(1, 'rgba(16,12,28,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, wallW, H);
    for (let i = 0; i < 9; i++) {
      const cy = 10 + i * 84 + Math.sin(run.time * 1.3 + i * 1.7) * 8;
      const cx = side === 0 ? wallW * 0.3 + (i % 2) * 26 : W - wallW * 0.3 - (i % 2) * 26;
      const r = 78 - closeness * 14;
      const puff = ctx.createRadialGradient(cx, cy, 6, cx, cy, r);
      puff.addColorStop(0, 'rgba(46,36,74,0.92)');
      puff.addColorStop(1, 'rgba(46,36,74,0)');
      ctx.fillStyle = puff;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (closeness > 0.55) {
    ctx.fillStyle = 'rgba(255,75,58,0.10)';
    ctx.fillRect(0, 0, W, H);
  }
}

function drawRing(ring, depth, active) {
  const { cx, cy, r } = ringScreenPos(ring, depth);
  ctx.save();
  ctx.lineWidth = active ? 16 : 9;
  ctx.strokeStyle = ring.passed ? 'rgba(120,255,170,0.75)' : (active ? '#ffd25a' : 'rgba(255,210,90,0.55)');
  ctx.shadowColor = active ? '#ffb52e' : 'transparent';
  ctx.shadowBlur = active ? 26 : 0;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2); ctx.stroke();
  // Rim markers so the near-miss edge reads at a glance.
  ctx.fillStyle = '#ff8a5c';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, active ? 7 : 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  if (active) {
    ctx.save();
    ctx.font = '700 20px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 6;
    // Cover shot: label below the ring so it clears the title subtitle.
    ctx.fillText(`RING ${ring.index + 1} / ${COURSE.ringCount}`, cx, shotParam === 'cover' ? cy + r + 30 : cy - r + 38);
    ctx.restore();
  }
}

function drawGlider() {
  const p = gliderScreenPos();
  const bank = clamp(run.vx * 0.7 + (run.windTelegraph ? run.windTelegraph.dir * 0.18 : 0), -0.7, 0.7);
  // Trail (frozen in screenshot scenes so the prefilled ribbon holds)
  if (!shotParam) {
    trail.push({ x: p.x, y: p.y + 16 });
    if (trail.length > 26) trail.shift();
  }
  // Ground shadow sells the altitude.
  ctx.save();
  ctx.fillStyle = 'rgba(10,10,20,0.35)';
  ctx.beginPath(); ctx.ellipse(p.x, H - 96, 90, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.strokeStyle = trailColor();
  ctx.shadowColor = trailColor();
  ctx.shadowBlur = run.streak >= 2 ? 14 : 0;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  trail.forEach((t, i) => { if (i === 0) ctx.moveTo(t.x, t.y); else ctx.lineTo(t.x, t.y); });
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(bank);
  // Wings
  ctx.fillStyle = '#e8eefc';
  ctx.strokeStyle = '#22304d'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-118, 16); ctx.lineTo(-14, -4); ctx.lineTo(14, -4); ctx.lineTo(118, 16);
  ctx.lineTo(96, 26); ctx.lineTo(-96, 26); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff8a5c';
  ctx.fillRect(-118, 14, 26, 10); ctx.fillRect(92, 14, 26, 10);
  // Fuselage + tail
  ctx.fillStyle = '#f4f7ff';
  ctx.beginPath(); ctx.ellipse(0, 6, 17, 34, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffd25a';
  ctx.beginPath(); ctx.moveTo(-30, 34); ctx.lineTo(30, 34); ctx.lineTo(16, 46); ctx.lineTo(-16, 46); ctx.closePath(); ctx.fill(); ctx.stroke();
  // Lit canopy + instruments glow
  ctx.fillStyle = '#7fd8ff';
  ctx.beginPath(); ctx.ellipse(0, -6, 10, 15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe98a';
  ctx.beginPath(); ctx.arc(-6, 8, 3, 0, Math.PI * 2); ctx.arc(6, 8, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Near-miss burst
  if (run.burst > 0.05) {
    ctx.save();
    ctx.globalAlpha = run.burst;
    ctx.strokeStyle = '#ffd25a'; ctx.lineWidth = 5;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + run.time * 2;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(a) * 40, p.y + Math.sin(a) * 40);
      ctx.lineTo(p.x + Math.cos(a) * (70 + (1 - run.burst) * 60), p.y + Math.sin(a) * (70 + (1 - run.burst) * 60));
      ctx.stroke();
    }
    ctx.font = '900 34px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd25a';
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 8;
    ctx.fillText(`NEAR-MISS x${streakMultiplier(run.streak)}`, p.x, p.y + 124);
    ctx.restore();
  }
}

function drawRain(zone) {
  if (zone < 2 && run.surgeLeft <= 0) return;
  const density = zone >= 4 || run.surgeLeft > 0 ? 130 : 70;
  ctx.save();
  ctx.strokeStyle = 'rgba(190,215,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < density; i++) {
    const x = (i * 97 + run.time * 320) % W;
    const y = (i * 61 + run.time * 620) % H;
    ctx.moveTo(x, y); ctx.lineTo(x - 8, y + 22);
  }
  ctx.stroke();
  ctx.restore();
}

function instrumentBox(x, label, value, unit) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,14,28,0.82)';
  ctx.strokeStyle = '#ffd25a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, 14, 172, 64, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9fd8ff';
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 12, 36);
  ctx.fillStyle = '#ffe98a';
  ctx.font = '900 30px "Segoe UI", sans-serif';
  ctx.fillText(`${value} ${unit}`, x + 12, 68);
  ctx.restore();
}

function drawHud() {
  const inst = instruments(run);
  instrumentBox(16, 'ALTITUDE', inst.altFt.toLocaleString('en-US'), 'ft');
  instrumentBox(198, 'SPEED', inst.spdKt, 'kt');
  instrumentBox(380, 'HEADING', String(inst.hdgDeg).padStart(3, '0'), 'deg');

  // Storm distance meter
  const mx = 880; const mw = 384;
  ctx.save();
  ctx.fillStyle = 'rgba(8,14,28,0.82)';
  ctx.strokeStyle = '#ff8a5c'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(mx, 14, mw, 64, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffb59f';
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`STORM FRONT  ${Math.max(0, run.frontGap).toFixed(2)}`, mx + 12, 36);
  const frac = clamp(run.frontGap / STORM.frontStart, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(mx + 12, 46, mw - 24, 16);
  ctx.fillStyle = frac < 0.3 ? '#ff4b3a' : frac < 0.55 ? '#ffb52e' : '#7fe8a8';
  ctx.fillRect(mx + 12, 46, (mw - 24) * frac, 16);
  ctx.restore();

  // Streak + score strip
  ctx.save();
  ctx.fillStyle = 'rgba(8,14,28,0.78)';
  ctx.beginPath(); ctx.roundRect(16, H - 64, 560, 50, 10); ctx.fill();
  ctx.font = '900 26px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = trailColor();
  ctx.fillText(`STREAK ${run.streak}  x${streakMultiplier(run.streak)}`, 30, H - 30);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`SCORE ${run.score}`, 330, H - 30);
  ctx.fillStyle = 'rgba(8,14,28,0.78)';
  ctx.beginPath(); ctx.roundRect(W - 420, H - 64, 404, 50, 10); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`RINGS ${run.threaded}/${COURSE.ringCount}  ·  ${ZONE_NAMES[run.zoneSeen < 0 ? 0 : run.zoneSeen]}`, W - 404, H - 30);
  ctx.restore();

  // Wind telegraph (suppressed on the cover shot so the title block stays clean)
  if (run.windTelegraph && shotParam !== 'cover') {
    const dir = run.windTelegraph.dir;
    ctx.save();
    ctx.fillStyle = '#7fd8ff';
    ctx.font = '900 30px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 6;
    ctx.fillText(dir > 0 ? 'WIND >>>' : '<<< WIND', W / 2, 118);
    ctx.font = '900 44px "Segoe UI", sans-serif';
    ctx.fillText(dir > 0 ? '→ → →' : '← ← ←', W / 2, 164);
    ctx.restore();
  }
  if (run.surgeLeft > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,75,58,0.9)';
    ctx.font = '900 46px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 10;
    ctx.fillText('⚠ STORM SURGE ⚠', W / 2, 216);
    ctx.restore();
  }
  if (run.zoneBanner > 0 && run.zoneSeen >= 0) {
    ctx.save();
    ctx.globalAlpha = clamp(run.zoneBanner, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 40px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 8;
    ctx.fillText(`ZONE ${run.zoneSeen + 1} — ${ZONE_NAMES[run.zoneSeen].toUpperCase()}`, W / 2, 632);
    ctx.restore();
  }
  if (isMuted()) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '700 16px "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('MUTED (M)', W - 18, 104);
    ctx.restore();
  }
}

function drawCoverTitle() {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffd25a';
  ctx.font = '900 92px "Segoe UI", sans-serif';
  ctx.fillText('STORM RIDER', W / 2, 172);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 30px "Segoe UI", sans-serif';
  ctx.fillText('48 rings · 14 wind shifts · 5 storm surges', W / 2, 216);
  ctx.fillStyle = '#ff8a5c';
  ctx.font = '900 32px "Segoe UI", sans-serif';
  ctx.fillText('Safe flight loses: shave the ring edge or the storm takes you.', W / 2, 258);
  ctx.restore();
}

function render() {
  const zone = run.zoneSeen < 0 ? 0 : run.zoneSeen;
  const pal = ZONE_PALETTES[zone];
  const scroll = run.time * 90;
  drawSky(pal);
  drawMountains(pal, scroll);
  drawTerrain(pal, scroll, zone);
  drawStormWalls();
  if (run.phase === 'playing' || run.phase === 'title') {
    for (let d = 2; d >= 0; d--) {
      const ring = run.course.rings[run.ringIndex + d];
      if (ring) drawRing(ring, d, d === 0);
    }
  }
  // End screen: hide the glider (and its trail) so the end panel reads clean.
  if (run.phase === 'playing' || run.phase === 'title') drawGlider();
  drawRain(zone);
  if (run.phase !== 'title') drawHud();
  if (shotParam === 'cover') drawCoverTitle();
}

function onRingResolved() {
  if (run.ringIndex === lastRingIndex && run.phase === 'playing') return;
  if (run.lastResult === 'near') soundNearMiss(run.streak);
  else if (run.lastResult === 'center') soundThread();
  else if (run.lastResult === 'surge') soundSurge();
  lastRingIndex = run.ringIndex;
  if (run.phase === 'crashed') { soundCrash(); showEnd(); }
  if (run.phase === 'finished') { soundFinish(); showEnd(); }
}

let lastTs = 0;
let windSoundedFor = -1;
function frame(ts) {
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  if (run.phase === 'playing' && !shotParam) {
    stepRun(run, readInput(), dt);
    if (run.windTelegraph && windSoundedFor !== run.ringIndex) {
      windSoundedFor = run.ringIndex;
      soundWind();
    }
    onRingResolved();
  }
  render();
  requestAnimationFrame(frame);
}

// Deterministic screenshot scenes: freeze a composed state, no stepping.
function setupShot(name) {
  startRun(20261219);
  const place = (ringIndex, opts) => {
    run.ringIndex = ringIndex;
    run.zoneSeen = run.course.rings[ringIndex].zone;
    const ring = run.course.rings[ringIndex];
    run.px = ring.x + (opts.edge || 0);
    run.py = ring.y + (opts.lift || 0);
    run.vx = opts.vx || 0.35;
    run.vy = 0;
    run.throttle = 0.78;
    run.time = opts.time || 14;
    run.threaded = ringIndex;
    run.nearMisses = opts.near || 6;
    run.streak = opts.streak || 0;
    run.bestStreak = Math.max(run.bestStreak, run.streak);
    run.score = opts.score || 420;
    run.frontGap = opts.front ?? 1.2;
    run.burst = opts.burst || 0;
    run.surgeLeft = opts.surge || 0;
    run.zoneBanner = opts.banner || 0;
    run.windTelegraph = opts.wind ? { dir: 1, strength: 0.8 } : null;
    run.wind = opts.wind ? 0.5 : 0;
    trail = [];
    const p = gliderScreenPos();
    for (let i = 24; i >= 0; i--) {
      trail.push({ x: p.x - i * 9, y: p.y + 16 + Math.sin(i * 0.55) * 7 + i * 1.1 });
    }
  };
  if (name === 'cover') {
    place(10, { edge: 0.115, streak: 3, burst: 0.9, front: 1.05, wind: true, score: 310, near: 5 });
  } else if (name === 'rain') {
    place(18, { edge: 0.09, streak: 5, front: 1.35, wind: true, score: 640, near: 11, banner: 1.4 });
  } else if (name === 'surge') {
    place(34, { edge: -0.07, streak: 2, front: 0.5, surge: 3, score: 980, near: 17 });
  } else if (name === 'finish') {
    place(47, { streak: 6, front: 1.6, score: 1640, near: 24 });
    run.threaded = COURSE.ringCount;
    run.phase = 'finished';
    run.grade = 'S';
    showEnd();
  }
  render();
}

if (shotParam) {
  setupShot(shotParam);
} else {
  titlePanel.style.display = '';
}
requestAnimationFrame(frame);

// Headless playtest hooks.
window.__SR = {
  get run() { return run; },
  start: () => startRun(),
  step: (n, input) => {
    for (let i = 0; i < n; i++) stepRun(run, input || { steerX: 0, steerY: 0 }, 1 / 60);
    onRingResolved();
    render();
    return { phase: run.phase, ringIndex: run.ringIndex, threaded: run.threaded, nearMisses: run.nearMisses, streak: run.streak, frontGap: run.frontGap, score: run.score };
  },
  aimAt: (edge) => {
    const ring = run.course.rings[run.ringIndex];
    run.px = ring.x + (edge || 0);
    run.py = ring.y;
    run.vx = 0; run.vy = 0;
  },
  resolve: () => { resolveRing(run, run.course.rings[run.ringIndex]); onRingResolved(); render(); },
  state: () => ({ phase: run.phase, ringIndex: run.ringIndex, zone: run.zoneSeen, threaded: run.threaded, nearMisses: run.nearMisses, streak: run.streak, bestStreak: run.bestStreak, frontGap: run.frontGap, surgeLeft: run.surgeLeft, grade: run.grade, failReason: run.failReason }),
};
