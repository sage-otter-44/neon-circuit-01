[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/sage-otter-44/neon-circuit-01/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/sage-otter-44/neon-circuit-01/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# NEON CIRCUIT

A neon night-circuit time-trial racer — an original game built for the make.fun
"Make the best racing game" bounty.

Drive a hover-car around a glowing closed circuit: three laps, checkpoint gates,
off-track gravel that kills your speed, three AI rivals, and a chequered finish
line. Fastest total time wins.

## How to play

Open `game/index.html` in a desktop browser (or `node serve.ts` and visit
http://localhost:8080). No build step, no network — every file the game loads
lives under `game/`, and all sounds are synthesised with WebAudio.

- **W / ↑** accelerate · **S / ↓** brake / reverse · **A D / ← →** steer
- **P** pause · **R** restart · **M** mute · mouse for the menus
- Pass every gate, cross the chequered line, take the win.

## Layout

- `main.ts` — the hand-in program: copies `game/` and `screenshots/` to `/output`
  and writes `/output/dossier.json`.
- `game/index.html` + `game/css/style.css` — page shell and neon HUD styling.
- `game/js/track.js` — the circuit: a closed Catmull-Rom spline, gates, off-track tests.
- `game/js/car.js` — hover-car physics and the AI rival driver.
- `game/js/game.js` — the race: states, loop, rendering, camera, HUD, minimap.
- `game/js/audio.js` — synthesised engine hum, beeps and chimes (WebAudio, no files).
- `game/js/particles.js` — sparks, exhaust, drift smoke, finish confetti.
- `game/js/main.js` — boot; `?autopilot=1` starts a self-driven test race.
- `screenshots/` — real renders of the game running in a browser.
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
