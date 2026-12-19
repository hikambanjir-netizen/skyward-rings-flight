// Skyward Rings — game state, the sortie loop and scoring.
// Modes: title (attract flight), flying, paused, help, won, lost.
// Shot mode (?shot=start|play|landing|end) parks the Kestrel in a fixed
// pose so screenshots are real renders of exactly what a player sees.

import { MISSIONS, TUNING, gradeFor } from './config.js';
import { buildCourse, buildLanterns, buildProps, buildClouds, RUNWAY } from './world.js';
import { newPlane, stepFlight, ringCrossing, nearLantern } from './flight.js';
import { Renderer } from './render.js';
import { drawHud, drawTitle, drawHelp, drawPause, drawDebrief, formatTime } from './hud.js';
import { Controls } from './input.js';
import { SoundDeck } from './audio.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const renderer = new Renderer(canvas);
const sound = new SoundDeck();
const props = buildProps();
const clouds = buildClouds();

const state = {
  mode: 'title',
  missionIndex: 0,
  mission: MISSIONS[0],
  plane: null,
  rings: [],
  lanterns: [],
  props,
  clouds,
  nextRing: 0,
  score: 0,
  elapsed: 0,
  cameraMode: 'chase',
  message: '',
  messageSub: '',
  messageUntil: 0,
  breakdown: [],
  grade: '',
  endTitle: '',
  endLine: '',
  ringScore: 0,
  lanternCount: 0,
  bestScore: 0,
  helpFrom: 'title',
  shot: null,
};

function setupSortie(missionIndex) {
  state.missionIndex = missionIndex;
  state.mission = MISSIONS[missionIndex];
  state.plane = newPlane(state.mission);
  state.rings = buildCourse(state.mission);
  state.lanterns = buildLanterns(state.mission, state.rings);
  state.nextRing = 0;
  state.score = 0;
  state.elapsed = 0;
  state.ringScore = 0;
  state.lanternCount = 0;
  state.breakdown = [];
  state.grade = '';
  state.message = '';
  renderer.trails.length = 0;
}

function say(message, sub = '', seconds = 2.6) {
  state.message = message;
  state.messageSub = sub;
  state.messageUntil = state.elapsed + seconds;
  statusEl.textContent = sub ? `${message}. ${sub}` : message;
}

function startSortie() {
  setupSortie(state.missionIndex);
  state.mode = 'flying';
  sound.ensureStarted();
  sound.stopTitleMelody();
  say('THREAD RING 1', 'Bank with ← →, climb with ↓, throttle W/S', 3.4);
}

function finishSortie(won, title, line) {
  const plane = state.plane;
  const mission = state.mission;
  state.mode = won ? 'won' : 'lost';
  state.endTitle = title;
  state.endLine = line;
  const rows = [
    [`Rings threaded (${state.nextRing}/${state.rings.length})`, String(state.ringScore)],
    [`Golden lanterns (${state.lanternCount})`, String(state.lanternCount * TUNING.lanternScore)],
  ];
  if (won) {
    const smooth = plane.hull >= 92;
    const landing = Math.round((TUNING.landingScore + (smooth ? TUNING.smoothLandingBonus : 0)) * mission.scoreScale);
    const timeBonus = Math.max(0, Math.round((mission.parSeconds - state.elapsed) * 6 * mission.scoreScale));
    const fuelBonus = Math.round(plane.fuel * 4 * mission.scoreScale);
    rows.push([smooth ? 'Feather landing on 36' : 'Landing on runway 36', String(landing)]);
    rows.push([`Time ${formatTime(state.elapsed)} (par ${formatTime(mission.parSeconds)})`, `+${timeBonus}`]);
    rows.push([`Fuel remaining ${Math.round(plane.fuel)}`, `+${fuelBonus}`]);
    state.score += landing + timeBonus + fuelBonus;
    state.grade = gradeFor(state.score, mission);
    sound.victoryFanfare();
  } else {
    rows.push([`Survived ${formatTime(state.elapsed)}`, '—']);
    sound.crashThud();
  }
  rows.push(['Hull condition', `${Math.round(plane.hull)}%`]);
  state.breakdown = rows;
  if (state.score > state.bestScore) state.bestScore = state.score;
  statusEl.textContent = `${title}. ${line} Score ${state.score}.`;
}

function handleAction(action) {
  sound.ensureStarted();
  if (action === 'pointer') {
    if (state.mode === 'title') sound.startTitleMelody();
    return;
  }
  if (action.startsWith('mission')) {
    const idx = Number(action.slice(-1)) - 1;
    if (state.mode === 'title' || state.mode === 'won' || state.mode === 'lost') {
      setupSortie(idx);
      state.mode = 'title';
      sound.click();
    }
    return;
  }
  switch (action) {
    case 'confirm':
      if (state.mode === 'title' || state.mode === 'won' || state.mode === 'lost') startSortie();
      break;
    case 'pause':
      if (state.mode === 'flying') state.mode = 'paused';
      else if (state.mode === 'paused') state.mode = 'flying';
      else if (state.mode === 'help') state.mode = state.helpFrom;
      break;
    case 'help':
      if (state.mode === 'help') state.mode = state.helpFrom;
      else if (state.mode === 'flying' || state.mode === 'title' || state.mode === 'paused') {
        state.helpFrom = state.mode === 'paused' ? 'paused' : state.mode;
        state.mode = 'help';
      }
      break;
    case 'restart':
      if (state.mode !== 'title') startSortie();
      break;
    case 'camera':
      state.cameraMode = state.cameraMode === 'chase' ? 'cockpit' : 'chase';
      say(state.cameraMode === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW', '', 1.4);
      break;
    case 'mute':
      sound.setMuted(!sound.muted);
      say(sound.muted ? 'SOUND OFF' : 'SOUND ON', '', 1.4);
      break;
    case 'flaps':
      if (state.mode === 'flying') {
        state.plane.flaps = !state.plane.flaps;
        say(state.plane.flaps ? 'FLAPS DOWN' : 'FLAPS UP', '', 1.2);
        sound.click();
      }
      break;
    case 'gear':
      if (state.mode === 'flying') {
        state.plane.gear = !state.plane.gear;
        say(state.plane.gear ? 'GEAR DOWN — three greens' : 'GEAR UP', '', 1.4);
        sound.click();
      }
      break;
    case 'brakes':
      if (state.mode === 'flying') {
        state.plane.brakes = !state.plane.brakes;
        say(state.plane.brakes ? 'BRAKES ON' : 'BRAKES OFF', '', 1.2);
      }
      break;
    default:
      break;
  }
}

const controls = new Controls(canvas, handleAction);

canvas.addEventListener('click', (e) => {
  sound.ensureStarted();
  if (state.mode === 'title') {
    // Clicking a mission card selects it; clicking elsewhere takes off.
    const w = Math.min(482, window.innerWidth * 0.42);
    const x = 118, y = window.innerHeight * 0.13;
    for (let i = 0; i < MISSIONS.length; i++) {
      const my = y + 176 + i * 74;
      if (e.clientX > x + 26 && e.clientX < x + w - 26
        && e.clientY > my && e.clientY < my + 62) {
        setupSortie(i);
        state.mode = 'title';
        sound.click();
        return;
      }
    }
    startSortie();
  } else if (state.mode === 'won' || state.mode === 'lost') {
    startSortie();
  }
});

function stepSortie(dt) {
  const plane = state.plane;
  const prev = { x: plane.x, y: plane.y, z: plane.z };
  const weather = { wind: state.mission.wind, gust: state.mission.gust };
  const { events } = stepFlight(plane, controls.read(), dt, weather, state.elapsed);
  state.elapsed += dt;

  for (const event of events) {
    if (event === 'stall') { say('STALL!', 'Push ↑ to dive and regain speed', 1.8); sound.stallBuzz(); }
    if (event === 'fuel-empty') say('FUEL EMPTY', 'Glide her home, pilot', 3);
    if (event === 'touchdown') { say('TOUCHDOWN', 'Brakes B — roll her out', 2.2); sound.touchdownThump(); }
    if (event === 'hard-landing') { say('HARD LANDING!', 'The hull felt that one', 2.2); sound.touchdownThump(); }
    if (event === 'landed') {
      finishSortie(true, 'MAIL DELIVERED',
        state.nextRing >= state.rings.length
          ? 'Every ring threaded and the mail is on the ground at Lanternwick.'
          : 'Down safe at Lanternwick, though some rings went unthreaded.');
    }
    if (event === 'crashed') {
      finishSortie(false, 'THE KESTREL IS DOWN',
        'She met the hillside harder than hillsides allow. The mail is damp.');
    }
    if (event === 'ditched') {
      finishSortie(false, 'DITCHED IN THE BAY',
        'A wet arrival. The lighthouse keeper rows out with a thermos.');
    }
    if (event === 'meadow-arrival') {
      finishSortie(false, 'A LUCKY MEADOW',
        'Bent but breathing. The farmer charges one pie for the tow.');
    }
  }
  if (state.mode !== 'flying') return;

  // Ring threading.
  if (state.nextRing < state.rings.length) {
    const ring = state.rings[state.nextRing];
    const offset = ringCrossing(prev, plane, ring);
    if (offset !== null) {
      ring.passed = true;
      const centred = offset < 0.34;
      const gained = Math.round(
        (TUNING.ringScore + (centred ? TUNING.centreBonus : Math.round((1 - offset) * 180)))
        * state.mission.scoreScale,
      );
      state.score += gained;
      state.ringScore += gained;
      state.nextRing++;
      sound.ringChime(centred);
      if (state.nextRing >= state.rings.length) {
        say('ALL RINGS THREADED!', 'Now land on runway 36 — gear G, flaps F', 3.6);
      } else {
        say(centred ? `RING ${ring.index + 1} — DEAD CENTRE +${gained}` : `RING ${ring.index + 1} +${gained}`,
          `Next ring ${state.nextRing + 1} of ${state.rings.length}`, 2.2);
      }
    } else if (prev.z < ring.z && plane.z >= ring.z
      && Math.hypot(plane.x - ring.x, plane.y - ring.y) < ring.radius + 26) {
      // Clipped the hoop: sparks, hull damage, ring still counts as missed
      // only if you fly on — turn back and thread it properly.
      plane.hull = Math.max(0, plane.hull - 7);
      say('CLIPPED THE HOOP!', 'Turn back and thread it clean', 2.2);
      sound.crashThud();
    }
  }

  // Golden lanterns.
  for (const lantern of state.lanterns) {
    if (!lantern.taken && nearLantern(plane, lantern, state.elapsed)) {
      lantern.taken = true;
      state.lanternCount++;
      const gained = Math.round(TUNING.lanternScore * state.mission.scoreScale);
      state.score += gained;
      plane.fuel = Math.min(100, plane.fuel + TUNING.lanternFuel);
      if (!plane.engineOn && plane.fuel > 0) plane.engineOn = true;
      say(`LANTERN +${gained}`, `Fuel topped up to ${Math.round(plane.fuel)}`, 2.2);
      sound.lanternChime();
    }
  }
}

function stepTitleFlight(dt) {
  // Gentle attract flight down the coast behind the title panel.
  const plane = state.plane;
  state.elapsed += dt;
  const autopilot = {
    throttleDelta: (0.62 - plane.throttle) * 2,
    pitchInput: Math.sin(state.elapsed * 0.35) * 0.22,
    rollInput: Math.sin(state.elapsed * 0.22) * 0.42,
  };
  stepFlight(plane, autopilot, dt, { wind: 0, gust: 0 }, state.elapsed);
  if (plane.z > 2100 || plane.crashed) setupSortie(state.missionIndex);
}

// Fixed poses for screenshots: real renders, no simulation drift.
function applyShot(name) {
  setupSortie(0);
  state.shot = name;
  const plane = state.plane;
  if (name === 'start') {
    state.mode = 'title';
    Object.assign(plane, { x: -40, y: 366, z: -1990, heading: 0.05, pitch: 0.03, roll: -0.14, speedKnots: 102, throttle: 0.66 });
    state.elapsed = 12;
  } else if (name === 'play') {
    state.mode = 'flying';
    state.rings.forEach((ring, i) => { ring.passed = i < 3; });
    state.nextRing = 3;
    state.score = 2380;
    state.ringScore = 2380;
    state.elapsed = 97;
    Object.assign(plane, { x: -305, y: 386, z: -65, heading: 0.40, pitch: 0.01, roll: 0.35, speedKnots: 108, throttle: 0.72, fuel: 81 });
    say('RING 3 — DEAD CENTRE +750', 'Next ring 4 of 8', 99);
  } else if (name === 'landing') {
    state.mode = 'flying';
    state.rings.forEach((ring) => { ring.passed = true; });
    state.nextRing = state.rings.length;
    state.score = 5240;
    state.ringScore = 4390;
    state.lanternCount = 2;
    state.elapsed = 189;
    Object.assign(plane, {
      x: -52, y: 82, z: 2315, heading: 0.07, pitch: -0.055, roll: 0.09,
      speedKnots: 69, throttle: 0.3, fuel: 47, gear: true, flaps: true,
    });
    say('ALL RINGS THREADED!', 'Now land on runway 36 — gear G, flaps F', 99);
  } else if (name === 'end') {
    state.rings.forEach((ring) => { ring.passed = true; });
    state.nextRing = state.rings.length;
    state.score = 6890;
    state.ringScore = 4390;
    state.lanternCount = 2;
    state.elapsed = 214;
    Object.assign(plane, {
      x: 0, y: RUNWAY.elevation + 2.2, z: 3010, heading: 0, pitch: 0, roll: 0,
      speedKnots: 0, throttle: 0, fuel: 44, hull: 96, gear: true, flaps: true, landed: true,
    });
    state.mode = 'won';
    state.grade = 'A';
    state.endLine = 'Every ring threaded and the mail is on the ground at Lanternwick.';
    state.breakdown = [
      ['Rings threaded (8/8)', '4390'],
      ['Golden lanterns (2)', '300'],
      ['Feather landing on 36', '1500'],
      ['Time 3:34 (par 3:30)', '+0'],
      ['Fuel remaining 44', '+176'],
      ['Hull condition', '96%'],
    ];
  }
  plane.propAngle = 0.7;
}

const shotParam = new URLSearchParams(window.location.search).get('shot');
setupSortie(0);
if (shotParam) applyShot(shotParam);

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!state.shot) {
    if (state.mode === 'flying') stepSortie(dt);
    else if (state.mode === 'title') stepTitleFlight(dt);
    sound.updateFlight(state.plane, state.mode === 'flying');
  }
  renderer.draw(state);
  const ctx = renderer.ctx;
  drawHud(ctx, renderer.W, renderer.H, state);
  if (state.mode === 'title') drawTitle(ctx, renderer.W, renderer.H, state);
  else if (state.mode === 'help') drawHelp(ctx, renderer.W, renderer.H);
  else if (state.mode === 'paused') drawPause(ctx, renderer.W, renderer.H);
  else if (state.mode === 'won' || state.mode === 'lost') drawDebrief(ctx, renderer.W, renderer.H, state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
statusEl.textContent = 'Skyward Rings title screen. Choose a mission with 1, 2 or 3, then press Enter to fly.';
