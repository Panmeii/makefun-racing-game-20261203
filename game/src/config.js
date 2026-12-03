// Velocity Rush — configuration and constants.
// Original game by the entry author for the make.fun best-racing-game bounty.
'use strict';

const VR = {
  // Canvas (logical) size.
  VIEW_W: 1280,
  VIEW_H: 720,

  // Race rules.
  LAPS: 3,
  RIVALS: 3,
  COUNTDOWN_MS: 3000,

  // Car physics (world units are pixels; 1 px ~ 0.45 km/h on the HUD).
  PLAYER_ACCEL: 460,
  PLAYER_BRAKE: 780,
  PLAYER_REVERSE_MAX: 170,
  PLAYER_TOP_SPEED: 640,
  PLAYER_TURN: 2.9,          // rad/s at full lock and full speed
  GRIP: 3.2,                 // lateral velocity damping (1/s)
  OFFROAD_DRAG: 1.9,         // extra drag (1/s) when off the asphalt
  OFFROAD_TOP: 0.42,         // top-speed factor off-road
  WALL_BOUNCE: 0.45,         // speed kept after a wall hit

  // Track.
  ROAD_HALF: 74,             // half width of the asphalt
  CAR_HALF_W: 13,            // car half width (for wall clamping)
  CAR_HALF_L: 22,            // car half length

  // Colours.
  COLORS: {
    grassA: '#3f8f3a',
    grassB: '#377f33',
    asphalt: '#3a3d44',
    asphaltEdge: '#e8e8e8',
    kerbRed: '#d23b2e',
    kerbWhite: '#f2f2f2',
    line: '#f5d90a',
    player: '#ffcf3d',
    playerDark: '#c78d00',
    rivals: ['#e5484d', '#3e8ef7', '#8b5cf6'],
    rivalDark: ['#9e1f24', '#1c4f9e', '#4c2a9e'],
    hud: '#ffffff',
  },

  // Sunset Loop Circuit — closed loop control points (clockwise).
  // The loop is closed: the spline wraps from the last point back to the first.
  TRACK_POINTS: [
    [714, 544], [1530, 391], [2465, 425], [3230, 714],
    [3536, 1292], [3366, 1904], [2754, 2312], [1904, 2210],
    [1224, 2414], [612, 2108], [442, 1394], [510, 884],
  ],

  // Rival names (original characters, no real-world drivers).
  RIVALS: [
    { name: 'Mira', color: 0 },
    { name: 'Kaito', color: 1 },
    { name: 'Zola', color: 2 },
  ],
};

// Track metadata shared by the game and by main.ts verification:
// the spline is closed, so point 0 and point N coincide.
VR.TRACK_CLOSED = true;
VR.TRACK_POINT_COUNT = VR.TRACK_POINTS.length;
