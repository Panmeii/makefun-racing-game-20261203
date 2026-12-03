// Velocity Rush — cars, physics, AI rivals and race rules.
// One file holds the simulation so the render layer stays dumb: it only
// draws the state this file produces.
'use strict';

function makeCar(opts) {
  return {
    name: opts.name,
    isPlayer: !!opts.isPlayer,
    color: opts.color,
    dark: opts.dark,
    // Pose on the track.
    x: opts.x, y: opts.y, heading: opts.heading,
    speed: 0,               // signed forward speed, px/s
    vx: 0, vy: 0,           // velocity vector (for drift feel)
    steer: 0,               // smoothed steering input -1..1
    // Race progress.
    sample: opts.sample || 0,
    lapsDone: 0,           // full laps completed (start-line crossing starts lap 1)
    totalDist: 0,           // continuous distance covered (never wraps at the line)
    progress: 0,           // distance along the current lap (0..track length)
    finished: false,
    finishTime: null,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    // Cosmetics / feedback.
    offroad: false,
    drifting: false,
    lateral: 0,
    // AI only.
    aiOffset: opts.aiOffset || 0,
    aiSkill: opts.aiSkill || 1,
  };
}

// Steering + throttle model: arcade grip with a touch of drift.
// `input` is { up, down, left, right } for the player; AI builds its own.
function stepCar(car, input, dt, track) {
  const halfW = VR.ROAD_HALF;
  const top = car.isPlayer ? VR.PLAYER_TOP_SPEED : VR.PLAYER_TOP_SPEED * car.aiSkill;

  // --- steering (smoothed, weaker at very low speed, reversed when reversing)
  const steerTarget = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 10);
  const speedFactor = Math.min(1, Math.abs(car.speed) / 180);
  const dir = car.speed >= 0 ? 1 : -1;
  car.heading += car.steer * VR.PLAYER_TURN * speedFactor * dir * dt;

  // --- longitudinal: throttle, brake/reverse, drag, off-road penalty
  if (input.up) car.speed += VR.PLAYER_ACCEL * dt;
  if (input.down) {
    if (car.speed > 30) car.speed -= VR.PLAYER_BRAKE * dt;
    else car.speed -= VR.PLAYER_ACCEL * 0.6 * dt; // reverse
  }
  if (!input.up && !input.down) car.speed -= car.speed * 0.55 * dt; // coast drag
  car.speed -= car.speed * 0.12 * dt; // rolling drag
  if (car.offroad) {
    car.speed -= car.speed * VR.OFFROAD_DRAG * dt;
    const cap = top * VR.OFFROAD_TOP;
    if (car.speed > cap) car.speed = Math.max(cap, car.speed - 900 * dt);
    if (car.speed < -VR.PLAYER_REVERSE_MAX * 0.5) car.speed = -VR.PLAYER_REVERSE_MAX * 0.5;
  }
  if (car.speed > top) car.speed = top;
  if (car.speed < -VR.PLAYER_REVERSE_MAX) car.speed = -VR.PLAYER_REVERSE_MAX;

  // --- integrate with lateral grip (velocity follows heading, mostly)
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const fwd = car.vx * fx + car.vy * fy;
  const latX = car.vx - fwd * fx;
  const latY = car.vy - fwd * fy;
  const grip = car.offroad ? VR.GRIP * 0.45 : VR.GRIP;
  const keep = Math.exp(-grip * dt);
  car.vx = fwd * fx + latX * keep;
  car.vy = fwd * fy + latY * keep;
  // Re-assert forward speed so throttle actually moves the car.
  const curFwd = car.vx * fx + car.vy * fy;
  car.vx += (car.speed - curFwd) * fx;
  car.vy += (car.speed - curFwd) * fy;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Drift flag: lateral slide while turning hard at speed.
  const latSpeed = Math.abs(latX * keep + latY * keep);
  car.drifting = Math.abs(car.speed) > 260 && Math.abs(car.steer) > 0.55 && latSpeed > 40;

  // --- track position: nearest sample, off-road flag, wall clamp
  const near = nearestSample(track, car.x, car.y, car.sample);
  car.sample = near.index;
  car.lateral = lateralOffset(track, car.sample, car.x, car.y);
  car.offroad = Math.abs(car.lateral) > halfW - 4;
  const limit = halfW - VR.CAR_HALF_W - 2;
  if (Math.abs(car.lateral) > limit) {
    // Push the car back inside the wall and scrub speed.
    const s = track.samples[car.sample];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    const over = Math.abs(car.lateral) - limit;
    const sign = car.lateral > 0 ? 1 : -1;
    car.x -= nx * sign * over;
    car.y -= ny * sign * over;
    car.speed *= VR.WALL_BOUNCE;
    car.vx *= VR.WALL_BOUNCE;
    car.vy *= VR.WALL_BOUNCE;
    car.lateral = lateralOffset(track, car.sample, car.x, car.y);
  }
  return car;
}

// Simple circle-ish car-vs-car collision: push apart, share speed.
function collideCars(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 44;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const avg = (a.speed + b.speed) / 2;
        a.speed = avg * 0.92 + a.speed * 0.08;
        b.speed = avg * 0.92 + b.speed * 0.08;
      }
    }
  }
}

// --- AI driver -------------------------------------------------------------
// Follow the racing line: a point ahead on the spline, offset sideways per
// car, with a target speed that drops on sharp curvature. A little
// rubber-banding keeps the race close without ever teleporting a rival.
function aiInput(car, track, raceTime) {
  const look = 26; // samples ahead (~200 px)
  const target = track.samples[(car.sample + look) % track.count];
  const aimX = target.x + -Math.sin(target.heading) * car.aiOffset;
  const aimY = target.y + Math.cos(target.heading) * car.aiOffset;
  const dx = aimX - car.x;
  const dy = aimY - car.y;
  let want = Math.atan2(dy, dx) - car.heading;
  while (want > Math.PI) want -= 2 * Math.PI;
  while (want < -Math.PI) want += 2 * Math.PI;

  // Target speed from curvature a little ahead.
  let curve = 0;
  for (let k = 0; k < 40; k += 8) curve = Math.max(curve, Math.abs(track.samples[(car.sample + k) % track.count].curve));
  let targetSpeed = VR.PLAYER_TOP_SPEED * car.aiSkill;
  if (curve > 0.0011) targetSpeed *= 0.62;
  else if (curve > 0.0006) targetSpeed *= 0.8;
  // Rubber band: trailing rivals get a small boost, leaders ease off.
  const behind = car.totalDist < (aiInput._leaderDist || 0);
  if (behind) targetSpeed *= 1.06;

  return {
    up: car.speed < targetSpeed,
    down: car.speed > targetSpeed + 60 || Math.abs(want) > 1.1,
    left: want < -0.06,
    right: want > 0.06,
  };
}

// --- Race ------------------------------------------------------------------
function makeRace() {
  const track = buildTrack(VR.TRACK_POINTS, 70);
  const start = startPose(track);
  const cars = [];
  // Grid: player last, rivals ahead, staggered across the road.
  const grid = [
    { name: VR.RIVALS[0].name, color: VR.COLORS.rivals[0], dark: VR.COLORS.rivalDark[0], slot: 0 },
    { name: VR.RIVALS[1].name, color: VR.COLORS.rivals[1], dark: VR.COLORS.rivalDark[1], slot: 1 },
    { name: VR.RIVALS[2].name, color: VR.COLORS.rivals[2], dark: VR.COLORS.rivalDark[2], slot: 2 },
    { name: 'You', color: VR.COLORS.player, dark: VR.COLORS.playerDark, slot: 3, player: true },
  ];
  grid.forEach((g, gi) => {
    const back = 70 + Math.floor(gi / 2) * 70;      // rows of two
    const side = gi % 2 === 0 ? -34 : 34;           // left / right of centre
    const idx = (track.count - Math.round(back / (track.length / track.count)) + track.count) % track.count;
    const s = track.samples[idx];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    cars.push(makeCar({
      name: g.name, isPlayer: !!g.player, color: g.color, dark: g.dark,
      x: s.x + nx * side, y: s.y + ny * side, heading: s.heading,
      sample: idx, aiOffset: g.player ? 0 : (gi % 2 === 0 ? -26 : 26),
      aiSkill: g.player ? 1 : [0.97, 0.94, 0.91][gi],
    }));
  });
  // Seed each car's lap progress from its grid slot so the first frame's
  // distance delta is ~0 instead of a whole lap.
  cars.forEach((c) => { c.progress = lapProgress({ track }, c); });
  return {
    track, cars,
    state: 'title',        // title | countdown | racing | finished
    countdownT: 0,
    raceTime: 0,
    player: cars[3],
    positions: [cars[3], cars[0], cars[1], cars[2]],
    winner: null,
    message: '',
    messageT: 0,
  };
}

// Progress along the current lap in px (0..track.length), from sample index.
function lapProgress(race, car) {
  const s = race.track.samples[car.sample];
  return s.dist;
}

// Total race distance covered. Kept continuous by updateRace: the lap
// progress wraps at the start line, so deriving it from lapProgress alone
// would drop by a whole lap length on every crossing.
function totalDistance(race, car) {
  return car.totalDist;
}

// Advance a car's continuous distance from its wrapped lap progress.
// Shared by updateRace and by the screenshot pose setup in main.js.
function advanceProgress(race, car) {
  const prevProg = car.progress;
  const prog = lapProgress(race, car);
  let d = prog - prevProg;
  if (d < -race.track.length / 2) d += race.track.length;
  if (d > race.track.length / 2) d -= race.track.length;
  car.totalDist += d;
  car.progress = prog;
  return { prevProg, prog, delta: d };
}

function updateRace(race, playerInput, dt) {
  if (race.state === 'countdown') {
    race.countdownT -= dt * 1000;
    if (race.countdownT <= 0) {
      race.state = 'racing';
      race.raceTime = 0;
      race.cars.forEach((c) => { c.lapStart = 0; });
    }
    return;
  }
  if (race.state !== 'racing') return;
  race.raceTime += dt;

  // Leader distance for AI rubber-banding.
  aiInput._leaderDist = Math.max(...race.cars.map((c) => c.totalDist));

  race.cars.forEach((car) => {
    if (car.finished) return;
    const input = car.isPlayer ? playerInput : aiInput(car, race.track, race.raceTime);
    stepCar(car, input, dt, race.track);
    // Advance total distance by the wrapped delta of lap progress, so the
    // value never jumps when the lap progress wraps at the start line.
    const { prevProg, prog, delta: d } = advanceProgress(race, car);
    // Lap detection: crossed the start line after covering > 75% of the lap.
    const crossed = prevProg > race.track.length * 0.75 &&
      prog < race.track.length * 0.25 && d > 0;
    if (crossed) {
      if (car.lapsDone === 0) {
        // First crossing is the start of lap 1, not a completed lap:
        // the grid sits just behind the line.
        car.lapsDone = 1;
        car.lapStart = race.raceTime;
        if (car.isPlayer) { race.message = 'Lap 1/3'; race.messageT = 1.6; }
      } else {
        const lapTime = race.raceTime - car.lapStart;
        car.lapTimes.push(lapTime);
        if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
        car.lapStart = race.raceTime;
        car.lapsDone += 1;
        const displayLap = Math.min(car.lapsDone, VR.LAPS);
        if (car.isPlayer) {
          race.message = car.lapsDone > VR.LAPS ? 'FINISH!' : `Lap ${displayLap}/${VR.LAPS}`;
          race.messageT = 1.6;
        }
        if (car.lapsDone > VR.LAPS) {
          car.finished = true;
          car.finishTime = race.raceTime;
          if (!race.winner) race.winner = car;
        }
      }
    }
  });
  collideCars(race.cars);

  // Rank by total distance (finished cars first, by finish time).
  race.positions = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) {
      if (a.finishTime === null) return 1;
      if (b.finishTime === null) return -1;
      return a.finishTime - b.finishTime;
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalDist - a.totalDist;
  });

  if (race.messageT > 0) race.messageT -= dt;
  if (race.player.finished && race.cars.every((c) => c.finished)) {
    race.state = 'finished';
  }
  // If the player finished but a rival is still out there, end the race
  // 20 s later and mark the straggler DNF instead of waiting forever.
  if (race.player.finished && race.state === 'racing') {
    const sinceFinish = race.raceTime - race.player.finishTime;
    if (sinceFinish > 20) {
      race.cars.forEach((c) => { if (!c.finished) { c.finished = true; c.finishTime = null; } });
      race.state = 'finished';
    }
  }
}

function startRace(race) {
  race.state = 'countdown';
  race.countdownT = VR.COUNTDOWN_MS;
  race.raceTime = 0;
}

function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}
