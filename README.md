# Lights Out

Lights Out is a 60-second listening game. The player wears headphones and follows footsteps to choose left, ahead, or right. The crowd page shows the game to an audience.

## Run

Run `./run.sh` from this folder. It serves the pages at `http://127.0.0.1:8000/`, or at the port in `PORT` if set. Open that address for the player, `/crowd.html` in a second window for the crowd, and `/staff.html` for staff. All pages are served on this computer only.

## Booth setup

Give the player headphones. Open the crowd page in a separate window for the audience. On the staff page, set a comfortable volume and check both ears before each player.

## Controls

- Left: Left Arrow, A, or 1.
- Ahead: Up Arrow, W, or 2.
- Right: Right Arrow, D, or 3.
- With a choice focused, Space or Enter selects it. Escape resets the game.
- Gamepad: D-pad left, up, and right select left, ahead, and right. X, Y, and B do the same, respectively.

## Source

- `src/player.js` connects player input, audio, scores, and the game.
- `src/game.js` runs the practice and game timing. `src/round.js` contains the pure round and scoring rules.
- `src/sound.js` makes the footsteps and result tones. `src/scores.js` stores and orders daily scores.
- `src/crowd.js` updates the crowd display, and `src/crowd.css` styles it.
- `src/staff.js` controls staff-page volume, sound checks, and scores. `src/style.css` styles the player page.
- `voice/` contains the spoken cues used by the game and staff sound checks.

Run the tests with `./test.sh` or `node --test`.

## Measured, 30 December 2026

- 500 rounds in a row on a fast clock, on the real player page: all 500 finished, every one started clean, no errors, and memory grew by 6.7%.
- A program that measures only the left and right difference in the sound picks the right direction 60 times out of 60, in quiet and with noise as loud as the footsteps.
- A bot that always answers right averages 1,218 points. The best bot that doesn't listen averages 363.

**Not tested yet:** no person has played it, and it hasn't been tried in a loud room, with a gamepad, or running all day in real time.

## AI use

Junie, JetBrains' coding agent, wrote the code in `src/`, the pages and the tests, one task at a time. Claude (Anthropic) chose the idea, wrote the tasks, reviewed every change and tested it. Codex (OpenAI) reviewed the plan. Every prompt, and every fault found in review, is in `docs/junie/`. The spoken voice is synthetic: Kokoro, an open model.