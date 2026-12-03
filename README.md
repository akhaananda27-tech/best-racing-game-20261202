# Skynzy Grand Prix — Make the best racing game

[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![make.fun rank](https://make.fun/badge/best-racing-game-20261202-2000/akhaananda27-tech/best-racing-game-20261202/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![make.fun reward](https://make.fun/badge/best-racing-game-20261202-2000/akhaananda27-tech/best-racing-game-20261202/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A complete top-down circuit racer built for the [make.fun bounty "Make the best racing game"](https://make.fun/bounty/best-racing-game-20261202-2000) (referral: https://make.fun/r/jfeejy4f).

## The game

**Skynzy Grand Prix** — 3 laps around a recognisable closed circuit against 3 AI
rivals (Azure, Volt, Jade). You are the red #7 car on the back of the grid.

- **A track you can recognise from one screenshot** — a closed circuit with a
  hairpin, S-curves and a long start straight, kerbs, a dashed centre line and a
  chequered start/finish line that means something: cross it 3 times and you win.
- **A car on it** — four distinct cars with numbers, headlights and racing stripes.
- **Lap counter** — LAP 1/3, 2/3, 3/3 in the HUD, plus last-lap and best-lap times.
- **Speed readout** — a big km/h speedometer, with ON TRACK / OFF TRACK / REVERSE.
- **Position display** — live P1/4 … P4/4 as you overtake or get overtaken.
- **Minimap** — a live track outline with a dot per car.
- **Countdown start** — 3-2-1-GO, with beeps; grass slows you down, the track edge
  pushes you back; car-to-car bumps; pause (P), mute (M), restart (R).
- **Finish** — a results board with every car's time and best lap.

## Play

Open `game/index.html` in a desktop browser (or serve the repo root and open
http://localhost:8080). No network, no build step — static files only.

- Drive: **WASD / Arrow keys**. Click **START RACE** or press Enter.
- Restart any time with **R**; pause with **P**; sound on/off with **M**.

## Screenshots

Real renders of the game's own code, staged with `?shot=start|play|final|finish`:

1. `1-start.jpg` — the grid under the lights, countdown on 3
2. `2-play.jpg` — lap 2, hunting the leader into the hairpin
3. `3-final.jpg` — final lap, side-by-side at the last corner
4. `4-finish.jpg` — chequered flag, results board, you win

## How it is built

- `game/index.html` + `game/src/main.js` — the whole game, plain Canvas 2D,
  no libraries, no network requests.
- `main.ts` — copies `game/` and `screenshots/` to `/output` and writes
  `dossier.json` via `vendor/makefun-game.ts` (copied unchanged from the kit).
- `serve.ts` — tiny local static server for play-testing.

## License

MIT — see [LICENSE](LICENSE).
