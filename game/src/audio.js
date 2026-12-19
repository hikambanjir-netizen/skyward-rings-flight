// All sound is synthesised live with WebAudio: a puttering engine whose
// pitch follows the throttle, wind that rises with airspeed, ring chimes,
// a stall buzzer and a little dawn melody on the title screen. No files.

export class SoundDeck {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.melodyTimer = null;
  }

  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;

    // Engine: two detuned saws through a low-pass, plus exhaust putter LFO.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 58;
    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 29;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    const putter = ctx.createOscillator();
    putter.type = 'square';
    putter.frequency.value = 13;
    const putterGain = ctx.createGain();
    putterGain.gain.value = 0.012;
    putter.connect(putterGain);
    putterGain.connect(this.engineGain.gain);
    this.engineOsc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(ctx.destination);
    this.engineOsc.start();
    sub.start();
    putter.start();
    this.subOsc = sub;
    this.putter = putter;

    // Wind: filtered noise, gain follows airspeed.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 640;
    windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(ctx.destination);
    noise.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx) {
      if (muted) this.ctx.suspend();
      else this.ctx.resume();
    }
  }

  updateFlight(plane, flying) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rpm = plane.engineOn ? 0.25 + plane.throttle * 0.75 : 0;
    this.engineOsc.frequency.setTargetAtTime(46 + rpm * 92, t, 0.08);
    this.subOsc.frequency.setTargetAtTime(23 + rpm * 46, t, 0.08);
    this.putter.frequency.setTargetAtTime(9 + rpm * 21, t, 0.08);
    this.engineGain.gain.setTargetAtTime(flying && plane.engineOn ? 0.028 + rpm * 0.045 : 0, t, 0.12);
    const wind = flying ? Math.min(0.09, Math.max(0, (plane.speedKnots - 55)) * 0.0009) : 0;
    this.windGain.gain.setTargetAtTime(wind, t, 0.2);
  }

  tone(freq, when, dur, type = 'sine', gain = 0.12) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, ctx.currentTime + when);
    g.gain.linearRampToValueAtTime(gain, ctx.currentTime + when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + when + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + dur + 0.05);
  }

  ringChime(centred) {
    this.tone(880, 0, 0.35, 'sine', 0.14);
    this.tone(1318, 0.09, 0.4, 'sine', 0.12);
    if (centred) this.tone(1760, 0.18, 0.55, 'triangle', 0.13);
  }

  lanternChime() {
    this.tone(659, 0, 0.3, 'triangle', 0.11);
    this.tone(988, 0.1, 0.42, 'triangle', 0.11);
  }

  stallBuzz() {
    this.tone(196, 0, 0.22, 'square', 0.05);
    this.tone(196, 0.26, 0.22, 'square', 0.05);
  }

  touchdownThump() {
    this.tone(72, 0, 0.3, 'sine', 0.22);
    this.tone(118, 0.03, 0.2, 'triangle', 0.1);
  }

  crashThud() {
    this.tone(52, 0, 0.7, 'sawtooth', 0.2);
    this.tone(38, 0.08, 0.9, 'sine', 0.24);
  }

  victoryFanfare() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, i * 0.16, 0.6, 'triangle', 0.13));
    this.tone(1318, 0.68, 0.9, 'sine', 0.12);
  }

  click() {
    this.tone(740, 0, 0.08, 'triangle', 0.06);
  }

  // A slow original dawn melody while the title screen is up.
  startTitleMelody() {
    if (!this.ctx || this.melodyTimer) return;
    const notes = [392, 494, 587, 494, 440, 587, 659, 587, 494, 440, 392, 330];
    let i = 0;
    const play = () => {
      this.tone(notes[i % notes.length], 0, 0.85, 'triangle', 0.045);
      this.tone(notes[i % notes.length] / 2, 0, 0.85, 'sine', 0.03);
      i++;
    };
    play();
    this.melodyTimer = setInterval(play, 620);
  }

  stopTitleMelody() {
    if (this.melodyTimer) {
      clearInterval(this.melodyTimer);
      this.melodyTimer = null;
    }
  }
}
