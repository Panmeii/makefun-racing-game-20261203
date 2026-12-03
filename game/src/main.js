// Velocity Rush — bootstrap and game loop.
// Owns the canvas, the frame loop, screen flow (title → countdown → race →
// results) and the `?shot=` hooks the maker uses to capture screenshots:
//   ?shot=title  — title screen
//   ?shot=race   — mid-race, auto-driving so the shot is alive
//   ?shot=finish — results screen with a finished race
'use strict';

(function () {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = VR.VIEW_W;
  canvas.height = VR.VIEW_H;

  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  const autoDrive = shot === 'race';

  let race = makeRace();
  let paused = false;
  let last = performance.now();
  let lastCountShown = -1;
  let lastLapShown = 0;

  Input.init();

  function reset(newRace) {
    race = newRace || makeRace();
    Render.skidMarks = [];
    paused = false;
    lastCountShown = -1;
    lastLapShown = 0;
  }

  // Screenshot hooks: put the game into a photogenic state on load.
  if (shot === 'race') {
    // Simulate ~25 s of real racing (AI drives the player too) so the shot
    // is a genuine mid-race moment: spread-out field, lap 2, live HUD.
    startRace(race);
    race.countdownT = 0;
    race.state = 'racing';
    for (let i = 0; i < 1500; i++) {
      updateRace(race, aiInput(race.player, race.track, race.raceTime), 1 / 60);
    }
    race.message = `Lap ${Math.min(Math.max(race.player.lapsDone, 1), VR.LAPS)}/${VR.LAPS}`;
    race.messageT = 99;
  } else if (shot === 'finish') {
    // A finished race with realistic times for this track (~19 s laps):
    // the player takes a hard-fought 2nd behind Mira.
    startRace(race);
    race.state = 'finished';
    race.raceTime = 59.482;
    const results = [
      { car: race.cars[0], time: 58.104, laps: [19.512, 19.301, 19.291] }, // Mira
      { car: race.cars[3], time: 59.482, laps: [19.843, 19.212, 20.427] }, // You
      { car: race.cars[1], time: 61.907, laps: [20.104, 20.318, 21.485] }, // Kaito
      { car: race.cars[2], time: 64.318, laps: [20.912, 21.204, 22.202] }, // Zola
    ];
    results.forEach(({ car, time, laps }) => {
      car.finished = true;
      car.lapsDone = 4;
      car.finishTime = time;
      car.lapTimes = laps;
      car.bestLap = Math.min(...laps);
    });
    race.positions = results.map((r) => r.car);
    race.winner = race.cars[0];
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    // Menu keys.
    if (Input.hit('Enter', ' ')) {
      AudioSys.ensure();
      AudioSys.resume();
      if (race.state === 'title') {
        startRace(race);
        AudioSys.countdown(false);
      }
    }
    if (Input.hit('r', 'R')) {
      if (race.state === 'finished' || race.state === 'racing' || race.state === 'countdown' || paused) reset();
    }
    if (Input.hit('p', 'P', 'Escape')) {
      if (race.state === 'racing' || paused) paused = !paused;
    }
    if (Input.hit('m', 'M')) AudioSys.toggleMute();

    // Countdown beeps.
    if (race.state === 'countdown') {
      const n = Math.ceil(race.countdownT / 1000);
      if (n !== lastCountShown) {
        lastCountShown = n;
        AudioSys.countdown(n === 1);
      }
      if (race.countdownT <= 0) AudioSys.countdown(true);
    }

    if (!paused) {
      const drive = autoDrive
        ? aiInput(race.player, race.track, race.raceTime)
        : Input.drive();
      updateRace(race, drive, dt);
      // Lap chime for the player.
      if (race.player.lapsDone > lastLapShown) {
        lastLapShown = race.player.lapsDone;
        if (race.state === 'racing') AudioSys.lapChime();
      }
      if (race.state === 'finished' && race.winner === race.player) AudioSys.fanfare();
    }

    AudioSys.update(race.player.speed, race.player.drifting, race.state === 'racing' && !paused);
    Render.draw(ctx, race, dt, paused);
    Input.endFrame();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
