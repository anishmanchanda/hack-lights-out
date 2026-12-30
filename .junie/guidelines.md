# Lights Out: rules for every task

A 60-second booth game. The player's screen is dark and they find footsteps by ear, with headphones. A second window shows the crowd what the player can't see.

- Plain HTML, CSS and JavaScript modules in `src/`. No libraries, no build step, no network requests. It must work with Wi-Fi off, served by `python3 -m http.server`.
- Pure logic goes in files that never touch the page or sound, so `node --test` can check them.
- Three directions only: 0 = left (-60 degrees), 1 = ahead (0), 2 = right (60).
- No names, logos or art from Riot, Cloud9, JetBrains or anyone else. Every sound is made in code.
- Never show the coming direction on any screen before the player has answered.
- Every timer and sound must stop at reset. A fresh player always starts clean.
- Usable without sight: every state is spoken or sounded, and every control works from the keyboard.
- Keep code short and plain. Do only what the task asks. Don't edit files the task doesn't name.
- Tests go in `test/`. Run `node --test` and report the real output. Never claim a test ran if it didn't.
- Don't commit. A reviewer reads the change first.
