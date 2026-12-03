// Velocity Rush — canvas rendering.
// Camera follows the player; the track, cars, skid marks, HUD, minimap and
// all screens are drawn here from the race state. No images: every visual
// is drawn with canvas primitives.
'use strict';

const Render = {
  skidMarks: [],   // {x, y, heading, life} — fades over a few seconds
  grassPattern: null,

  initGrass(ctx) {
    if (this.grassPattern) return;
    const off = document.createElement('canvas');
    off.width = 256; off.height = 256;
    const g = off.getContext('2d');
    g.fillStyle = VR.COLORS.grassA;
    g.fillRect(0, 0, 256, 256);
    // Deterministic tufts: seeded by index so the grass never shimmers.
    let seed = 1234567;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rnd() > 0.5 ? VR.COLORS.grassB : 'rgba(255,255,255,0.04)';
      const r = 2 + rnd() * 7;
      g.beginPath();
      g.arc(rnd() * 256, rnd() * 256, r, 0, Math.PI * 2);
      g.fill();
    }
    this.grassPattern = ctx.createPattern(off, 'repeat');
  },

  // Precompute the road outline once per track: left/right edge polylines.
  roadPolys(track) {
    const left = [];
    const right = [];
    const half = VR.ROAD_HALF;
    for (const s of track.samples) {
      const nx = -Math.sin(s.heading);
      const ny = Math.cos(s.heading);
      left.push([s.x + nx * half, s.y + ny * half]);
      right.push([s.x - nx * half, s.y - ny * half]);
    }
    return { left, right };
  },

  // World bounds, derived from the track (margin for grass around it).
  bounds(track) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of track.samples) {
      minX = Math.min(minX, s.x); minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x); maxY = Math.max(maxY, s.y);
    }
    const m = 320;
    return { minX: minX - m, minY: minY - m, maxX: maxX + m, maxY: maxY + m };
  },

  drawTrack(ctx, race, polys) {
    const { samples, count } = race.track;
    const b = this.bounds(race.track);
    // Grass.
    ctx.fillStyle = this.grassPattern;
    ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    // Asphalt: fill between the two edge polylines.
    ctx.beginPath();
    polys.left.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    for (let i = count - 1; i >= 0; i--) ctx.lineTo(polys.right[i][0], polys.right[i][1]);
    ctx.closePath();
    ctx.fillStyle = VR.COLORS.asphalt;
    ctx.fill();
    // Kerbs on the outside of corners: red/white blocks where |curvature| is high.
    for (let i = 0; i < count; i += 2) {
      const s = samples[i];
      if (Math.abs(s.curve) < 0.00045) continue;
      const side = s.curve > 0 ? 1 : -1; // kerb on the outside of the turn
      const nx = -Math.sin(s.heading) * side;
      const ny = Math.cos(s.heading) * side;
      const seg = 7; // px along the track per block
      const x0 = s.x + nx * (VR.ROAD_HALF - 2);
      const y0 = s.y + ny * (VR.ROAD_HALF - 2);
      const x1 = s.x + nx * (VR.ROAD_HALF + 12);
      const y1 = s.y + ny * (VR.ROAD_HALF + 12);
      ctx.fillStyle = (Math.floor(i / 2) % 2 === 0) ? VR.COLORS.kerbRed : VR.COLORS.kerbWhite;
      ctx.save();
      ctx.translate((x0 + x1) / 2, (y0 + y1) / 2);
      ctx.rotate(s.heading);
      ctx.fillRect(-seg / 2, -7, seg, 14);
      ctx.restore();
    }
    // Edge lines.
    ctx.strokeStyle = VR.COLORS.asphaltEdge;
    ctx.lineWidth = 3;
    ctx.beginPath();
    polys.left.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    polys.right.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    // Centre dashes.
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 34]);
    ctx.beginPath();
    samples.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    // Start / finish line: checkered band across the road at sample 0.
    const s0 = samples[0];
    const nx = -Math.sin(s0.heading);
    const ny = Math.cos(s0.heading);
    const cols = 8;
    const rows = 2;
    const w = (VR.ROAD_HALF * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#ffffff';
        const cx = s0.x + nx * (-VR.ROAD_HALF + c * w + w / 2) + Math.cos(s0.heading) * (r * 9 - 9);
        const cy = s0.y + ny * (-VR.ROAD_HALF + c * w + w / 2) + Math.sin(s0.heading) * (r * 9 - 9);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s0.heading);
        ctx.fillRect(-w / 2, -4.5, w, 9);
        ctx.restore();
      }
    }
  },

  drawSkids(ctx, dt) {
    for (let i = this.skidMarks.length - 1; i >= 0; i--) {
      const m = this.skidMarks[i];
      m.life -= dt;
      if (m.life <= 0) { this.skidMarks.splice(i, 1); continue; }
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.heading);
      ctx.fillStyle = `rgba(20,20,20,${0.35 * (m.life / 4)})`;
      ctx.fillRect(-20, -11, 34, 5);
      ctx.fillRect(-20, 6, 34, 5);
      ctx.restore();
    }
  },

  drawCar(ctx, car) {
    // Shadow.
    ctx.save();
    ctx.translate(car.x + 4, car.y + 6);
    ctx.rotate(car.heading);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, -24, -14, 48, 28, 8);
    ctx.fill();
    ctx.restore();
    // Body.
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    ctx.fillStyle = car.dark;
    roundRect(ctx, -24, -14, 48, 28, 8);
    ctx.fill();
    ctx.fillStyle = car.color;
    roundRect(ctx, -24, -13, 48, 26, 8);
    ctx.fill();
    // Cabin + windshield.
    ctx.fillStyle = 'rgba(20,28,40,0.85)';
    roundRect(ctx, -6, -10, 16, 20, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(180,220,255,0.75)';
    ctx.fillRect(8, -9, 3, 18);
    // Racing stripe.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(-24, -2.5, 48, 5);
    // Headlights.
    ctx.fillStyle = '#fff8c0';
    ctx.fillRect(20, -11, 4, 5);
    ctx.fillRect(20, 6, 4, 5);
    // Taillights.
    ctx.fillStyle = '#ff2e2e';
    ctx.fillRect(-24, -11, 3, 5);
    ctx.fillRect(-24, 6, 3, 5);
    // Name tag for rivals.
    ctx.restore();
    if (!car.isPlayer) {
      ctx.save();
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText(car.name, car.x, car.y - 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(car.name, car.x, car.y - 25);
      ctx.restore();
    }
  },

  drawHUD(ctx, race) {
    const p = race.player;
    const kmh = Math.round(Math.abs(p.speed) * 0.45);
    const pos = race.positions.indexOf(p) + 1;
    ctx.save();
    ctx.textAlign = 'left';
    // Top-left: position + lap.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, 16, 14, 250, 86, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText(ordinal(pos), 30, 52);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText(`LAP ${Math.min(Math.max(p.lapsDone, 1), VR.LAPS)}/${VR.LAPS}`, 30, 80);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`TIME ${fmtTime(race.raceTime)}`, 130, 80);
    // Top-right: speed.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, VR.VIEW_W - 196, 14, 180, 86, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(kmh), VR.VIEW_W - 66, 62);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText('km/h', VR.VIEW_W - 30, 86);
    ctx.textAlign = 'left';
    // Bottom-left: lap times.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, 16, VR.VIEW_H - 92, 250, 76, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(`LAST  ${fmtTime(p.lapTimes.length ? p.lapTimes[p.lapTimes.length - 1] : null)}`, 30, VR.VIEW_H - 62);
    ctx.fillText(`BEST  ${fmtTime(p.bestLap)}`, 30, VR.VIEW_H - 36);
    // Bottom-right: standings.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, VR.VIEW_W - 236, VR.VIEW_H - 132, 220, 116, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('STANDINGS', VR.VIEW_W - 222, VR.VIEW_H - 106);
    ctx.font = '15px system-ui, sans-serif';
    race.positions.forEach((c, i) => {
      const y = VR.VIEW_H - 82 + i * 20;
      ctx.fillStyle = c.isPlayer ? '#ffd94d' : '#ffffff';
      ctx.fillText(`${i + 1}. ${c.name}`, VR.VIEW_W - 222, y);
      ctx.textAlign = 'right';
      const shown = c.finished
        ? (c.finishTime === null ? 'DNF' : fmtTime(c.finishTime))
        : fmtTime(race.raceTime - c.lapStart);
      ctx.fillText(shown, VR.VIEW_W - 30, y);
      ctx.textAlign = 'left';
    });
    // Centre message (Lap / FINISH!).
    if (race.messageT > 0 && race.message) {
      ctx.font = 'bold 52px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(race.message, VR.VIEW_W / 2 + 3, 163);
      ctx.fillStyle = '#ffd94d';
      ctx.fillText(race.message, VR.VIEW_W / 2, 160);
      ctx.textAlign = 'left';
    }
    // Countdown.
    if (race.state === 'countdown') {
      const n = Math.ceil(race.countdownT / 1000);
      ctx.font = 'bold 120px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(String(n), VR.VIEW_W / 2 + 4, VR.VIEW_H / 2 + 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(n), VR.VIEW_W / 2, VR.VIEW_H / 2 + 40);
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillStyle = '#ffd94d';
      ctx.fillText('GET READY', VR.VIEW_W / 2, VR.VIEW_H / 2 + 84);
      ctx.textAlign = 'left';
    }
    // Off-road warning.
    if (p.offroad && race.state === 'racing') {
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff6b5e';
      ctx.fillText('OFF TRACK — SLOWING DOWN', VR.VIEW_W / 2, VR.VIEW_H - 24);
      ctx.textAlign = 'left';
    }
    // Mute hint.
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText(AudioSys.muted ? 'M — sound OFF' : 'M — mute · P — pause · R — restart', 16, VR.VIEW_H - 8);
    ctx.restore();
  },

  drawMinimap(ctx, race, polys) {
    const w = 190;
    const h = 130;
    const x0 = VR.VIEW_W - w - 16;
    const y0 = 116;
    const b = this.bounds(race.track);
    const sx = w / (b.maxX - b.minX);
    const sy = h / (b.maxY - b.minY);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, x0 - 8, y0 - 8, w + 16, h + 16, 12);
    ctx.fill();
    ctx.translate(x0, y0);
    // Track outline.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    race.track.samples.forEach((s, i) => {
      const px = (s.x - b.minX) * sx;
      const py = (s.y - b.minY) * sy;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
    // Cars.
    race.cars.forEach((c) => {
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc((c.x - b.minX) * sx, (c.y - b.minY) * sy, c.isPlayer ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (c.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
    ctx.restore();
  },

  // --- Screens -------------------------------------------------------------
  drawTitle(ctx, race) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,12,24,0.72)';
    ctx.fillRect(0, 0, VR.VIEW_W, VR.VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd94d';
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.fillText('VELOCITY RUSH', VR.VIEW_W / 2, 190);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('Sunset Loop Circuit  ·  3 laps  ·  3 rivals', VR.VIEW_W / 2, 240);
    ctx.font = '19px system-ui, sans-serif';
    ctx.fillStyle = '#cfe3ff';
    ctx.fillText('Out-drive Mira, Kaito and Zola. Stay on the asphalt — the grass is slow,', VR.VIEW_W / 2, 320);
    ctx.fillText('the walls are slower. Fastest lap wins the bragging rights.', VR.VIEW_W / 2, 348);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('↑ / W  accelerate      ↓ / S  brake & reverse', VR.VIEW_W / 2, 420);
    ctx.fillText('← → / A D  steer      P  pause      M  mute', VR.VIEW_W / 2, 452);
    ctx.fillStyle = '#ffd94d';
    ctx.font = 'bold 30px system-ui, sans-serif';
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    if (blink) ctx.fillText('Press ENTER to race', VR.VIEW_W / 2, 540);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('A tiny original arcade racer — keyboard only, no downloads, no sign-up.', VR.VIEW_W / 2, 600);
    ctx.restore();
  },

  drawPaused(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,12,24,0.6)';
    ctx.fillRect(0, 0, VR.VIEW_W, VR.VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillText('PAUSED', VR.VIEW_W / 2, VR.VIEW_H / 2 - 10);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('Press P to resume · R to restart', VR.VIEW_W / 2, VR.VIEW_H / 2 + 34);
    ctx.restore();
  },

  drawResults(ctx, race) {
    const p = race.player;
    const pos = race.positions.indexOf(p) + 1;
    ctx.save();
    ctx.fillStyle = 'rgba(8,12,24,0.78)';
    ctx.fillRect(0, 0, VR.VIEW_W, VR.VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd94d';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText(pos === 1 ? 'YOU WIN!' : 'RACE OVER', VR.VIEW_W / 2, 150);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText(`You finished ${ordinal(pos)}  ·  ${p.finishTime === null ? 'DNF' : fmtTime(p.finishTime)}`, VR.VIEW_W / 2, 200);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(`Best lap ${fmtTime(p.bestLap)}`, VR.VIEW_W / 2, 236);
    // Results table.
    const x0 = VR.VIEW_W / 2 - 260;
    ctx.textAlign = 'left';
    ctx.font = 'bold 20px system-ui, sans-serif';
    race.positions.forEach((c, i) => {
      const y = 300 + i * 44;
      ctx.fillStyle = i === 0 ? '#ffd94d' : 'rgba(255,255,255,0.9)';
      if (i === 0) { ctx.fillStyle = '#ffd94d'; }
      ctx.fillStyle = c.isPlayer ? '#ffd94d' : '#ffffff';
      ctx.fillText(`${i + 1}.  ${c.name}`, x0, y);
      ctx.textAlign = 'right';
      ctx.fillText(c.finished ? (c.finishTime === null ? 'DNF' : fmtTime(c.finishTime)) : '—', x0 + 520, y);
      ctx.textAlign = 'left';
    });
    // Lap times.
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillStyle = '#cfe3ff';
    const laps = p.lapTimes.map((t, i) => `Lap ${i + 1}: ${fmtTime(t)}`).join('   ·   ');
    ctx.textAlign = 'center';
    ctx.fillText(laps || 'No laps recorded', VR.VIEW_W / 2, 520);
    ctx.fillStyle = '#ffd94d';
    ctx.font = 'bold 24px system-ui, sans-serif';
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    if (blink) ctx.fillText('Press R to race again', VR.VIEW_W / 2, 580);
    ctx.restore();
  },

  // --- Frame ----------------------------------------------------------------
  draw(ctx, race, dt, paused) {
    this.initGrass(ctx);
    const p = race.player;
    // Camera: player-centred, clamped to the world bounds.
    const b = this.bounds(race.track);
    const camX = Math.max(b.minX, Math.min(b.maxX - VR.VIEW_W, p.x - VR.VIEW_W / 2));
    const camY = Math.max(b.minY, Math.min(b.maxY - VR.VIEW_H, p.y - VR.VIEW_H / 2));
    ctx.save();
    ctx.translate(-camX, -camY);
    const polys = this.roadPolys(race.track);
    this.drawTrack(ctx, race, polys);
    this.drawSkids(ctx, dt);
    // Cars: rivals first so the player draws on top.
    [...race.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0))
      .forEach((c) => this.drawCar(ctx, c));
    ctx.restore();
    // Record fresh skid marks for drifting cars.
    race.cars.forEach((c) => {
      if (c.drifting && race.state === 'racing') {
        this.skidMarks.push({ x: c.x, y: c.y, heading: c.heading, life: 4 });
      }
    });
    if (this.skidMarks.length > 400) this.skidMarks.splice(0, this.skidMarks.length - 400);

    if (race.state === 'title') {
      this.drawTitle(ctx, race);
    } else {
      this.drawHUD(ctx, race);
      this.drawMinimap(ctx, race, polys);
      if (paused) this.drawPaused(ctx);
      if (race.state === 'finished') this.drawResults(ctx, race);
    }
  },
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
