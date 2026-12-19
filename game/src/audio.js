// STORM RIDER sound: tiny WebAudio bleeps, no assets, mutable with M.
let ctx = null;
let muted = false;

function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function blip(freq, dur, type, gain) {
  if (muted) return;
  const ac = ensureCtx();
  if (!ac) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type || 'sine';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(gain || 0.08, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  osc.connect(g).connect(ac.destination);
  osc.start();
  osc.stop(ac.currentTime + dur);
}

export function toggleMute() {
  muted = !muted;
  return muted;
}

export function isMuted() {
  return muted;
}

export function soundThread() {
  blip(660, 0.12, 'sine', 0.07);
}

export function soundNearMiss(streak) {
  blip(880 + streak * 60, 0.16, 'triangle', 0.1);
  blip(1320 + streak * 60, 0.2, 'sine', 0.05);
}

export function soundSurge() {
  blip(180, 0.4, 'sawtooth', 0.06);
}

export function soundWind() {
  blip(440, 0.2, 'sine', 0.04);
}

export function soundCrash() {
  blip(120, 0.5, 'sawtooth', 0.12);
}

export function soundFinish() {
  blip(523, 0.18, 'triangle', 0.08);
  setTimeout(() => blip(784, 0.22, 'triangle', 0.08), 140);
  setTimeout(() => blip(1046, 0.3, 'triangle', 0.08), 300);
}
