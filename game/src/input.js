// Velocity Rush — keyboard input (arrows + WASD), with edge-triggered keys
// for menus (Enter to start, R to restart, P pause, M mute).
'use strict';

const Input = {
  keys: {},
  pressed: {}, // edge-triggered: true only on the frame the key went down

  init() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!this.keys[e.key]) this.pressed[e.key] = true;
      this.keys[e.key] = true;
    });
    window.addEventListener('keyup', (e) => { this.keys[e.key] = false; });
    window.addEventListener('blur', () => { this.keys = {}; });
  },

  // Driving state: arrows or WASD.
  drive() {
    const k = this.keys;
    return {
      up: !!(k.ArrowUp || k.w || k.W),
      down: !!(k.ArrowDown || k.s || k.S),
      left: !!(k.ArrowLeft || k.a || k.A),
      right: !!(k.ArrowRight || k.d || k.D),
    };
  },

  // True once when the key is pressed (consumed by the caller each frame).
  hit(...names) {
    return names.some((n) => !!this.pressed[n]);
  },

  endFrame() {
    this.pressed = {};
  },
};
