// Keyboard and mouse flight controls. Held keys feed the flight model
// every frame; taps (gear, flaps, pause...) fire callbacks once.

export class Controls {
  constructor(canvas, onAction) {
    this.keys = new Set();
    this.onAction = onAction;
    this.mouseSteer = null; // {x, y} in -1..1 while dragging
    this.dragging = false;

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        const action = {
          f: 'flaps', g: 'gear', b: 'brakes', c: 'camera', p: 'pause',
          h: 'help', r: 'restart', m: 'mute', enter: 'confirm',
          escape: 'pause', '1': 'mission1', '2': 'mission2', '3': 'mission3',
        }[k];
        if (action) this.onAction(action);
      }
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.mouseSteer = { x: 0, y: 0 };
      canvas.setPointerCapture(e.pointerId);
      this.onAction('pointer');
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = (e.clientX - this.dragStart.x) / 220;
      const dy = (e.clientY - this.dragStart.y) / 220;
      this.mouseSteer = {
        x: Math.max(-1, Math.min(1, dx)),
        y: Math.max(-1, Math.min(1, dy)),
      };
    });
    const endDrag = () => {
      this.dragging = false;
      this.mouseSteer = null;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  // Continuous stick + throttle asks for the flight model, each -1..1.
  read() {
    const k = this.keys;
    let roll = 0, pitch = 0, throttle = 0;
    if (k.has('a') || k.has('arrowleft')) roll -= 1;
    if (k.has('d') || k.has('arrowright')) roll += 1;
    // Real stick sense: pull back (down arrow) to climb, push to dive.
    if (k.has('arrowdown')) pitch += 1;
    if (k.has('arrowup')) pitch -= 1;
    if (k.has('w') || k.has('shift')) throttle += 1;
    if (k.has('s') || k.has('control')) throttle -= 1;
    if (this.mouseSteer) {
      roll = this.mouseSteer.x;
      pitch = this.mouseSteer.y; // drag down = pull back = climb
    }
    return { rollInput: roll, pitchInput: pitch, throttleDelta: throttle };
  }
}
