// Velocity Rush — track geometry.
// A closed Catmull-Rom spline through VR.TRACK_POINTS, sampled densely.
// Every sample carries its position, tangent (heading), curvature and the
// distance along the loop, so cars, AI, lap counting and the minimap all
// share one source of truth.
'use strict';

function buildTrack(points, samplesPerSegment) {
  const n = points.length;
  const raw = [];
  // Closed Catmull-Rom: segment i runs from P[i] to P[i+1] (mod n).
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < samplesPerSegment; j++) {
      const t = j / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      raw.push([x, y]);
    }
  }

  // Tangents, curvature and cumulative distance along the loop.
  const count = raw.length;
  const samples = [];
  let length = 0;
  for (let i = 0; i < count; i++) {
    const a = raw[(i - 1 + count) % count];
    const b = raw[(i + 1) % count];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const seg = Math.hypot(dx, dy);
    const heading = Math.atan2(dy, dx);
    samples.push({ x: raw[i][0], y: raw[i][1], heading, dist: length, curve: 0 });
    length += Math.hypot(raw[(i + 1) % count][0] - raw[i][0], raw[(i + 1) % count][1] - raw[i][1]);
  }
  // Curvature from heading change per metre of track.
  for (let i = 0; i < count; i++) {
    const prev = samples[(i - 1 + count) % count];
    const next = samples[(i + 1) % count];
    let dh = next.heading - prev.heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    const ds = Math.max(1, next.dist - prev.dist + (next.dist < prev.dist ? length : 0));
    samples[i].curve = dh / ds;
  }
  return { samples, length, count };
}

// Nearest sample index to a point (local search around a hint keeps this O(1)
// per frame after the first full scan).
function nearestSample(track, x, y, hint) {
  const { samples, count } = track;
  let best = hint;
  let bestD = Infinity;
  const scan = (i) => {
    const s = samples[((i % count) + count) % count];
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestD) { bestD = d; best = ((i % count) + count) % count; }
  };
  if (hint === undefined || hint === null) {
    for (let i = 0; i < count; i++) scan(i);
    return { index: best, dist: Math.sqrt(bestD) };
  }
  // Walk outward from the hint until the distance grows twice in a row.
  let grow = 0;
  for (let step = 0; step < count; step++) {
    const before = bestD;
    scan(hint + step);
    scan(hint - step);
    if (bestD >= before) { if (++grow >= 2) break; } else grow = 0;
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

// Signed lateral offset of a point from the track centre at sample i:
// positive = left of the driving direction.
function lateralOffset(track, i, x, y) {
  const s = track.samples[i];
  const nx = -Math.sin(s.heading);
  const ny = Math.cos(s.heading);
  return (x - s.x) * nx + (y - s.y) * ny;
}

// World position of the start/finish line (sample 0) and its direction.
function startPose(track) {
  const s = track.samples[0];
  return { x: s.x, y: s.y, heading: s.heading };
}
