// Cockpit instruments and every screen the pilot reads: heading tape,
// speed and altitude tapes, the lit instrument panel (artificial horizon,
// throttle, fuel, hull, vertical speed), minimap, objective banner,
// title / pause / help / debrief panels. Drawn over the 3D scene.

import { GAME_TITLE, GAME_SUBTITLE, MISSIONS, KEYS_HELP, PLANE_NAME } from './config.js';
import { headingDegrees } from './flight.js';
import { RUNWAY } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(13,24,36,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,230,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 12, colour = '#9fd4ee', align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function drawHud(ctx, W, H, state) {
  const plane = state.plane;
  drawHeadingTape(ctx, W, plane);
  drawSpeedTape(ctx, H, plane);
  drawAltitudeTape(ctx, W, H, plane);
  drawInstrumentPanel(ctx, W, H, state);
  drawMinimap(ctx, W, H, state);
  if (state.mode === 'flying' || state.mode === 'title' || state.mode === 'paused') {
    drawObjective(ctx, W, state);
  }
  drawWarnings(ctx, W, H, state);
  drawMessage(ctx, W, H, state);
}

function drawHeadingTape(ctx, W, plane) {
  const w = Math.min(520, W * 0.46);
  const x = W / 2 - w / 2, y = 14;
  panel(ctx, x, y, w, 44, 10);
  const heading = headingDegrees(plane);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 4, y + 4, w - 8, 36, 8);
  ctx.clip();
  const pxPerDeg = w / 90;
  for (let degVal = Math.floor((heading - 60) / 5) * 5; degVal <= heading + 60; degVal += 5) {
    const deg = ((degVal % 360) + 360) % 360;
    const tx = W / 2 + (degVal - heading) * pxPerDeg;
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? '#cfeaf8' : 'rgba(160,205,230,0.55)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, y + (major ? 12 : 18));
    ctx.lineTo(tx, y + 30);
    ctx.stroke();
    if (major) {
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      label(ctx, names[deg] ?? String(deg / 10).padStart(2, '0'), tx, y + 12, 12, '#eaf6fd');
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, y + 44);
  ctx.lineTo(W / 2 + 8, y + 44);
  ctx.lineTo(W / 2, y + 34);
  ctx.closePath();
  ctx.fillStyle = '#ffd166';
  ctx.fill();
  label(ctx, `${String(heading).padStart(3, '0')}°`, W / 2, y + 62, 15, '#ffd166');
}

function tape(ctx, x, y, w, h, value, step, fmt, title, unit, dangerBelow = null) {
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 8);
  ctx.clip();
  const pxPerUnit = h / (step * 6);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < 0) continue;
    const ty = y + h / 2 - (v - value) * pxPerUnit;
    ctx.strokeStyle = dangerBelow !== null && v < dangerBelow ? '#ff7a6b' : 'rgba(170,215,240,0.7)';
    ctx.beginPath();
    ctx.moveTo(x + w - 18, ty);
    ctx.lineTo(x + w - 6, ty);
    ctx.stroke();
    label(ctx, fmt(v), x + w - 24, ty + 4, 11, '#cfeaf8', 'right', 600);
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,209,102,0.16)';
  ctx.fillRect(x + 4, y + h / 2 - 15, w - 8, 30);
  ctx.strokeStyle = '#ffd166';
  ctx.strokeRect(x + 4, y + h / 2 - 15, w - 8, 30);
  label(ctx, fmt(Math.round(value)), x + w / 2 - 4, y + h / 2 + 6, 19, '#ffffff');
  label(ctx, title, x + w / 2, y - 8, 11, '#9fd4ee');
  label(ctx, unit, x + w / 2, y + h + 18, 11, '#9fd4ee');
}

function drawSpeedTape(ctx, H, plane) {
  tape(ctx, 18, H * 0.30, 86, Math.min(300, H * 0.42),
    plane.speedKnots, 10, (v) => String(v), 'AIRSPEED', 'knots', 52);
}

function drawAltitudeTape(ctx, W, H, plane) {
  tape(ctx, W - 104, H * 0.30, 86, Math.min(300, H * 0.42),
    Math.max(0, plane.y), 50, (v) => String(v), 'ALTITUDE', 'metres');
}

function gauge(ctx, cx, cy, r, frac, colour, title, valueText) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8,16,26,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,205,235,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
    ctx.lineTo(cx + Math.cos(a) * (r - 11), cy + Math.sin(a) * (r - 11));
    ctx.strokeStyle = 'rgba(190,225,245,0.8)';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.1;
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (r - 13), cy + Math.sin(a) * (r - 13));
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#e8f4fb';
  ctx.fill();
  label(ctx, title, cx, cy + r + 15, 10.5, '#9fd4ee');
  label(ctx, valueText, cx, cy + r * 0.52, 12, '#ffffff');
}

function artificialHorizon(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll);
  const pitchPx = clamp(plane.pitch, -0.7, 0.7) * r * 1.15;
  ctx.fillStyle = '#3d7ab5';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a6a48';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 1.6, pitchPx);
  ctx.lineTo(r * 1.6, pitchPx);
  ctx.stroke();
  for (const d of [-20, -10, 10, 20]) {
    const y = pitchPx - (d * Math.PI / 180) * r * 1.15;
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, y);
    ctx.lineTo(r * 0.34, y);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(150,205,235,0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy);
  ctx.lineTo(cx - r * 0.2, cy);
  ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy);
  ctx.lineTo(cx + r * 0.2, cy);
  ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd166';
  ctx.fill();
  label(ctx, 'ATTITUDE', cx, cy + r + 15, 10.5, '#9fd4ee');
}

function drawInstrumentPanel(ctx, W, H, state) {
  const plane = state.plane;
  const w = Math.min(620, W * 0.58);
  const h = 118;
  const x = W / 2 - w / 2, y = H - h - 14;
  panel(ctx, x, y, w, h, 16);
  const cy = y + 52;
  artificialHorizon(ctx, x + 66, cy, 40, plane);
  gauge(ctx, x + 168, cy, 36, plane.throttle, '#ffd166', 'THROTTLE',
    `${Math.round(plane.throttle * 100)}%`);
  const fuelColour = plane.fuel < 18 ? '#ff7a6b' : '#7ee2a0';
  gauge(ctx, x + 262, cy, 36, plane.fuel / 100, fuelColour, 'FUEL',
    `${Math.round(plane.fuel)}`);
  const hullColour = plane.hull < 40 ? '#ff7a6b' : '#8fd0f2';
  gauge(ctx, x + 356, cy, 36, plane.hull / 100, hullColour, 'HULL',
    `${Math.round(plane.hull)}%`);
  const vsFrac = 0.5 + clamp(plane.verticalSpeed / 18, -0.5, 0.5);
  gauge(ctx, x + 450, cy, 36, vsFrac, '#c9a7eb', 'VERT SPD',
    `${plane.verticalSpeed >= 0 ? '+' : ''}${plane.verticalSpeed.toFixed(1)}`);
  // Gear / flap / brake lamps.
  const lamps = [
    ['GEAR', plane.gear, '#7ee2a0'],
    ['FLAP', plane.flaps, '#ffd166'],
    ['BRAKE', plane.brakes, '#ff9d7a'],
  ];
  lamps.forEach(([name, on, colour], i) => {
    const lx = x + w - 62, ly = y + 26 + i * 32;
    ctx.beginPath();
    ctx.arc(lx - 26, ly - 4, 6, 0, Math.PI * 2);
    ctx.fillStyle = on ? colour : 'rgba(120,140,155,0.35)';
    ctx.fill();
    if (on) {
      ctx.beginPath();
      ctx.arc(lx - 26, ly - 4, 11, 0, Math.PI * 2);
      ctx.fillStyle = colour + '33';
      ctx.fill();
    }
    label(ctx, name, lx, ly, 11.5, on ? '#ffffff' : '#7d97a8', 'left');
  });
}

function drawMinimap(ctx, W, H, state) {
  const size = Math.min(168, W * 0.16);
  const x = W - size - 18, y = H - size - 148;
  panel(ctx, x, y, size, size, 12);
  const mapX = (wx) => x + ((wx + 1900) / 4600) * size;
  const mapY = (wz) => y + size - ((wz + 2600) / 7600) * size;
  // Coast shading: sea west, land east.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 10);
  ctx.clip();
  ctx.fillStyle = 'rgba(46,104,146,0.85)';
  ctx.fillRect(x, y, size, size);
  ctx.beginPath();
  ctx.moveTo(mapX(-820), y);
  for (let wz = 5000; wz >= -2600; wz -= 400) {
    ctx.lineTo(mapX(-1150 + 320 * Math.sin(wz * 0.00042)), mapY(wz));
  }
  ctx.lineTo(x + size, y + size);
  ctx.lineTo(x + size, y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(88,138,80,0.9)';
  ctx.fill();
  // Course line through the rings to the runway.
  ctx.beginPath();
  state.rings.forEach((ring, i) => {
    const px = mapX(ring.x), py = mapY(ring.z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.lineTo(mapX(RUNWAY.x), mapY(RUNWAY.zSouth));
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.setLineDash([]);
  state.rings.forEach((ring) => {
    ctx.beginPath();
    ctx.arc(mapX(ring.x), mapY(ring.z), ring.index === state.nextRing ? 5 : 3.4, 0, Math.PI * 2);
    ctx.fillStyle = ring.passed ? '#7ee2a0' : ring.index === state.nextRing ? '#ffd166' : '#8fd0f2';
    ctx.fill();
  });
  // Runway strip.
  ctx.fillStyle = '#e8f4fb';
  ctx.fillRect(mapX(RUNWAY.x) - 2.4, mapY(RUNWAY.zNorth), 4.8, mapY(RUNWAY.zSouth) - mapY(RUNWAY.zNorth));
  label(ctx, '36', mapX(RUNWAY.x) + 11, mapY(RUNWAY.zSouth) + 4, 10, '#ffffff');
  // The Kestrel.
  const plane = state.plane;
  ctx.save();
  ctx.translate(mapX(plane.x), mapY(plane.z));
  ctx.rotate(plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fillStyle = '#ffd166';
  ctx.strokeStyle = '#7a5410';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  label(ctx, 'LANTERN COAST', x + size / 2, y - 7, 10.5, '#9fd4ee');
  label(ctx, 'N ↑', x + size - 16, y + 16, 10.5, '#ffffff');
}

function drawObjective(ctx, W, state) {
  const plane = state.plane;
  const total = state.rings.length;
  let text;
  if (state.nextRing < total) {
    const ring = state.rings[state.nextRing];
    const dist = Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z);
    text = `RING ${state.nextRing + 1} / ${total}   ·   ${dist >= 1000 ? (dist / 1000).toFixed(2) + ' km' : Math.round(dist) + ' m'}`;
  } else {
    const dist = Math.hypot(plane.x - RUNWAY.x, plane.z - RUNWAY.zSouth);
    text = `LAND ON RUNWAY 36   ·   ${dist >= 1000 ? (dist / 1000).toFixed(2) + ' km' : Math.round(dist) + ' m'}   ·   gear G · flaps F`;
  }
  const w = Math.max(330, text.length * 9.4);
  panel(ctx, 18, 14, w, 66, 12);
  label(ctx, text, 18 + w / 2, 42, 16.5, '#ffffff');
  label(ctx,
    `SCORE ${state.score}    TIME ${formatTime(state.elapsed)}    ${state.mission.name.split('·')[1]?.trim() ?? ''}`,
    18 + w / 2, 66, 12.5, '#ffd166');
  // Next-target bearing arrow.
  const target = state.nextRing < total ? state.rings[state.nextRing] : { x: RUNWAY.x, z: RUNWAY.zSouth };
  const bearing = Math.atan2(target.x - plane.x, target.z - plane.z);
  let rel = bearing - plane.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  ctx.save();
  ctx.translate(W / 2, 104);
  ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -13);
  ctx.lineTo(8, 7);
  ctx.lineTo(0, 2);
  ctx.lineTo(-8, 7);
  ctx.closePath();
  ctx.fillStyle = '#ffd166';
  ctx.fill();
  ctx.restore();
  void W;
}

function drawWarnings(ctx, W, H, state) {
  const plane = state.plane;
  const warnings = [];
  if (plane.stalled) warnings.push(['STALL — nose down, add power', '#ff5040']);
  if (!plane.engineOn && state.mode === 'flying') warnings.push(['ENGINE OUT — glide to the field', '#ff5040']);
  else if (plane.fuel < 16 && state.mode === 'flying') warnings.push(['LOW FUEL — find a golden lantern', '#ffb84d']);
  if (state.nextRing >= state.rings.length && !plane.gear && state.mode === 'flying'
    && plane.z > RUNWAY.zSouth - 1500) {
    warnings.push(['GEAR UP — press G before landing', '#ffb84d']);
  }
  warnings.forEach(([text, colour], i) => {
    const y = H * 0.20 + i * 38;
    const w = text.length * 10.5 + 36;
    ctx.beginPath();
    ctx.roundRect(W / 2 - w / 2, y - 24, w, 34, 9);
    ctx.fillStyle = 'rgba(40,10,8,0.72)';
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    label(ctx, text, W / 2, y, 16, colour);
  });
}

function drawMessage(ctx, W, H, state) {
  if (!state.message || state.elapsed > state.messageUntil) return;
  const alpha = clamp((state.messageUntil - state.elapsed) / 0.5, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  label(ctx, state.message, W / 2, H * 0.30, 30, '#ffd166', 'center', 800);
  if (state.messageSub) label(ctx, state.messageSub, W / 2, H * 0.30 + 30, 16, '#eaf6fd');
  ctx.restore();
}

// ---------- Screens ----------

export function drawTitle(ctx, W, H, state) {
  const w = Math.min(482, W * 0.42);
  const x = 118, y = H * 0.13;
  panel(ctx, x, y, w, Math.min(560, H * 0.78), 20);
  label(ctx, GAME_TITLE.toUpperCase(), x + w / 2, y + 62, 46, '#ffffff', 'center', 800);
  label(ctx, GAME_SUBTITLE, x + w / 2, y + 94, 17, '#ffd166', 'center', 600);
  label(ctx, `Thread every sky-ring in the ${PLANE_NAME}, sip fuel from golden`,
    x + w / 2, y + 128, 14.5, '#cfeaf8', 'center', 500);
  label(ctx, 'lanterns, then land on runway 36 before the mail goes cold.',
    x + w / 2, y + 150, 14.5, '#cfeaf8', 'center', 500);
  MISSIONS.forEach((mission, i) => {
    const my = y + 176 + i * 74;
    const selected = state.missionIndex === i;
    ctx.beginPath();
    ctx.roundRect(x + 26, my, w - 52, 62, 12);
    ctx.fillStyle = selected ? 'rgba(255,209,102,0.20)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffd166' : 'rgba(140,200,230,0.3)';
    ctx.lineWidth = selected ? 2.2 : 1.2;
    ctx.stroke();
    label(ctx, mission.name, x + 44, my + 26, 17, selected ? '#ffd166' : '#ffffff', 'left', 800);
    label(ctx, mission.blurb, x + 44, my + 48, 12.5, '#b9d9ea', 'left', 500);
  });
  const by = y + 176 + MISSIONS.length * 74 + 14;
  label(ctx, 'Press 1 · 2 · 3 to choose, then ENTER or click to fly',
    x + w / 2, by + 16, 15, '#ffffff', 'center', 700);
  label(ctx, 'W/S throttle · ←→ bank · ↓ climb · ↑ dive · mouse drag steers',
    x + w / 2, by + 42, 13, '#9fd4ee', 'center', 500);
}

export function drawHelp(ctx, W, H) {
  const w = Math.min(620, W * 0.7);
  const h = 92 + KEYS_HELP.length * 30;
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 18);
  label(ctx, 'HOW TO FLY THE KESTREL', W / 2, y + 44, 22, '#ffffff', 'center', 800);
  KEYS_HELP.forEach(([key, what], i) => {
    const ly = y + 84 + i * 30;
    label(ctx, key, x + w * 0.44, ly, 14.5, '#ffd166', 'right', 700);
    label(ctx, what, x + w * 0.48, ly, 14.5, '#eaf6fd', 'left', 500);
  });
  label(ctx, 'Thread rings in order — dead centre pays double. Golden lanterns',
    W / 2, y + h - 42, 13.5, '#b9d9ea', 'center', 500);
  label(ctx, 'refuel you. Land slow, gear down, on runway 36. Press H to close.',
    W / 2, y + h - 20, 13.5, '#b9d9ea', 'center', 500);
}

export function drawPause(ctx, W, H) {
  ctx.fillStyle = 'rgba(8,16,26,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 230, H / 2 - 96, 460, 192, 18);
  label(ctx, 'PAUSED', W / 2, H / 2 - 34, 34, '#ffffff', 'center', 800);
  label(ctx, 'The mail waits for no one — well, just this once.',
    W / 2, H / 2 + 2, 14.5, '#b9d9ea', 'center', 500);
  label(ctx, 'P resume · H help · R restart', W / 2, H / 2 + 44, 15, '#ffd166');
}

export function drawDebrief(ctx, W, H, state) {
  const won = state.mode === 'won';
  const w = Math.min(600, W * 0.62);
  const h = 430;
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 20);
  label(ctx, won ? 'MAIL DELIVERED' : state.endTitle,
    W / 2, y + 58, 36, won ? '#7ee2a0' : '#ff9d7a', 'center', 800);
  label(ctx, state.endLine, W / 2, y + 92, 15, '#cfeaf8', 'center', 500);
  const rows = state.breakdown;
  rows.forEach(([name, value], i) => {
    const ly = y + 140 + i * 34;
    label(ctx, name, x + 70, ly, 15.5, '#b9d9ea', 'left', 500);
    label(ctx, value, x + w - 70, ly, 15.5, '#ffffff', 'right', 700);
  });
  const totalY = y + 140 + rows.length * 34 + 16;
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.beginPath();
  ctx.moveTo(x + 60, totalY - 26);
  ctx.lineTo(x + w - 60, totalY - 26);
  ctx.stroke();
  label(ctx, 'FINAL SCORE', x + 70, totalY + 8, 17, '#ffd166', 'left', 800);
  label(ctx, String(state.score), x + w - 70, totalY + 8, 24, '#ffd166', 'right', 800);
  if (won && state.grade) {
    ctx.beginPath();
    ctx.arc(x + w - 84, y + 74, 34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,209,102,0.18)';
    ctx.fill();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    label(ctx, state.grade, x + w - 84, y + 88, 36, '#ffd166', 'center', 800);
  }
  label(ctx, 'ENTER fly again · 1/2/3 change mission · R restart',
    W / 2, y + h - 28, 14.5, '#9fd4ee');
}
