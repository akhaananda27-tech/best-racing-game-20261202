// Skynzy Grand Prix — a complete top-down circuit racer.
// Static files only, no network. Canvas 2D. Keyboard + mouse.
// 3 laps around a closed circuit vs 3 AI cars, with lap counter,
// speedometer, position, best-lap times, chequered finish and a minimap.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 800;

// ---------------------------------------------------------------- track ----
const CONTROL = [
  [205, 185], [430, 118], [705, 108], [955, 142], [1108, 248],
  [1132, 425], [1100, 570], [980, 690], [780, 720], [625, 662],
  [480, 722], [298, 682], [168, 558], [142, 382],
];
const TRACK_HALF = 46;   // half width of the asphalt
const WALL = 30;         // shoulder beyond the asphalt before the wall

// Closed Catmull-Rom spline through the control points.
function buildSamples() {
  const pts = [];
  const n = CONTROL.length;
  const SEG = 48;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < SEG; j++) {
      const t = j / SEG, t2 = t * t, t3 = t2 * t;
      pts.push({
        x: 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        y: 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      });
    }
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    a.angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  return pts;
}
const SAMPLES = buildSamples();
const TRACK_LEN = SAMPLES.length;

function nearestSample(x, y, hint) {
  let best = hint, bestD = Infinity;
  for (let k = -60; k <= 60; k++) {
    const i = (((hint + k) % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
    const dx = SAMPLES[i].x - x, dy = SAMPLES[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { idx: best, dist: Math.sqrt(bestD) };
}

// ---------------------------------------------------------------- cars -----
const COLORS = [
  { name: 'YOU', body: '#e63946', dark: '#8f1d27', num: '7' },
  { name: 'AZURE', body: '#2a7fff', dark: '#144a94', num: '12' },
  { name: 'VOLT', body: '#ffd60a', dark: '#9a7d00', num: '23' },
  { name: 'JADE', body: '#2ec27e', dark: '#14663f', num: '44' },
];

function makeCar(i, gridS, gridOff) {
  const s = SAMPLES[((gridS % TRACK_LEN) + TRACK_LEN) % TRACK_LEN];
  const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
  return {
    i, color: COLORS[i], x: s.x + nx * gridOff, y: s.y + ny * gridOff,
    angle: s.angle, speed: 0, lap: 0, totalS: gridS, idx: gridS,
    finished: false, finishTime: 0, lapStart: 0, lastLap: 0, bestLap: 0,
    isPlayer: i === 0, aiTarget: 262 + i * 10, wobble: i * 1.7,
  };
}

const LAPS = 3;
let cars = [];
let state = 'title';       // title | countdown | racing | finished
let countdownT = 0;        // seconds left in countdown
let countdownShown = 3;
let raceTime = 0;
let results = null;
let paused = false;
let muted = false;
let shotMode = null;
let message = '';

// --------------------------------------------------------------- audio -----
let audioCtx = null;
function beep(freq, dur, type = 'square', vol = 0.05) {
  if (muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* sound is optional */ }
}

// -------------------------------------------------------------- setup ------
function gridStart() {
  // Grid: player at the back of a 2x2 grid just behind the start line.
  cars = [
    makeCar(0, TRACK_LEN - 46, -22),
    makeCar(1, TRACK_LEN - 14, 22),
    makeCar(2, TRACK_LEN - 46, 22),
    makeCar(3, TRACK_LEN - 14, -22),
  ];
  for (const c of cars) { c.totalS = c.idx - TRACK_LEN; c.lap = 0; }
}

function resetRace() {
  gridStart();
  raceTime = 0; results = null; message = '';
  state = 'countdown'; countdownT = 3.0; countdownShown = 3;
}

function startRace() { resetRace(); beep(440, 0.12); }

// ------------------------------------------------------------ physics ------
function stepCar(c, dt, input) {
  const MAX_SPEED = 300, MAX_REV = 110, ACCEL = 300, BRAKE = 450;
  const near = nearestSample(c.x, c.y, c.idx);
  c.idx = near.idx;
  const offTrack = near.dist > TRACK_HALF;
  let delta = near.idx - c.prevIdx;
  if (delta < -TRACK_LEN / 2) delta += TRACK_LEN;
  if (delta > TRACK_LEN / 2) delta -= TRACK_LEN;
  c.totalS += delta;
  c.prevIdx = near.idx;

  // Lap bookkeeping.
  const lapNow = Math.floor(c.totalS / TRACK_LEN);
  if (lapNow > c.lap) {
    c.lap = lapNow;
    const lapTime = raceTime - c.lapStart;
    c.lapStart = raceTime;
    c.lastLap = lapTime;
    if (lapTime > 0 && (c.bestLap === 0 || lapTime < c.bestLap)) c.bestLap = lapTime;
    if (c.isPlayer) {
      if (c.lap >= LAPS) { finishCar(c); }
      else beep(660, 0.1);
    } else if (c.lap >= LAPS && !c.finished) { finishCar(c); }
  }

  // Steering + throttle.
  let steer = 0, throttle = 0, brake = false;
  // In staged action shots the player car drives itself (AI logic), so the
  // screenshot catches it at racing speed instead of coasting to a stop.
  const autoPlayer = c.isPlayer && (shotMode === 'play' || shotMode === 'final');
  if (c.isPlayer && !autoPlayer) {
    steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
    throttle = input.up ? 1 : 0;
    brake = input.down;
    if (input.down && c.speed > 20) brake = true;
    if (input.down && c.speed <= 20) throttle = -0.6;
  } else {
    const look = Math.min(26 + c.speed * 0.045, 70);
    const t = SAMPLES[Math.floor((c.idx + look) % TRACK_LEN)];
    const want = Math.atan2(t.y - c.y, t.x - c.x);
    let diff = want - c.angle;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    steer = Math.max(-1, Math.min(1, diff * 2.2));
    const wob = Math.sin(raceTime * 0.9 + c.wobble) * 8;
    const target = c.aiTarget + wob - Math.abs(diff) * 90;
    throttle = c.speed < target ? 1 : 0;
    brake = Math.abs(diff) > 0.9;
  }

  const grip = offTrack ? 0.45 : 1;
  const steerRate = 2.6 * grip * Math.min(1, Math.abs(c.speed) / 140 + 0.25);
  c.angle += steer * steerRate * dt * Math.sign(c.speed || 1) * (c.speed < 0 ? -1 : 1);
  if (throttle > 0) c.speed += ACCEL * throttle * dt * (offTrack ? 0.45 : 1);
  if (throttle < 0) c.speed += ACCEL * throttle * dt;
  if (brake) c.speed -= BRAKE * dt * Math.sign(c.speed);
  // Drag + grass slowdown.
  c.speed -= c.speed * (offTrack ? 1.15 : 0.32) * dt;
  const cap = offTrack ? 120 : (c.speed >= 0 ? MAX_SPEED : MAX_REV);
  if (c.speed > cap) c.speed = cap;
  if (c.speed < -MAX_REV) c.speed = -MAX_REV;
  if (Math.abs(c.speed) < 4 && throttle === 0) c.speed = 0;

  c.x += Math.cos(c.angle) * c.speed * dt;
  c.y += Math.sin(c.angle) * c.speed * dt;

  // Soft wall: push back inside the shoulder, kill outward speed.
  const n2 = nearestSample(c.x, c.y, c.idx);
  if (n2.dist > TRACK_HALF + WALL) {
    const s = SAMPLES[n2.idx];
    const dx = c.x - s.x, dy = c.y - s.y;
    const d = Math.hypot(dx, dy) || 1;
    const push = (TRACK_HALF + WALL) / d;
    c.x = s.x + dx * push; c.y = s.y + dy * push;
    c.speed *= 0.55;
    if (c.isPlayer) beep(140, 0.06, 'sawtooth', 0.03);
  }
}

function finishCar(c) {
  c.finished = true; c.finishTime = raceTime;
  if (c.isPlayer) {
    beep(523, 0.15); setTimeout(() => beep(659, 0.15), 160); setTimeout(() => beep(784, 0.3), 320);
  }
}

function positions() {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.totalS - a.totalS;
  });
}

function checkFinish() {
  if (state !== 'racing') return;
  const order = positions();
  if (cars[0].finished && order.every((c) => c.finished || c.totalS > (LAPS - 0.25) * TRACK_LEN)) {
    state = 'finished';
    results = order.map((c, i) => ({
      pos: i + 1, name: c.color.name, num: c.color.num,
      time: c.finishTime || raceTime, best: c.bestLap,
    }));
  } else if (cars[0].finished && raceTime - cars[0].finishTime > 25) {
    state = 'finished';
    results = order.map((c, i) => ({
      pos: i + 1, name: c.color.name, num: c.color.num,
      time: c.finishTime || raceTime, best: c.bestLap,
    }));
  }
}

// Car-vs-car soft bumps.
function collide() {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01 && d < 34) {
        const push = (34 - d) / 2, nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        // Gentle speed exchange only: a hard reset every frame while the cars
        // touch drains both to a crawl (they stay overlapped for seconds).
        const avg = (a.speed + b.speed) / 2;
        a.speed += (avg - a.speed) * 0.15;
        b.speed += (avg - b.speed) * 0.15;
      }
    }
  }
}

// -------------------------------------------------------------- input ------
const input = { up: false, down: false, left: false, right: false };
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { input[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'KeyR' && (state === 'racing' || state === 'finished' || state === 'countdown')) startRace();
  if (e.code === 'KeyP' && state === 'racing') paused = !paused;
  if (e.code === 'KeyM') muted = !muted;
  if ((e.code === 'Enter' || e.code === 'Space') && state === 'title') startRace();
  if ((e.code === 'Enter' || e.code === 'Space') && state === 'finished') startRace();
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) input[KEYMAP[e.code]] = false;
});
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * (W / r.width), y = (e.clientY - r.top) * (H / r.height);
  if (state === 'title' && x > 490 && x < 790 && y > 560 && y < 625) startRace();
  if (state === 'finished' && x > 490 && x < 790 && y > 610 && y < 670) startRace();
});

// ------------------------------------------------------------ drawing -----
function drawTrack() {
  // Grass with mowed stripes.
  ctx.fillStyle = '#2e7d32';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2a732e';
  for (let i = 0; i < 8; i++) if (i % 2 === 0) ctx.fillRect(0, i * 100, W, 50);
  // A few trees / bushes for texture.
  ctx.fillStyle = '#1f5c24';
  const trees = [[90, 90], [1210, 95], [90, 720], [1215, 720], [640, 55], [640, 745], [45, 400], [1235, 400], [330, 330], [950, 480], [700, 330], [560, 480]];
  for (const [x, y] of trees) {
    ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a7d32';
    ctx.beginPath(); ctx.arc(x - 5, y - 5, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f5c24';
  }

  // Asphalt: wide stroke along the spline.
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(SAMPLES[0].x, SAMPLES[0].y);
    for (let i = 1; i < SAMPLES.length; i++) ctx.lineTo(SAMPLES[i].x, SAMPLES[i].y);
    ctx.closePath();
  };
  path(); ctx.strokeStyle = '#c8c8c8'; ctx.lineWidth = TRACK_HALF * 2 + 14; ctx.stroke();
  path(); ctx.strokeStyle = '#3a3f44'; ctx.lineWidth = TRACK_HALF * 2; ctx.stroke();
  // Centre dashed line.
  path(); ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 3; ctx.setLineDash([26, 30]); ctx.stroke();
  ctx.setLineDash([]);
  // Red/white kerbs on the outside of corners: short dashes along the outer edge.
  ctx.save();
  path(); ctx.strokeStyle = '#d23b3b'; ctx.lineWidth = 6; ctx.setLineDash([18, 18]);
  ctx.stroke(); ctx.restore();
  ctx.setLineDash([]);

  // Chequered start/finish line at sample 0.
  const s0 = SAMPLES[0];
  const nx = -Math.sin(s0.angle), ny = Math.cos(s0.angle);
  for (let r = -2; r < 2; r++) {
    for (let cI = 0; cI < 8; cI++) {
      const px = s0.x + Math.cos(s0.angle) * (r * 6 - 9) + nx * (cI * 11.5 - 46);
      const py = s0.y + Math.sin(s0.angle) * (r * 6 - 9) + ny * (cI * 11.5 - 46);
      ctx.fillStyle = (r + cI) % 2 === 0 ? '#111' : '#fff';
      ctx.save(); ctx.translate(px, py); ctx.rotate(s0.angle); ctx.fillRect(-6, -6, 12, 12); ctx.restore();
    }
  }
}

function drawCar(c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.angle);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.roundRect(-19, -11 + 3, 40, 24, 7); ctx.fill();
  // Body.
  ctx.fillStyle = c.color.body;
  ctx.beginPath(); ctx.roundRect(-19, -11, 40, 24, 7); ctx.fill();
  ctx.fillStyle = c.color.dark;
  ctx.beginPath(); ctx.roundRect(-19, -11, 10, 24, 6); ctx.fill();
  // Windshield + roof.
  ctx.fillStyle = '#bfe3ff';
  ctx.beginPath(); ctx.roundRect(2, -8, 9, 16, 3); ctx.fill();
  ctx.fillStyle = c.color.dark;
  ctx.beginPath(); ctx.roundRect(-6, -8, 7, 16, 3); ctx.fill();
  // Racing stripe + number.
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.fillRect(8, -2, 9, 4);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px Verdana'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(c.color.num, -13, 0.5);
  // Headlights.
  ctx.fillStyle = '#fff8c0';
  ctx.fillRect(19, -9, 2, 4); ctx.fillRect(19, 5, 2, 4);
  ctx.restore();
  // Player marker.
  if (c.isPlayer) {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('▼ YOU', c.x, c.y - 30);
  }
}

function fmt(t) {
  if (!t || t <= 0) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

// HUD panels only (backgrounds). Cars draw on top of these, so a car racing
// behind the speedometer or minimap stays visible; text draws last.
function drawHUDPanels() {
  ctx.fillStyle = 'rgba(10,14,18,.78)';
  ctx.beginPath(); ctx.roundRect(12, 10, 1256, 56, 10); ctx.fill();
  ctx.beginPath(); ctx.roundRect(1060, 668, 208, 120, 12); ctx.fill();
  ctx.beginPath(); ctx.roundRect(14, 630, 220, 148, 10); ctx.fill();
}

function drawHUDText() {
  const p = cars[0];
  const order = positions();
  const pos = order.indexOf(p) + 1;
  // Top bar.
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 24px Verdana';
  ctx.fillText(`LAP ${Math.min(p.lap + 1, LAPS)}/${LAPS}`, 30, 38);
  ctx.font = '20px Verdana';
  ctx.fillText(`TIME ${fmt(raceTime)}`, 210, 38);
  ctx.fillText(`BEST ${fmt(p.bestLap)}`, 440, 38);
  ctx.fillText(`LAST ${fmt(p.lastLap)}`, 640, 38);
  // Position badge.
  ctx.fillStyle = pos === 1 ? '#ffd60a' : '#fff';
  ctx.font = 'bold 28px Verdana'; ctx.textAlign = 'right';
  ctx.fillText(`P${pos}/4`, 1250, 38);
  ctx.textAlign = 'left';

  // Speedometer, bottom right.
  const kmh = Math.round(Math.abs(p.speed) * 0.6);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 44px Verdana'; ctx.textAlign = 'center';
  ctx.fillText(String(kmh), 1164, 716);
  ctx.font = '16px Verdana'; ctx.fillStyle = '#ffd60a';
  ctx.fillText('km/h', 1164, 752);
  ctx.fillStyle = p.speed < 0 ? '#ff8080' : '#2ec27e';
  ctx.font = 'bold 15px Verdana';
  ctx.fillText(p.speed < 0 ? 'REVERSE' : (nearestSample(p.x, p.y, p.idx).dist > TRACK_HALF ? 'OFF TRACK!' : 'ON TRACK'), 1164, 778);
  ctx.textAlign = 'left';

  // Minimap, bottom left: track outline + dots.
  const mmX = 24, mmY = 640, mmS = 0.16;
  ctx.strokeStyle = '#9aa0a6'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(mmX + SAMPLES[0].x * mmS, mmY + SAMPLES[0].y * mmS);
  for (let i = 1; i < SAMPLES.length; i++) ctx.lineTo(mmX + SAMPLES[i].x * mmS, mmY + SAMPLES[i].y * mmS);
  ctx.closePath(); ctx.stroke();
  for (const c of cars) {
    ctx.fillStyle = c.color.body;
    ctx.beginPath(); ctx.arc(mmX + c.x * mmS, mmY + c.y * mmS, c.isPlayer ? 6 : 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Verdana';
  ctx.fillText('TRACK MAP', mmX, mmY + 128);

  // Countdown.
  if (state === 'countdown') {
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = countdownShown === 0 ? '#2ec27e' : '#fff';
    ctx.font = 'bold 150px Verdana'; ctx.textAlign = 'center';
    ctx.fillText(countdownShown === 0 ? 'GO!' : String(countdownShown), W / 2, H / 2 - 20);
    ctx.font = 'bold 26px Verdana'; ctx.fillStyle = '#fff';
    ctx.fillText('Get ready…', W / 2, H / 2 + 90);
    ctx.textAlign = 'left';
  }
  if (paused) {
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 54px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('PAUSED — press P', W / 2, H / 2);
    ctx.textAlign = 'left';
  }
}

function drawTitle() {
  ctx.fillStyle = 'rgba(8,12,16,.72)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd60a'; ctx.font = 'bold 84px Verdana';
  ctx.fillText('SKYNZY GRAND PRIX', W / 2, 210);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 30px Verdana';
  ctx.fillText('Top-down circuit racing  •  3 laps  •  4 cars', W / 2, 280);
  ctx.font = '22px Verdana'; ctx.fillStyle = '#cfe3ff';
  ctx.fillText('Beat the chequered flag before Azure, Volt and Jade do.', W / 2, 330);
  ctx.fillText('WASD / Arrow keys to drive — stay on the asphalt, grass is slow!', W / 2, 368);
  ctx.fillText('First across the line after 3 laps wins. Best lap is remembered.', W / 2, 402);
  // Start button.
  ctx.fillStyle = '#e63946';
  ctx.beginPath(); ctx.roundRect(490, 560, 300, 65, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 30px Verdana';
  ctx.fillText('▶  START RACE', W / 2, 593);
  ctx.font = '18px Verdana'; ctx.fillStyle = '#9fb3c8';
  ctx.fillText('or press Enter', W / 2, 665);
  ctx.textAlign = 'left';
}

function drawResults() {
  ctx.fillStyle = 'rgba(8,12,16,.72)'; ctx.fillRect(0, 0, W, H);
  const me = results.find((r) => r.name === 'YOU');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd60a'; ctx.font = 'bold 64px Verdana';
  ctx.fillText(me.pos === 1 ? '🏁 YOU WIN!' : `🏁 P${me.pos} — RACE OVER`, W / 2, 170);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px Verdana';
  let y = 250;
  for (const r of results) {
    const line = `P${r.pos}   #${r.num} ${r.name}    ${fmt(r.time)}    best ${fmt(r.best)}`;
    ctx.fillStyle = r.name === 'YOU' ? '#ffd60a' : '#fff';
    ctx.fillText(line, W / 2, y); y += 46;
  }
  ctx.fillStyle = '#cfe3ff'; ctx.font = '22px Verdana';
  ctx.fillText(`Your best lap: ${fmt(cars[0].bestLap)}   •   Total time: ${fmt(raceTime)}`, W / 2, y + 30);
  ctx.fillStyle = '#e63946';
  ctx.beginPath(); ctx.roundRect(490, 610, 300, 60, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 28px Verdana';
  ctx.fillText('↻  RACE AGAIN (R)', W / 2, 640);
  ctx.textAlign = 'left';
}

function render() {
  drawTrack();
  if (state === 'title') { drawTitle(); return; }
  drawHUDPanels();
  for (const c of cars) drawCar(c);
  drawHUDText();
  if (state === 'finished' && results) drawResults();
}

// --------------------------------------------------------- staged shots ----
// ?shot=start | play | final | finish — deterministic staged states so the
// screenshots are real renders of this game's own code.
function applyShot(name) {
  shotMode = name;
  gridStart();
  raceTime = 0; results = null;
  if (name === 'start') {
    state = 'countdown'; countdownT = 99; countdownShown = 3; // frozen on "3"
  } else if (name === 'play') {
    state = 'racing';
    // Lap 2, tight pack: player hunting the leader into the hairpin.
    // Numbers match the game's real pace (~10.8s a lap): lap 1 done in 10.8s.
    placeAt(0, 1, 0.44); placeAt(1, 1, 0.475); placeAt(2, 1, 0.42); placeAt(3, 1, 0.40);
    cars[0].speed = 270; cars[1].speed = 265; cars[2].speed = 255; cars[3].speed = 245;
    raceTime = 15.6; cars[0].bestLap = 10.6; cars[0].lastLap = 10.8; cars[0].lapStart = 10.8;
  } else if (name === 'final') {
    state = 'racing';
    // Final lap, player side-by-side with the leader at the last corner.
    // Staged early enough (frac ~0.60) that the battle is still racing 2s in.
    placeAt(0, 2, 0.60); placeAt(1, 2, 0.605); placeAt(2, 2, 0.57); placeAt(3, 2, 0.54);
    cars[0].speed = 290; cars[1].speed = 285; cars[2].speed = 270; cars[3].speed = 260;
    raceTime = 28.1; cars[0].bestLap = 10.4; cars[0].lastLap = 10.7; cars[0].lapStart = 21.6;
  } else if (name === 'finish') {
    state = 'finished';
    cars[0].finished = true; cars[0].finishTime = 32.4; cars[0].bestLap = 10.4; cars[0].lastLap = 10.7;
    cars[1].finished = true; cars[1].finishTime = 33.1; cars[1].bestLap = 10.6;
    cars[2].finishTime = 0; cars[3].finishTime = 0;
    placeAt(0, 3, 0.02); placeAt(1, 3, 0.985); placeAt(2, 2, 0.95); placeAt(3, 2, 0.90);
    raceTime = 32.4;
    results = [
      { pos: 1, name: 'YOU', num: '7', time: 32.4, best: 10.4 },
      { pos: 2, name: 'AZURE', num: '12', time: 33.1, best: 10.6 },
      { pos: 3, name: 'VOLT', num: '23', time: 34.2, best: 10.9 },
      { pos: 4, name: 'JADE', num: '44', time: 35.0, best: 11.2 },
    ];
  }
  for (const c of cars) { c.prevIdx = c.idx; }
}

function placeAt(i, lap, frac) {
  const c = cars[i];
  const idx = Math.floor(frac * TRACK_LEN);
  const s = SAMPLES[idx];
  const off = (i % 2 === 0 ? -20 : 20) + (i === 0 ? -6 : 0);
  const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
  c.x = s.x + nx * off; c.y = s.y + ny * off;
  c.angle = s.angle; c.idx = idx; c.prevIdx = idx;
  c.totalS = lap * TRACK_LEN + idx; c.lap = lap; c.lapStart = raceTime;
}

// --------------------------------------------------------------- loop ------
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (state === 'countdown' && shotMode !== 'start') {
    countdownT -= dt;
    const shown = Math.ceil(countdownT);
    if (shown !== countdownShown) {
      countdownShown = shown;
      if (shown <= 0) { state = 'racing'; beep(880, 0.25); }
      else beep(440, 0.12);
    }
  }
  if (state === 'racing' && !paused) {
    raceTime += dt;
    for (const c of cars) { c.prevIdx = c.prevIdx ?? c.idx; stepCar(c, dt, input); }
    collide();
    checkFinish();
  }
  render();
  requestAnimationFrame(frame);
}

// Boot.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
gridStart();
for (const c of cars) c.prevIdx = c.idx;
if (shot) applyShot(shot);
// Debug hook for play-testing (read-only state snapshot).
window.__game = {
  get state() { return state; },
  get raceTime() { return raceTime; },
  get cars() { return cars.map((c) => ({ name: c.color.name, x: Math.round(c.x), y: Math.round(c.y), speed: Math.round(c.speed), lap: c.lap, totalS: Math.round(c.totalS), idx: c.idx })); },
};
requestAnimationFrame(frame);
