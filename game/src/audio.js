// Velocity Rush — synthesized sound (WebAudio, no audio files).
// Engine hum follows speed, plus countdown beeps, a lap chime and a short
// finish fanfare. Everything is generated; the game ships zero audio files.
'use strict';

const AudioSys = {
  ctx: null,
  muted: false,
  engineOsc: null,
  engineGain: null,
  skidGain: null,
  started: false,

  ensure() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      // Engine: sawtooth through a low-pass filter.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();
      // Skid: looped noise buffer through a band-pass.
      const len = this.ctx.sampleRate * 0.5;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      noise.connect(bp);
      bp.connect(this.skidGain);
      this.skidGain.connect(this.ctx.destination);
      noise.start();
      this.started = true;
    } catch (e) {
      this.ctx = null; // audio unavailable: the game plays silent, never crashes
    }
  },

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },

  // Called every frame while racing.
  update(speed, drifting, racing) {
    if (!this.ctx || this.muted) {
      if (this.engineGain) this.engineGain.gain.value = 0;
      if (this.skidGain) this.skidGain.gain.value = 0;
      return;
    }
    const t = this.ctx.currentTime;
    const norm = Math.min(1, Math.abs(speed) / VR.PLAYER_TOP_SPEED);
    this.engineOsc.frequency.setTargetAtTime(55 + norm * 165, t, 0.05);
    this.engineGain.gain.setTargetAtTime(racing ? 0.05 + norm * 0.05 : 0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(drifting && racing ? 0.06 : 0, t, 0.05);
  },

  beep(freq, dur, when = 0, type = 'square', vol = 0.12) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  },

  countdown(final) {
    this.beep(final ? 880 : 440, final ? 0.5 : 0.18);
  },

  lapChime() {
    this.beep(660, 0.12, 0, 'sine', 0.14);
    this.beep(990, 0.2, 0.12, 'sine', 0.14);
  },

  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => this.beep(f, 0.22, i * 0.14, 'triangle', 0.16));
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.update(0, false, false);
    return this.muted;
  },
};
