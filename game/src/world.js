// Lantern Coast: deterministic terrain, the ring course, the runway and
// every prop the renderer plants. Pure data + maths, no DOM, so the node
// test can import it and check the course is flyable end to end.
//
// Coordinates: x = metres east, z = metres north, y = metres up.
// The sea lies west (negative x), the ridge rises east, the valley and
// runway 36 sit between them. The course starts south and runs north.

export const RUNWAY = {
  x: 0,
  zSouth: 2600,
  zNorth: 3560,
  width: 64,
  headingDeg: 0, // runway 36: land flying north
  elevation: 18,
};

export function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function smoothNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Height of the ground (or sea floor) at a point, in metres.
export function terrainHeight(x, z) {
  // Coastline wanders; west of it the land falls away into the sea.
  const coast = -1150 + 320 * Math.sin(z * 0.00042) + 140 * Math.sin(z * 0.0013 + 2.1);
  const seaFall = smoothstep(coast + 260, coast - 520, x);
  // Eastern ridge, taller to the north-east.
  const ridge = smoothstep(900, 3000, x) * (430 + 260 * smoothstep(-500, 4200, z));
  const hills = smoothNoise(x * 0.0011, z * 0.0011) * 90
    + smoothNoise(x * 0.0042 + 7, z * 0.0042) * 26
    + smoothNoise(x * 0.016, z * 0.016) * 5;
  let h = 14 + hills * (0.25 + 0.75 * smoothstep(-500, 1600, x)) + ridge
    + ridge * smoothNoise(x * 0.0022 + 3, z * 0.0022) * 0.55;
  // River carving its way from the ridge to the sea, south of the town.
  const riverZ = 900 + 260 * Math.sin(x * 0.0009 + 0.6);
  const riverCut = Math.exp(-((z - riverZ) ** 2) / (2 * 95 * 95));
  h = lerp(h, 6, riverCut * smoothstep(2200, 200, x) * 0.85);
  // Flatten the airfield plateau and the town shelf beside it.
  const fieldDist = Math.max(Math.abs(x - RUNWAY.x) - 260, Math.abs(z - 3080) - 760);
  h = lerp(RUNWAY.elevation, h, smoothstep(-60, 420, fieldDist));
  const townDist = Math.hypot(x - 520, z - 2500);
  h = lerp(26, h, smoothstep(240, 700, townDist));
  h = lerp(h, -26, seaFall);
  return h;
}

export function isWater(x, z) {
  return terrainHeight(x, z) < 1.5;
}

// Biome colour for a terrain cell, by height, slope and patchwork fields.
export function terrainColour(x, z, h, slope) {
  if (h < 1.5) return [38, 105, 140]; // sea
  if (h < 7) return [222, 199, 148]; // sand
  if (slope > 0.85) return [128, 116, 108]; // bare rock
  if (h > 560) return [238, 240, 244]; // snow caps
  if (h > 330) return [112, 128, 96]; // high moor
  // Patchwork fields in the valley: each parcel gets its own crop colour.
  const parcel = hash2(Math.floor(x / 340), Math.floor(z / 340));
  if (x > -950 && x < 950 && h < 130) {
    if (parcel < 0.34) return [106, 168, 74]; // young wheat green
    if (parcel < 0.55) return [196, 172, 84]; // ripe grain gold
    if (parcel < 0.74) return [82, 142, 66]; // pasture
    if (parcel < 0.88) return [148, 112, 78]; // ploughed earth
    return [70, 122, 84]; // orchard rows
  }
  if (h > 170) return [74, 116, 70]; // pine forest slopes
  return [96, 152, 78]; // meadow
}

// The ring course for a mission: a weaving climb up the coast, over the
// river, around the lighthouse point, then a long final to runway 36.
export function buildCourse(mission) {
  const anchors = [
    { x: 0, y: 340, z: -1500 },
    { x: -460, y: 395, z: -980 },
    { x: 300, y: 315, z: -430 },
    { x: -620, y: 445, z: 120 },
    { x: 140, y: 355, z: 640 },
    { x: 680, y: 475, z: 1080 },
    { x: -300, y: 405, z: 1480 },
    { x: 330, y: 320, z: 1820 },
    { x: -160, y: 275, z: 2080 },
    { x: 0, y: 215, z: 2300 },
  ];
  const rings = [];
  for (let i = 0; i < mission.rings; i++) {
    const t = mission.rings === 1 ? 0 : i / (mission.rings - 1);
    const pos = t * (anchors.length - 1);
    const a = anchors[Math.floor(pos)];
    const b = anchors[Math.min(anchors.length - 1, Math.floor(pos) + 1)];
    const f = pos - Math.floor(pos);
    rings.push({
      index: i,
      x: lerp(a.x, b.x, f),
      y: lerp(a.y, b.y, f),
      z: lerp(a.z, b.z, f),
      radius: mission.ringRadius,
      passed: false,
    });
  }
  // The last anchor sits on the extended centreline south of the field,
  // so threading the final ring leaves a straight-in descent to runway 36.
  return rings;
}

// Golden lantern balloons drifting just off the racing line: fly through
// one to top up fuel and score. Deterministic per mission.
export function buildLanterns(mission, rings) {
  const lanterns = [];
  for (let i = 0; i < rings.length; i += 2) {
    const r = rings[i];
    const side = i % 4 === 0 ? 1 : -1;
    lanterns.push({
      x: r.x + side * (r.radius + 95),
      y: r.y + 26,
      z: r.z + 130,
      taken: false,
      bobPhase: hash2(i, 77) * Math.PI * 2,
    });
  }
  return lanterns;
}

// Props scattered by a seeded walk so every visit sees the same coast.
export function buildProps() {
  const props = [];
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  // Pine trees on the slopes and field edges.
  for (let i = 0; i < 900; i++) {
    const x = -1600 + rand() * 4600;
    const z = -2400 + rand() * 8200;
    const h = terrainHeight(x, z);
    if (h < 9 || h > 480) continue;
    if (Math.abs(x) < 300 && z > 2100 && z < 4100) continue; // keep field clear
    props.push({ kind: 'pine', x, z, y: h, s: 0.8 + rand() * 0.9, rot: rand() * 6.28 });
  }
  // The town of Lanternwick beside the airfield.
  for (let i = 0; i < 130; i++) {
    const x = 520 + (rand() - 0.5) * 760;
    const z = 2500 + (rand() - 0.5) * 820;
    const h = terrainHeight(x, z);
    if (h < 8) continue;
    props.push({
      kind: 'house', x, z, y: h, s: 0.8 + rand() * 0.7, rot: (rand() - 0.5) * 0.6,
      hue: rand(),
    });
  }
  // Wind turbines along the western bluff.
  for (let i = 0; i < 7; i++) {
    const z = -1400 + i * 720;
    const x = -820 + 120 * Math.sin(z * 0.001);
    props.push({ kind: 'turbine', x, z, y: terrainHeight(x, z), s: 1, rot: rand() * 6.28 });
  }
  // Lighthouse on the point, control tower, hangars, boats, windsock.
  props.push({ kind: 'lighthouse', x: -980, z: 1450, y: terrainHeight(-980, 1450), s: 1, rot: 0 });
  props.push({ kind: 'tower', x: 190, z: 2950, y: RUNWAY.elevation, s: 1, rot: 0 });
  props.push({ kind: 'hangar', x: 260, z: 2750, y: RUNWAY.elevation, s: 1, rot: 0 });
  props.push({ kind: 'hangar', x: 260, z: 3300, y: RUNWAY.elevation, s: 0.85, rot: 0 });
  props.push({ kind: 'windsock', x: 95, z: 2680, y: RUNWAY.elevation, s: 1, rot: 0 });
  for (let i = 0; i < 9; i++) {
    const x = -1900 - rand() * 900;
    const z = -1800 + rand() * 6400;
    props.push({ kind: 'boat', x, z, y: 0, s: 0.8 + rand() * 0.8, rot: rand() * 6.28 });
  }
  return props;
}

// Clouds: soft billboards parked at altitude, drifting slowly east.
export function buildClouds() {
  const clouds = [];
  let seed = 987654;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: -2600 + rand() * 6800,
      y: 620 + rand() * 420,
      z: -2800 + rand() * 9200,
      s: 130 + rand() * 240,
      puffs: 4 + Math.floor(rand() * 4),
      seed: rand() * 100,
    });
  }
  return clouds;
}

export function distanceToRunwayThreshold(plane) {
  return Math.hypot(plane.x - RUNWAY.x, plane.z - RUNWAY.zSouth);
}

export function onRunway(plane) {
  return Math.abs(plane.x - RUNWAY.x) <= RUNWAY.width / 2
    && plane.z >= RUNWAY.zSouth - 30 && plane.z <= RUNWAY.zNorth + 30;
}
