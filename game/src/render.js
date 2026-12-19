// The Lantern Coast renderer: a small software 3D painter on a 2D canvas.
// Sky, sun and clouds first, then the terrain mesh far-to-near, the
// runway, props, sky-rings and lanterns, and finally the Kestrel herself
// in chase view (or her nose and canopy frame in cockpit view).

import { terrainHeight, terrainColour, RUNWAY, hash2 } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}
function css(c, a = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 1280;
    this.H = 800;
    this.trails = [];
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Build the camera basis from the plane's attitude.
  cameraFor(plane, mode) {
    const h = plane.heading;
    const p = mode === 'cockpit' ? plane.pitch : plane.pitch * 0.55;
    const fwd = [Math.sin(h) * Math.cos(p), Math.sin(p), Math.cos(h) * Math.cos(p)];
    const right0 = [Math.cos(h), 0, -Math.sin(h)];
    const up0 = [
      fwd[1] * right0[2] - fwd[2] * right0[1],
      fwd[2] * right0[0] - fwd[0] * right0[2],
      fwd[0] * right0[1] - fwd[1] * right0[0],
    ];
    const roll = mode === 'cockpit' ? plane.roll : plane.roll * 0.72;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const right = right0.map((v, i) => v * cr + up0[i] * sr);
    const up = right0.map((v, i) => -v * sr + up0[i] * cr);
    let pos;
    if (mode === 'cockpit') {
      pos = [plane.x, plane.y + 2.4, plane.z];
    } else {
      pos = [
        plane.x - Math.sin(h) * 42,
        plane.y + 13.5 - plane.pitch * 10,
        plane.z - Math.cos(h) * 42,
      ];
      const floor = terrainHeight(pos[0], pos[2]) + 6;
      if (pos[1] < floor) pos[1] = floor;
    }
    return { pos, fwd, right, up, focal: this.H * 0.98 };
  }

  toCam(cam, x, y, z) {
    const dx = x - cam.pos[0], dy = y - cam.pos[1], dz = z - cam.pos[2];
    return [
      dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2],
      dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2],
      dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2],
    ];
  }

  project(cam, c) {
    if (c[2] < 3) return null;
    return {
      x: this.W / 2 + (c[0] / c[2]) * cam.focal,
      y: this.H / 2 - (c[1] / c[2]) * cam.focal,
      z: c[2],
      scale: cam.focal / c[2],
    };
  }

  point(cam, x, y, z) {
    return this.project(cam, this.toCam(cam, x, y, z));
  }

  // Clip a camera-space polygon against the near plane, then fill it.
  fillPoly(cam, worldPts, fill) {
    let pts = worldPts.map((p) => this.toCam(cam, p[0], p[1], p[2]));
    const clipped = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a[2] >= 5) clipped.push(a);
      if ((a[2] >= 5) !== (b[2] >= 5)) {
        const t = (5 - a[2]) / (b[2] - a[2]);
        clipped.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), 5]);
      }
    }
    if (clipped.length < 3) return;
    const ctx = this.ctx;
    ctx.beginPath();
    clipped.forEach((c, i) => {
      const s = this.project(cam, c);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  draw(state) {
    const { plane, elapsed } = state;
    const cam = this.cameraFor(plane, state.cameraMode);
    this.cam = cam;
    this.drawSky(state, cam);
    this.drawClouds(state, cam);
    this.drawTerrain(state, cam);
    this.drawRoadAndRiver(state, cam);
    this.drawRunway(state, cam);
    this.drawProps(state, cam);
    this.drawLanterns(state, cam);
    this.drawRings(state, cam);
    this.drawPlaneShadow(state, cam);
    this.updateTrails(state);
    if (state.cameraMode === 'cockpit') this.drawCockpit(state);
    else this.drawPlane(state);
    void elapsed;
  }

  drawSky(state, cam) {
    const ctx = this.ctx;
    const horizonY = this.H / 2 + Math.sin(state.plane.pitch * 0.55) * this.H * 0.55;
    const grad = ctx.createLinearGradient(0, 0, 0, this.H);
    grad.addColorStop(0, '#2e5f9e');
    grad.addColorStop(0.42, '#7fb2dd');
    grad.addColorStop(0.62, '#cfe3ee');
    grad.addColorStop(0.72, '#f6d9a8'); // dawn gold at the horizon
    grad.addColorStop(1, '#e8c491');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.W, this.H);

    // The rising sun, east over the ridge.
    const sun = this.point(cam, state.plane.x + 9000, 1500, state.plane.z + 2600);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 340);
      glow.addColorStop(0, 'rgba(255,244,200,0.95)');
      glow.addColorStop(0.18, 'rgba(255,214,140,0.55)');
      glow.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sun.x - 340, sun.y - 340, 680, 680);
      ctx.beginPath();
      ctx.arc(sun.x, sun.y, 34, 0, Math.PI * 2);
      ctx.fillStyle = '#fff3cf';
      ctx.fill();
    }

    // Distant ridge silhouettes so the horizon never looks empty.
    ctx.save();
    ctx.translate(this.W / 2, horizonY);
    ctx.rotate(state.plane.roll * 0.72);
    for (const [amp, col, base] of [[64, 'rgba(96,124,158,0.55)', 6], [38, 'rgba(74,104,128,0.65)', 16]]) {
      ctx.beginPath();
      ctx.moveTo(-this.W, base + 90);
      for (let x = -this.W; x <= this.W; x += 46) {
        const n = hash2(Math.floor((x + state.plane.heading * 900) / 46), amp);
        ctx.lineTo(x, base - amp * (0.35 + n * 0.85));
      }
      ctx.lineTo(this.W, base + 90);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
    }
    ctx.restore();
  }

  drawClouds(state, cam) {
    const ctx = this.ctx;
    const items = [];
    for (const cloud of state.clouds) {
      const drift = (state.elapsed * 3.2) % 9000;
      let x = cloud.x + drift;
      if (x > state.plane.x + 4600) x -= 9000;
      const p = this.point(cam, x, cloud.y, cloud.z);
      if (p && p.z < 7000) items.push({ cloud, p, x });
    }
    items.sort((a, b) => b.p.z - a.p.z);
    for (const { cloud, p } of items) {
      const s = cloud.s * p.scale * 0.9;
      if (s < 6) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      for (let i = 0; i < cloud.puffs; i++) {
        const ox = (hash2(cloud.seed, i) - 0.5) * s * 1.7;
        const oy = (hash2(i, cloud.seed) - 0.5) * s * 0.34;
        const r = s * (0.34 + hash2(cloud.seed + i, 3) * 0.3);
        const g = ctx.createRadialGradient(ox, oy - r * 0.3, r * 0.1, ox, oy, r);
        g.addColorStop(0, 'rgba(255,252,246,0.88)');
        g.addColorStop(0.75, 'rgba(246,238,228,0.5)');
        g.addColorStop(1, 'rgba(240,232,220,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(ox, oy, r * 1.35, r * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawTerrain(state, cam) {
    const plane = state.plane;
    const step = 150;
    const half = 23;
    const cx = Math.round(plane.x / step) * step;
    const cz = Math.round(plane.z / step) * step;
    const cells = [];
    for (let i = -half; i < half; i++) {
      for (let j = -half; j < half; j++) {
        const x0 = cx + i * step, z0 = cz + j * step;
        const mx = x0 + step / 2, mz = z0 + step / 2;
        const c = this.toCam(cam, mx, terrainHeight(mx, mz), mz);
        if (c[2] < -step) continue;
        cells.push({ x0, z0, depth: c[2] });
      }
    }
    cells.sort((a, b) => b.depth - a.depth);
    const fog = [207, 224, 233];
    for (const cell of cells) {
      const { x0, z0 } = cell;
      const corners = [
        [x0, z0], [x0 + step, z0], [x0 + step, z0 + step], [x0, z0 + step],
      ].map(([x, z]) => [x, terrainHeight(x, z), z]);
      const mx = x0 + step / 2, mz = z0 + step / 2;
      const mh = terrainHeight(mx, mz);
      const slope = Math.abs(corners[1][1] - corners[0][1]) / step
        + Math.abs(corners[3][1] - corners[0][1]) / step;
      let col = terrainColour(mx, mz, mh, slope);
      // Dawn shading: east faces catch the light, west faces cool.
      const shade = clamp(0.82 + (corners[0][1] - corners[1][1]) / step * 0.55
        + (corners[2][1] - corners[0][1]) / step * 0.12, 0.55, 1.22);
      col = col.map((v) => clamp(v * shade, 0, 255));
      if (mh < 1.5) {
        const sparkle = 0.9 + 0.18 * Math.sin(state.elapsed * 1.7 + mx * 0.02 + mz * 0.013);
        col = col.map((v) => clamp(v * sparkle, 0, 255));
      }
      const fogT = clamp((cell.depth - 1400) / 2600, 0, 0.88);
      col = mix(col, fog, fogT);
      this.fillPoly(cam, corners, css(col));
    }
  }

  drawRoadAndRiver(state, cam) {
    // Coast road winding north, and the road into Lanternwick.
    const road = [];
    for (let z = -2600; z <= 4200; z += 220) {
      const x = -640 + 190 * Math.sin(z * 0.0007 + 1.2);
      road.push([x, terrainHeight(x, z) + 1.2, z]);
    }
    this.drawRibbon(cam, road, 13, 'rgba(84,80,76,0.9)');
    const townRoad = [];
    for (let t = 0; t <= 1.001; t += 0.08) {
      const x = lerp(60, 520, t), z = lerp(2720, 2500, t);
      townRoad.push([x, terrainHeight(x, z) + 1.2, z]);
    }
    this.drawRibbon(cam, townRoad, 11, 'rgba(90,85,80,0.9)');
    void state;
  }

  drawRibbon(cam, pts, width, fill) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay, az] = pts[i];
      const [bx, by, bz] = pts[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      const px = (-dz / len) * width / 2, pz = (dx / len) * width / 2;
      this.fillPoly(cam, [
        [ax - px, ay, az - pz], [ax + px, ay, az + pz],
        [bx + px, by, bz + pz], [bx - px, by, bz - pz],
      ], fill);
    }
  }

  drawRunway(state, cam) {
    const y = RUNWAY.elevation + 1.4;
    const hw = RUNWAY.width / 2;
    // Asphalt strip with a lighter shoulder.
    this.fillPoly(cam, [
      [RUNWAY.x - hw - 9, y - 0.4, RUNWAY.zSouth - 26], [RUNWAY.x + hw + 9, y - 0.4, RUNWAY.zSouth - 26],
      [RUNWAY.x + hw + 9, y - 0.4, RUNWAY.zNorth + 26], [RUNWAY.x - hw - 9, y - 0.4, RUNWAY.zNorth + 26],
    ], '#5b6066');
    this.fillPoly(cam, [
      [RUNWAY.x - hw, y, RUNWAY.zSouth], [RUNWAY.x + hw, y, RUNWAY.zSouth],
      [RUNWAY.x + hw, y, RUNWAY.zNorth], [RUNWAY.x - hw, y, RUNWAY.zNorth],
    ], '#3d4249');
    // Threshold piano keys.
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const x = RUNWAY.x + i * 8.4;
      this.fillPoly(cam, [
        [x - 2.4, y + 0.15, RUNWAY.zSouth + 14], [x + 2.4, y + 0.15, RUNWAY.zSouth + 14],
        [x + 2.4, y + 0.15, RUNWAY.zSouth + 52], [x - 2.4, y + 0.15, RUNWAY.zSouth + 52],
      ], 'rgba(245,245,240,0.95)');
    }
    // Centreline dashes and edge lines.
    for (let z = RUNWAY.zSouth + 90; z < RUNWAY.zNorth - 40; z += 92) {
      this.fillPoly(cam, [
        [RUNWAY.x - 1.1, y + 0.15, z], [RUNWAY.x + 1.1, y + 0.15, z],
        [RUNWAY.x + 1.1, y + 0.15, z + 44], [RUNWAY.x - 1.1, y + 0.15, z + 44],
      ], 'rgba(245,245,240,0.9)');
    }
    for (const side of [-1, 1]) {
      this.fillPoly(cam, [
        [RUNWAY.x + side * (hw - 2), y + 0.12, RUNWAY.zSouth],
        [RUNWAY.x + side * (hw - 0.6), y + 0.12, RUNWAY.zSouth],
        [RUNWAY.x + side * (hw - 0.6), y + 0.12, RUNWAY.zNorth],
        [RUNWAY.x + side * (hw - 2), y + 0.12, RUNWAY.zNorth],
      ], 'rgba(250,214,110,0.9)');
    }
    // Runway number, readable on final.
    const num = this.point(cam, RUNWAY.x, y + 0.4, RUNWAY.zSouth + 105);
    if (num && num.z < 2400) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(num.x, num.y);
      ctx.rotate(state.plane.roll * 0.72);
      ctx.scale(1, 0.42);
      ctx.font = `700 ${Math.max(9, 30 * num.scale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(245,245,240,0.92)';
      ctx.fillText('36', 0, 0);
      ctx.restore();
    }
    // Edge lights and PAPI glidepath lights beside the threshold.
    const ctx = this.ctx;
    for (let z = RUNWAY.zSouth; z <= RUNWAY.zNorth; z += 120) {
      for (const side of [-1, 1]) {
        const p = this.point(cam, RUNWAY.x + side * (hw + 5), y + 1.6, z);
        if (!p || p.z > 3200) continue;
        const r = clamp(2.6 * p.scale, 1.1, 5);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,226,150,0.95)';
        ctx.fill();
      }
    }
    const plane = state.plane;
    const glide = plane.y - RUNWAY.elevation;
    const dist = Math.max(1, RUNWAY.zSouth - plane.z);
    const onGlide = glide / dist;
    for (let i = 0; i < 4; i++) {
      const p = this.point(cam, RUNWAY.x - hw - 26 - i * 7, y + 2, RUNWAY.zSouth + 120);
      if (!p || p.z > 3200) continue;
      const white = onGlide > 0.045 + i * 0.012;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(3 * p.scale, 1.4, 6), 0, Math.PI * 2);
      ctx.fillStyle = white ? '#ffffff' : '#ff5040';
      ctx.fill();
    }
  }

  drawProps(state, cam) {
    const ctx = this.ctx;
    const items = [];
    for (const prop of state.props) {
      const dx = prop.x - state.plane.x, dz = prop.z - state.plane.z;
      if (dx * dx + dz * dz > 3000 * 3000) continue;
      const p = this.point(cam, prop.x, prop.y, prop.z);
      if (p) items.push({ prop, p });
    }
    items.sort((a, b) => b.p.z - a.p.z);
    for (const { prop, p } of items) {
      const s = p.scale;
      if (prop.kind === 'pine') {
        const hgt = 17 * prop.s * s;
        if (hgt < 2.5) continue;
        ctx.fillStyle = '#5a4632';
        ctx.fillRect(p.x - 0.5 * s, p.y - hgt * 0.22, Math.max(1, s), hgt * 0.22);
        for (let layer = 0; layer < 3; layer++) {
          const w = (9 - layer * 2.4) * prop.s * s;
          const baseY = p.y - hgt * (0.16 + layer * 0.27);
          ctx.beginPath();
          ctx.moveTo(p.x - w / 2, baseY);
          ctx.lineTo(p.x + w / 2, baseY);
          ctx.lineTo(p.x, baseY - hgt * 0.42);
          ctx.closePath();
          ctx.fillStyle = ['#2e5d3a', '#356b42', '#3e7a4b'][layer];
          ctx.fill();
        }
      } else if (prop.kind === 'house') {
        const w = 26 * prop.s * s, hgt = 13 * prop.s * s;
        if (w < 3) continue;
        const walls = ['#e8dcc4', '#dfc9a8', '#e3e0d4', '#d9b48f'][Math.floor(prop.hue * 4)];
        ctx.fillStyle = walls;
        ctx.fillRect(p.x - w / 2, p.y - hgt, w, hgt);
        ctx.beginPath();
        ctx.moveTo(p.x - w * 0.58, p.y - hgt);
        ctx.lineTo(p.x + w * 0.58, p.y - hgt);
        ctx.lineTo(p.x, p.y - hgt * 1.62);
        ctx.closePath();
        ctx.fillStyle = prop.hue > 0.5 ? '#9c4a38' : '#6d5a4a';
        ctx.fill();
        if (w > 14) {
          ctx.fillStyle = 'rgba(255,214,130,0.9)';
          ctx.fillRect(p.x - w * 0.3, p.y - hgt * 0.68, w * 0.16, hgt * 0.3);
          ctx.fillRect(p.x + w * 0.14, p.y - hgt * 0.68, w * 0.16, hgt * 0.3);
        }
      } else if (prop.kind === 'turbine') {
        const hgt = 74 * s;
        if (hgt < 4) continue;
        ctx.strokeStyle = 'rgba(240,244,246,0.95)';
        ctx.lineWidth = Math.max(1, 2.2 * s);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y - hgt);
        ctx.stroke();
        const hubY = p.y - hgt;
        const blade = 30 * s;
        const ang = state.elapsed * 1.15 + prop.rot;
        ctx.lineWidth = Math.max(1, 1.7 * s);
        for (let i = 0; i < 3; i++) {
          const a = ang + (i * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.moveTo(p.x, hubY);
          ctx.lineTo(p.x + Math.cos(a) * blade, hubY + Math.sin(a) * blade);
          ctx.stroke();
        }
      } else if (prop.kind === 'lighthouse') {
        const hgt = 58 * s;
        if (hgt < 4) continue;
        for (let i = 0; i < 5; i++) {
          ctx.fillStyle = i % 2 ? '#c8402f' : '#f4efe4';
          const wTop = (9 - i * 0.9) * s, wBot = (9.9 - i * 0.9) * s;
          const yBot = p.y - (hgt * i) / 5, yTop = p.y - (hgt * (i + 1)) / 5;
          ctx.beginPath();
          ctx.moveTo(p.x - wBot / 2, yBot);
          ctx.lineTo(p.x + wBot / 2, yBot);
          ctx.lineTo(p.x + wTop / 2, yTop);
          ctx.lineTo(p.x - wTop / 2, yTop);
          ctx.closePath();
          ctx.fill();
        }
        const lampY = p.y - hgt - 4 * s;
        const beam = 0.5 + 0.5 * Math.sin(state.elapsed * 0.9);
        ctx.beginPath();
        ctx.arc(p.x, lampY, Math.max(2, 4.4 * s), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,236,160,${0.55 + beam * 0.45})`;
        ctx.fill();
      } else if (prop.kind === 'tower') {
        const w = 30 * s, hgt = 52 * s;
        if (w < 3) continue;
        ctx.fillStyle = '#cfd4d8';
        ctx.fillRect(p.x - w * 0.22, p.y - hgt, w * 0.44, hgt);
        ctx.fillStyle = '#2c4a63';
        ctx.fillRect(p.x - w / 2, p.y - hgt - 15 * s, w, 15 * s);
        ctx.fillStyle = 'rgba(170,220,245,0.9)';
        ctx.fillRect(p.x - w / 2 + 2, p.y - hgt - 13 * s, w - 4, 8 * s);
        ctx.fillStyle = '#c8402f';
        ctx.fillRect(p.x - w / 2 - 2, p.y - hgt - 18 * s, w + 4, 3.4 * s);
      } else if (prop.kind === 'hangar') {
        const w = 92 * prop.s * s, hgt = 34 * prop.s * s;
        if (w < 4) continue;
        ctx.fillStyle = '#7d8b94';
        ctx.beginPath();
        ctx.moveTo(p.x - w / 2, p.y);
        ctx.lineTo(p.x - w / 2, p.y - hgt * 0.55);
        ctx.quadraticCurveTo(p.x, p.y - hgt * 1.25, p.x + w / 2, p.y - hgt * 0.55);
        ctx.lineTo(p.x + w / 2, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#5d6b74';
        ctx.fillRect(p.x - w * 0.32, p.y - hgt * 0.62, w * 0.64, hgt * 0.62);
      } else if (prop.kind === 'windsock') {
        const hgt = 26 * s;
        if (hgt < 3) continue;
        ctx.strokeStyle = '#e8e8e8';
        ctx.lineWidth = Math.max(1, 1.6 * s);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y - hgt);
        ctx.stroke();
        const flap = Math.sin(state.elapsed * 6) * 2.4 * s;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - hgt);
        ctx.lineTo(p.x + 17 * s, p.y - hgt + 3 * s + flap);
        ctx.lineTo(p.x, p.y - hgt + 6.4 * s);
        ctx.closePath();
        ctx.fillStyle = '#e8762c';
        ctx.fill();
      } else if (prop.kind === 'boat') {
        const w = 30 * prop.s * s;
        if (w < 3) continue;
        ctx.fillStyle = '#e9e2d2';
        ctx.beginPath();
        ctx.moveTo(p.x - w / 2, p.y);
        ctx.lineTo(p.x + w / 2, p.y);
        ctx.lineTo(p.x + w * 0.34, p.y + 5 * s);
        ctx.lineTo(p.x - w * 0.34, p.y + 5 * s);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y - 30 * prop.s * s);
        ctx.lineTo(p.x + w * 0.4, p.y - 2 * s);
        ctx.closePath();
        ctx.fillStyle = 'rgba(250,248,240,0.95)';
        ctx.fill();
      }
    }
  }

  drawLanterns(state, cam) {
    const ctx = this.ctx;
    for (const lantern of state.lanterns) {
      if (lantern.taken) continue;
      const bobY = lantern.y + Math.sin(state.elapsed * 1.4 + lantern.bobPhase) * 4;
      const p = this.point(cam, lantern.x, bobY, lantern.z);
      if (!p || p.z > 3600) continue;
      const r = clamp(11 * p.scale, 2, 30);
      const glow = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, r * 2.6);
      glow.addColorStop(0, 'rgba(255,214,110,0.75)');
      glow.addColorStop(1, 'rgba(255,190,80,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 0.82, r, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#f7b733';
      ctx.fill();
      ctx.strokeStyle = '#b96a12';
      ctx.lineWidth = Math.max(1, r * 0.09);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - r * 0.82, p.y);
      ctx.quadraticCurveTo(p.x, p.y + r * 0.4, p.x + r * 0.82, p.y);
      ctx.stroke();
      ctx.fillStyle = '#7a4a16';
      ctx.fillRect(p.x - r * 0.22, p.y + r * 0.96, r * 0.44, r * 0.34);
    }
  }

  drawRings(state, cam) {
    const ctx = this.ctx;
    const sorted = state.rings
      .map((ring) => ({ ring, c: this.point(cam, ring.x, ring.y, ring.z) }))
      .filter((item) => item.c && item.c.z < 5200)
      .sort((a, b) => b.c.z - a.c.z);
    for (const { ring, c } of sorted) {
      const isNext = ring.index === state.nextRing;
      const pulse = isNext ? 1 + Math.sin(state.elapsed * 4.2) * 0.035 : 1;
      // Light pillar so the next ring reads from kilometres away.
      if (isNext) {
        const groundY = Math.max(terrainHeight(ring.x, ring.z), 0);
        const base = this.point(cam, ring.x, groundY, ring.z);
        const top = this.point(cam, ring.x, ring.y + ring.radius * 2.6, ring.z);
        if (base && top) {
          const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
          grad.addColorStop(0, 'rgba(255,205,90,0)');
          grad.addColorStop(1, 'rgba(255,205,90,0.20)');
          ctx.fillStyle = grad;
          const wTop = Math.max(3, ring.radius * 0.5 * top.scale);
          const wBase = Math.max(5, ring.radius * 0.9 * base.scale);
          ctx.beginPath();
          ctx.moveTo(top.x - wTop, top.y);
          ctx.lineTo(top.x + wTop, top.y);
          ctx.lineTo(base.x + wBase, base.y);
          ctx.lineTo(base.x - wBase, base.y);
          ctx.closePath();
          ctx.fill();
        }
      }
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const p = this.point(
          cam,
          ring.x + Math.cos(a) * ring.radius * pulse,
          ring.y + Math.sin(a) * ring.radius * pulse,
          ring.z,
        );
        if (p) pts.push(p);
      }
      if (pts.length < 8) continue;
      const colour = ring.passed ? '110,231,160' : isNext ? '255,196,64' : '110,205,235';
      const alpha = ring.passed ? 0.5 : isNext ? 1 : 0.55;
      for (const [width, a] of [[13, 0.16], [7, 0.4], [3.4, 1]]) {
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.strokeStyle = `rgba(${colour},${a * alpha})`;
        ctx.lineWidth = clamp(width * c.scale * 1.6, 1, width * 2.2);
        ctx.stroke();
      }
      // Ring number riding the top of the hoop.
      const label = this.point(cam, ring.x, ring.y + ring.radius * pulse + 7, ring.z);
      if (label && c.z < 3000) {
        ctx.font = `800 ${clamp(17 * c.scale * 2.2, 10, 30)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(${colour},${alpha})`;
        ctx.fillText(String(ring.index + 1), label.x, label.y);
      }
      // Chevrons on the next ring pointing through it.
      if (isNext && c.z < 2600) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.fillStyle = 'rgba(255,214,110,0.9)';
        const s = clamp(15 * c.scale * 2, 7, 26);
        const bob = Math.sin(state.elapsed * 4.2) * s * 0.16;
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.5 + bob);
        ctx.lineTo(0, s * 0.34 + bob);
        ctx.lineTo(s, -s * 0.5 + bob);
        ctx.lineTo(s, -s * 0.05 + bob);
        ctx.lineTo(0, s * 0.8 + bob);
        ctx.lineTo(-s, -s * 0.05 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  drawPlaneShadow(state, cam) {
    const plane = state.plane;
    const groundY = Math.max(terrainHeight(plane.x, plane.z), 0);
    const p = this.point(cam, plane.x + 14, groundY + 1, plane.z + 6);
    if (!p) return;
    const heightAbove = plane.y - groundY;
    const alpha = clamp(0.42 - heightAbove / 900, 0.05, 0.42);
    const r = clamp(26 * p.scale, 4, 90);
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(plane.roll * 0.4);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.7, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(20,34,28,${alpha})`;
    ctx.fill();
    ctx.restore();
  }

  updateTrails(state) {
    const plane = state.plane;
    if (state.mode === 'flying' && plane.speedKnots > 78 && !plane.onGround) {
      const spread = 15;
      const rx = Math.cos(plane.heading), rz = -Math.sin(plane.heading);
      this.trails.push({
        x: plane.x - rx * spread, y: plane.y - 0.6, z: plane.z - rz * spread, life: 1,
      });
      this.trails.push({
        x: plane.x + rx * spread, y: plane.y - 0.6, z: plane.z + rz * spread, life: 1,
      });
    }
    const ctx = this.ctx;
    this.trails = this.trails.filter((t) => (t.life -= 0.016) > 0);
    if (this.trails.length > 220) this.trails.splice(0, this.trails.length - 220);
    for (const t of this.trails) {
      const p = this.point(this.cam, t.x, t.y, t.z);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(2.6 * p.scale, 0.7, 6), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${t.life * 0.30})`;
      ctx.fill();
    }
  }

  // The Kestrel from behind: long tapered wings, orange cheatline,
  // teal tail, spinning prop blur, blinking nav lights.
  drawPlane(state) {
    const plane = state.plane;
    const ctx = this.ctx;
    const cx = this.W / 2;
    const cy = this.H * 0.575 + plane.pitch * this.H * 0.10;
    const s = Math.min(this.W, this.H) / 780;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.roll * 0.88);
    ctx.scale(s, s);

    const wing = (side) => {
      ctx.beginPath();
      ctx.moveTo(side * 18, 6);
      ctx.lineTo(side * 238, -26);
      ctx.quadraticCurveTo(side * 252, -27, side * 250, -16);
      ctx.lineTo(side * 196, 16);
      ctx.lineTo(side * 26, 30);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -30, 0, 32);
      g.addColorStop(0, '#f2ede0');
      g.addColorStop(0.55, '#ddd5c2');
      g.addColorStop(1, '#b9ae97');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,80,64,0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Orange tip and aileron hinge line.
      ctx.beginPath();
      ctx.moveTo(side * 206, -22);
      ctx.lineTo(side * 238, -26);
      ctx.quadraticCurveTo(side * 252, -27, side * 250, -16);
      ctx.lineTo(side * 226, 4);
      ctx.lineTo(side * 202, 0);
      ctx.closePath();
      ctx.fillStyle = '#e8762c';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(side * 120, 2);
      ctx.lineTo(side * 196, -6);
      ctx.strokeStyle = 'rgba(90,80,64,0.4)';
      ctx.stroke();
      // Flap / gear hints under the wing.
      if (plane.flaps) {
        ctx.fillStyle = '#c9bfa8';
        ctx.fillRect(side > 0 ? 34 : -118, 24, 84, 13);
      }
      if (plane.gear) {
        ctx.strokeStyle = '#3a3f45';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(side * 74, 22);
        ctx.lineTo(side * 80, 58);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(side * 81, 66, 9, 13, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#23272c';
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(side * 81, 66, 4, 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#9aa4ac';
        ctx.fill();
      }
    };
    wing(-1);
    wing(1);

    // Tailplane and fin.
    ctx.beginPath();
    ctx.moveTo(-86, 52);
    ctx.lineTo(-20, 40);
    ctx.lineTo(20, 40);
    ctx.lineTo(86, 52);
    ctx.lineTo(78, 64);
    ctx.lineTo(-78, 64);
    ctx.closePath();
    ctx.fillStyle = '#e6dfcd';
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,80,64,0.5)';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7, 58);
    ctx.quadraticCurveTo(-9, 6, 0, -34);
    ctx.quadraticCurveTo(10, 4, 8, 58);
    ctx.closePath();
    const finGrad = ctx.createLinearGradient(0, -34, 0, 58);
    finGrad.addColorStop(0, '#1f7a8c');
    finGrad.addColorStop(1, '#155e6e');
    ctx.fillStyle = finGrad;
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('K2', 0, 26);

    // Fuselage, spine to nose.
    ctx.beginPath();
    ctx.moveTo(-25, 66);
    ctx.quadraticCurveTo(-34, 6, -27, -34);
    ctx.quadraticCurveTo(-20, -72, 0, -78);
    ctx.quadraticCurveTo(20, -72, 27, -34);
    ctx.quadraticCurveTo(34, 6, 25, 66);
    ctx.quadraticCurveTo(0, 76, -25, 66);
    ctx.closePath();
    const body = ctx.createLinearGradient(-34, 0, 34, 0);
    body.addColorStop(0, '#cbbfa6');
    body.addColorStop(0.32, '#f4efe1');
    body.addColorStop(0.62, '#e9e1cd');
    body.addColorStop(1, '#b3a68d');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,80,64,0.45)';
    ctx.stroke();
    // Cheatline stripes sweeping back.
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 24, -40);
      ctx.quadraticCurveTo(side * 31, 8, side * 21, 60);
      ctx.lineTo(side * 14, 60);
      ctx.quadraticCurveTo(side * 22, 8, side * 16, -38);
      ctx.closePath();
      ctx.fillStyle = '#e8762c';
      ctx.fill();
    }
    // Canopy glass with a dawn glint.
    ctx.beginPath();
    ctx.ellipse(0, -38, 17, 30, 0, 0, Math.PI * 2);
    const glass = ctx.createLinearGradient(-16, -66, 16, -12);
    glass.addColorStop(0, '#bfe6f2');
    glass.addColorStop(0.45, '#4d84a8');
    glass.addColorStop(1, '#274b66');
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,50,66,0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-6, -52, 5, 13, 0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fill();

    // Propeller blur disc and blades ahead of the nose.
    ctx.save();
    ctx.translate(0, -80);
    ctx.beginPath();
    ctx.ellipse(0, 0, 62, 15, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(40,44,50,${plane.engineOn ? 0.20 : 0.06})`;
    ctx.fill();
    ctx.rotate(plane.propAngle);
    ctx.fillStyle = 'rgba(35,38,44,0.75)';
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.ellipse(0, -34, 6.5, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(0, -80, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#e8762c';
    ctx.fill();

    // Navigation lights: red left, green right, strobing tail.
    const blink = Math.sin(state.elapsed * 6.5) > 0.72;
    const light = (x, y, colour, r) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, colour);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    };
    light(-248, -18, 'rgba(255,70,60,0.9)', 5);
    light(248, -18, 'rgba(70,255,140,0.9)', 5);
    if (blink) light(0, 70, 'rgba(255,255,255,0.95)', 6);
    ctx.restore();
  }

  // Cockpit view: canopy frame, nose and prop; gauges live in the HUD.
  drawCockpit(state) {
    const plane = state.plane;
    const ctx = this.ctx;
    const s = Math.min(this.W, this.H) / 780;
    ctx.save();
    ctx.translate(this.W / 2, this.H);
    ctx.scale(s, s);
    // Nose cowling.
    ctx.beginPath();
    ctx.moveTo(-150, 0);
    ctx.quadraticCurveTo(-120, -150, -52, -196);
    ctx.quadraticCurveTo(0, -216, 52, -196);
    ctx.quadraticCurveTo(120, -150, 150, 0);
    ctx.closePath();
    const cowl = ctx.createLinearGradient(-150, 0, 150, 0);
    cowl.addColorStop(0, '#b3a68d');
    cowl.addColorStop(0.5, '#f0e9d8');
    cowl.addColorStop(1, '#a99b81');
    ctx.fillStyle = cowl;
    ctx.fill();
    ctx.fillStyle = '#e8762c';
    ctx.fillRect(-150, -34, 300, 12);
    // Prop blur.
    ctx.save();
    ctx.translate(0, -208);
    ctx.beginPath();
    ctx.ellipse(0, 0, 190, 30, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(40,44,50,${plane.engineOn ? 0.16 : 0.05})`;
    ctx.fill();
    ctx.rotate(plane.propAngle);
    ctx.fillStyle = 'rgba(35,38,44,0.6)';
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.ellipse(0, -95, 13, 95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.restore();
    // Canopy frame pillars.
    ctx.strokeStyle = 'rgba(34,42,50,0.92)';
    ctx.lineWidth = Math.max(8, this.H * 0.018);
    ctx.beginPath();
    ctx.moveTo(this.W * 0.06, this.H);
    ctx.quadraticCurveTo(this.W * 0.16, this.H * 0.34, this.W * 0.34, this.H * 0.1);
    ctx.moveTo(this.W * 0.94, this.H);
    ctx.quadraticCurveTo(this.W * 0.84, this.H * 0.34, this.W * 0.66, this.H * 0.1);
    ctx.moveTo(this.W * 0.34, this.H * 0.1);
    ctx.quadraticCurveTo(this.W * 0.5, this.H * 0.02, this.W * 0.66, this.H * 0.1);
    ctx.stroke();
  }
}
