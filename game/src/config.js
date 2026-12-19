// Skyward Rings — mission table and shared tuning constants.
// A dawn mail run over Lantern Coast: thread every sky-ring in order,
// mind the fuel gauge, then put the little Kestrel down on runway 36.

export const GAME_TITLE = 'Skyward Rings';
export const GAME_SUBTITLE = 'The Lantern Coast Mail Run';
export const PLANE_NAME = 'Kestrel K-2';

export const MISSIONS = [
  {
    id: 'dawn-patrol',
    name: '1 · Dawn Patrol',
    blurb: 'Eight wide rings over calm fields. Learn the Kestrel, land gentle.',
    rings: 8,
    ringRadius: 46,
    fuel: 100,
    wind: 0,
    gust: 0,
    parSeconds: 210,
    scoreScale: 1,
  },
  {
    id: 'lantern-coast',
    name: '2 · Lantern Coast',
    blurb: 'Ten rings along the cliffs, a steady sea breeze pushing you inland.',
    rings: 10,
    ringRadius: 38,
    fuel: 88,
    wind: 6,
    gust: 2.5,
    parSeconds: 250,
    scoreScale: 1.5,
  },
  {
    id: 'storm-ledger',
    name: '3 · Storm Ledger',
    blurb: 'Twelve narrow rings, gusting crosswind, thin fuel. For steady hands.',
    rings: 12,
    ringRadius: 30,
    fuel: 76,
    wind: 11,
    gust: 6,
    parSeconds: 290,
    scoreScale: 2.2,
  },
];

export const TUNING = {
  startAltitude: 340, // metres above the valley floor
  startSpeedKnots: 96,
  minSpeedKnots: 34, // below this the wing lets go
  maxSpeedKnots: 168,
  stallSpeedKnots: 52,
  cruiseThrottle: 0.62,
  fuelBurnPerSecond: 0.16, // at full throttle; idle sips
  ringScore: 400,
  centreBonus: 350,
  lanternScore: 150,
  lanternFuel: 14,
  landingScore: 900,
  smoothLandingBonus: 600,
};

export const KEYS_HELP = [
  ['W / S or Shift / Ctrl', 'Throttle up / down'],
  ['← → or A / D', 'Bank left / right (turn)'],
  ['↑ ↓', 'Nose down / up (climb with ↓, like a real stick)'],
  ['Mouse drag', 'Steer: drag left/right to bank, up/down for pitch'],
  ['F', 'Flaps (slower, steadier approach)'],
  ['G', 'Landing gear'],
  ['B', 'Wheel brakes / air brake'],
  ['C', 'Camera: chase / cockpit'],
  ['P or Esc', 'Pause'],
  ['H', 'Help overlay'],
  ['R', 'Restart the sortie'],
  ['M', 'Mute sound'],
];

export function gradeFor(score, mission) {
  const ratio = score / (mission.scoreScale * 5200);
  if (ratio >= 0.92) return 'S';
  if (ratio >= 0.78) return 'A';
  if (ratio >= 0.62) return 'B';
  if (ratio >= 0.45) return 'C';
  return 'D';
}
