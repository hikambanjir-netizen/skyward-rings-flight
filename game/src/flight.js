// The Kestrel K-2 flight model: arcade-honest physics. Throttle buys
// speed, pitch trades speed for height, bank turns the nose, flaps and
// gear add drag, thin air and gusts push back. Pure maths, no DOM.

import { TUNING } from './config.js';
import { terrainHeight, onRunway, RUNWAY } from './world.js';

export const KNOTS_TO_MS = 0.514444;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function newPlane(mission) {
  return {
    x: 0, y: TUNING.startAltitude, z: -2100,
    heading: 0, // radians, 0 = north, clockwise seen from above
    pitch: 0, // radians, positive = nose up
    roll: 0, // radians, positive = banked right
    speedKnots: TUNING.startSpeedKnots,
    throttle: TUNING.cruiseThrottle,
    fuel: mission.fuel,
    hull: 100,
    flaps: false,
    gear: false,
    brakes: false,
    verticalSpeed: 0, // m/s, positive climbing
    stalled: false,
    onGround: false,
    crashed: false,
    landed: false,
    engineOn: true,
    propAngle: 0,
  };
}

// controls: { throttleDelta, pitchInput, rollInput } each in -1..1,
// pitchInput positive = pull back = nose up.
export function stepFlight(plane, controls, dt, weather, elapsed) {
  if (plane.crashed || plane.landed) return { events: [] };
  const events = [];
  dt = Math.min(dt, 0.05);

  // Throttle lever moves, then the engine chases it if fuel remains.
  plane.throttle = clamp(plane.throttle + controls.throttleDelta * dt * 0.55, 0, 1);
  if (plane.fuel <= 0) {
    plane.fuel = 0;
    if (plane.engineOn) { plane.engineOn = false; events.push('fuel-empty'); }
  }
  const burn = TUNING.fuelBurnPerSecond * (0.25 + plane.throttle * plane.throttle);
  if (plane.engineOn) plane.fuel = Math.max(0, plane.fuel - burn * dt);

  // Stick: pitch and roll ease toward the pilot's ask, slower when slow.
  const authority = clamp(plane.speedKnots / 95, 0.35, 1.15);
  const targetRoll = controls.rollInput * 1.05; // ~60 degrees of bank
  plane.roll = lerp(plane.roll, targetRoll, 1 - Math.exp(-dt * 3.2 * authority));
  const pitchRate = controls.pitchInput * 0.62 * authority;
  plane.pitch = clamp(plane.pitch + pitchRate * dt, -0.72, 0.62);
  if (Math.abs(controls.pitchInput) < 0.05 && !plane.stalled) {
    plane.pitch = lerp(plane.pitch, 0.02, 1 - Math.exp(-dt * 0.55)); // trim
  }

  // Stall: too slow for the nose-up ask and the wing drops.
  const stallLine = TUNING.stallSpeedKnots - (plane.flaps ? 9 : 0);
  const wasStalled = plane.stalled;
  plane.stalled = !plane.onGround && plane.speedKnots < stallLine && plane.pitch > -0.08;
  if (plane.stalled && !wasStalled) events.push('stall');
  if (plane.stalled) {
    plane.pitch = lerp(plane.pitch, -0.42, 1 - Math.exp(-dt * 2.4));
    plane.roll += Math.sin(elapsed * 7.3) * dt * 0.35; // wing rock
  }

  // Energy: thrust accelerates, drag and climbing bleed speed.
  const thrust = plane.engineOn ? plane.throttle * 26 : 0;
  const dragBase = 0.00155 * plane.speedKnots * plane.speedKnots;
  const dragExtra = (plane.flaps ? 1.9 : 0) + (plane.gear ? 1.2 : 0)
    + (plane.brakes && !plane.onGround ? 4.5 : 0)
    + Math.abs(plane.roll) * 1.6;
  const gravityTrade = -Math.sin(plane.pitch) * 30;
  plane.speedKnots = clamp(
    plane.speedKnots + (thrust - dragBase - dragExtra + gravityTrade) * dt,
    plane.onGround ? 0 : TUNING.minSpeedKnots * 0.55, TUNING.maxSpeedKnots + 26,
  );
  if (plane.speedKnots > TUNING.maxSpeedKnots && plane.hull > 0) {
    plane.hull = Math.max(0, plane.hull - dt * 1.4); // overspeed stress
    if (Math.random() < dt * 0.4) events.push('overspeed');
  }

  // Turning: bank is what swings the heading, tighter when slow.
  const turnRate = Math.tan(clamp(plane.roll, -1.1, 1.1)) * 9.81
    / Math.max(24, plane.speedKnots * KNOTS_TO_MS);
  plane.heading += turnRate * dt;

  // Gusts shove the airframe around on the harder missions.
  const gust = weather.gust * Math.sin(elapsed * 0.9 + plane.z * 0.001)
    + weather.gust * 0.6 * Math.sin(elapsed * 2.7);
  const windEast = weather.wind + gust; // sea breeze blows inland (+x)

  const speedMs = plane.speedKnots * KNOTS_TO_MS;
  const climb = Math.sin(plane.pitch) * speedMs * (plane.stalled ? 0.25 : 1)
    - (plane.stalled ? 7.5 : 0);
  plane.verticalSpeed = lerp(plane.verticalSpeed, climb, 1 - Math.exp(-dt * 3));
  plane.x += (Math.sin(plane.heading) * Math.cos(plane.pitch) * speedMs + windEast * 0.32) * dt;
  plane.z += Math.cos(plane.heading) * Math.cos(plane.pitch) * speedMs * dt;
  plane.y += plane.verticalSpeed * dt;
  if (plane.onGround) {
    // Rolling out: stay pinned to the strip, no trim-induced hops.
    plane.y = Math.max(terrainHeight(plane.x, plane.z), 0) + 2.2;
    plane.verticalSpeed = 0;
    plane.pitch = lerp(plane.pitch, 0, 1 - Math.exp(-dt * 4));
  }
  plane.propAngle += dt * (plane.engineOn ? 14 + plane.throttle * 46 : 3);

  // Ground contact: landing, bouncing, or writing the Kestrel off.
  const ground = Math.max(terrainHeight(plane.x, plane.z), 0);
  if (plane.y <= ground + 2.2) {
    plane.y = ground + 2.2;
    const overRunway = onRunway(plane);
    const headingError = Math.abs(angleDelta(plane.heading, 0));
    const sink = -plane.verticalSpeed;
    if (overRunway && plane.gear && headingError < 0.42 && sink < 6.5
      && plane.speedKnots < 118 && Math.abs(plane.roll) < 0.5) {
      plane.onGround = true;
      plane.pitch = lerp(plane.pitch, 0, 0.4);
      plane.verticalSpeed = 0;
      if (sink > 3.4) {
        plane.hull = Math.max(0, plane.hull - (sink - 3.4) * 9);
        events.push('hard-landing');
      } else if (!plane.touchedDown) {
        events.push('touchdown');
      }
      plane.touchedDown = true;
      // Roll out: brakes and drag bleed the speed to a stop.
      plane.speedKnots = Math.max(0, plane.speedKnots - dt * (plane.brakes ? 26 : 9));
      plane.z += plane.speedKnots * KNOTS_TO_MS * dt;
      plane.x = lerp(plane.x, RUNWAY.x, dt * 0.35);
      plane.heading = lerp(plane.heading, 0, dt * 1.2);
      if (plane.speedKnots < 7) {
        plane.landed = true;
        events.push('landed');
      }
    } else if (sink < 2.2 && plane.speedKnots < 70 && ground > 2 && !overRunway) {
      // A lucky meadow arrival: bent, alive, sortie over.
      plane.crashed = true;
      plane.hull = Math.min(plane.hull, 34);
      events.push('meadow-arrival');
    } else {
      plane.crashed = true;
      plane.hull = 0;
      events.push(ground <= 2.5 ? 'ditched' : 'crashed');
    }
  } else {
    plane.onGround = false;
  }
  return { events };
}

export function angleDelta(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function headingDegrees(plane) {
  const deg = Math.round(((plane.heading * 180) / Math.PI) % 360);
  return ((deg % 360) + 360) % 360;
}

// Did the plane thread the ring this step? Rings face the course, so a
// pass is crossing the ring's z-plane inside its radius. Returns the
// offset from centre (0 = dead centre) or null.
export function ringCrossing(prev, plane, ring) {
  if (prev.z < ring.z && plane.z >= ring.z) {
    const t = (ring.z - prev.z) / Math.max(0.001, plane.z - prev.z);
    const cx = lerp(prev.x, plane.x, t);
    const cy = lerp(prev.y, plane.y, t);
    const offset = Math.hypot(cx - ring.x, cy - ring.y);
    return offset <= ring.radius ? offset / ring.radius : null;
  }
  return null;
}

export function nearLantern(plane, lantern, elapsed) {
  const bobY = lantern.y + Math.sin(elapsed * 1.4 + lantern.bobPhase) * 4;
  return Math.hypot(plane.x - lantern.x, plane.y - bobY, plane.z - lantern.z) < 34;
}
