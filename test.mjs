// Deterministic local checks for Skyward Rings: course shape, ring
// threading, stall behaviour, fuel burn and a full landing rollout.
// Run with `node test.mjs`.
import assert from 'node:assert';
import { MISSIONS } from './game/src/config.js';
import { buildCourse, buildLanterns, terrainHeight, RUNWAY } from './game/src/world.js';
import { newPlane, stepFlight, ringCrossing } from './game/src/flight.js';

for (const mission of MISSIONS) {
  const rings = buildCourse(mission);
  assert.equal(rings.length, mission.rings, `${mission.id} ring count`);
  for (let i = 1; i < rings.length; i++) {
    assert.ok(rings[i].z > rings[i - 1].z, 'rings run north in order');
    const gap = Math.hypot(rings[i].x - rings[i - 1].x, rings[i].z - rings[i - 1].z);
    assert.ok(gap > 200 && gap < 1500, `ring gap flyable: ${gap}`);
  }
  const last = rings[rings.length - 1];
  assert.ok(last.z < RUNWAY.zSouth, 'last ring before the threshold');
  assert.ok(Math.abs(last.x) < 220, 'last ring near the centreline');
  for (const ring of rings) {
    assert.ok(ring.y > terrainHeight(ring.x, ring.z) + 60, 'ring clears terrain');
  }
  assert.ok(buildLanterns(mission, rings).length >= 4, 'lanterns placed');
}

// Ring crossing: dead centre, edge, and a clean miss.
const ring = { x: 0, y: 300, z: 100, radius: 40 };
assert.equal(ringCrossing({ x: 0, y: 300, z: 90 }, { x: 0, y: 300, z: 110 }, ring), 0);
assert.ok(ringCrossing({ x: 30, y: 300, z: 90 }, { x: 30, y: 300, z: 110 }, ring) > 0.7);
assert.equal(ringCrossing({ x: 90, y: 300, z: 90 }, { x: 90, y: 300, z: 110 }, ring), null);

// Stall: slow + nose up drops the nose and sinks.
{
  const plane = newPlane(MISSIONS[0]);
  plane.speedKnots = 44;
  plane.pitch = 0.4;
  let stalled = false;
  let minPitch = plane.pitch;
  for (let i = 0; i < 90; i++) {
    const { events } = stepFlight(plane,
      { throttleDelta: 0, pitchInput: 1, rollInput: 0 }, 1 / 30, { wind: 0, gust: 0 }, i / 30);
    if (events.includes('stall')) stalled = true;
    minPitch = Math.min(minPitch, plane.pitch);
  }
  assert.ok(stalled, 'stall event fires');
  assert.ok(minPitch < 0, 'nose drops in the stall');
}

// Fuel burns faster at full throttle than at idle.
{
  const fast = newPlane(MISSIONS[0]);
  const slow = newPlane(MISSIONS[0]);
  fast.throttle = 1;
  slow.throttle = 0;
  for (let i = 0; i < 600; i++) {
    stepFlight(fast, { throttleDelta: 0, pitchInput: 0, rollInput: 0 }, 1 / 30, { wind: 0, gust: 0 }, i / 30);
    stepFlight(slow, { throttleDelta: 0, pitchInput: 0, rollInput: 0 }, 1 / 30, { wind: 0, gust: 0 }, i / 30);
  }
  assert.ok(fast.fuel < slow.fuel - 1, 'throttle burns fuel');
}

// A tidy final: gear down, gentle sink, rollout to a stop on runway 36.
{
  const plane = newPlane(MISSIONS[0]);
  Object.assign(plane, {
    x: 0, y: RUNWAY.elevation + 26, z: RUNWAY.zSouth - 420,
    heading: 0, pitch: -0.045, speedKnots: 66, throttle: 0.34,
    gear: true, flaps: true,
  });
  let landed = false;
  for (let i = 0; i < 30 * 90 && !plane.crashed; i++) {
    const pitchAsk = plane.onGround ? 0
      : Math.max(-1, Math.min(1, (-0.05 - plane.pitch) * 2.4));
    const { events } = stepFlight(plane,
      { throttleDelta: plane.onGround ? -1 : 0, pitchInput: pitchAsk, rollInput: 0 },
      1 / 30, { wind: 0, gust: 0 }, i / 30);
    if (events.includes('landed')) landed = true;
    if (plane.onGround) plane.brakes = true;
    if (landed) break;
  }
  assert.ok(landed, `landing rollout completes (crashed=${plane.crashed}, z=${Math.round(plane.z)})`);
  assert.ok(plane.z < RUNWAY.zNorth + 60, 'stops on the strip');
}

// Terrain sanity: sea west, ridge east, flat field.
assert.ok(terrainHeight(-2400, 0) < 0, 'sea to the west');
assert.ok(terrainHeight(2800, 2000) > 300, 'ridge to the east');
assert.ok(Math.abs(terrainHeight(0, 3080) - RUNWAY.elevation) < 2, 'flat airfield');

console.log('Skyward Rings local checks: all passed');
