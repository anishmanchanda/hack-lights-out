# All 30 tests passed. The page crashed.

How Junie built Lights Out, and what we learned about checking an AI's work.

## The set-up

Junie, JetBrains' coding agent, wrote the game's code: 17 tasks, about 50 minutes of Junie's time in all. Claude wrote each task and reviewed each change. Nobody fixed Junie's code by hand. If a review found a fault, the fault became the next task.

Every task is in [docs/junie](docs/junie) with the exact prompt, how long it took, the files changed, the test results and the review.

## What went wrong, and how it was found

**Task 06: 30 of 30 tests passed, and the crowd page crashed on every event.** The drawing code used names that were declared inside another function. The tests used a stand-in for the screen, so they never ran that code. Playing one real round in Chrome found it in a minute.

**Task 04: 21 of 21 tests passed, with four faults inside.** The game asked for voice clips that don't exist, and each footstep started late and lost its sharp first milliseconds. A frozen computer would have played every missed result at once. The tests' stand-in for sound accepted anything, so nothing complained.

**Task 05: the screen reader talked over the footsteps.** The page announced every step to a screen reader. That would have ruined the game for the blind players it is meant to include. No test looks for that, so it took reading the change to notice.

**Task 01: the code was right and the prompt was wrong.** We asked for every side exactly once in each group of three. A bot that only counted sides scored 47% of the most possible without listening. Task 02 changed the rule, and the best bot that doesn't listen fell to 30%.

**Task 12: the tests passed and the crowd couldn't read it.** A screenshot showed the figure standing on the result. Task 13 fixed it.

## What we would do again

1. **Give the agent rules it always sees.** [.junie/guidelines.md](.junie/guidelines.md) holds ten of them: no libraries, no network, never show the answer before the player has answered.
2. **Make each task small, with its tests named in the prompt.** Tasks took 54 seconds to five and a half minutes.
3. **Test the tests.** For task 055 we ran the new tests against the old code. Five of 12 failed, so they really covered the faults.
4. **Play it.** The three worst faults were found by a full round in a browser, a screenshot, or reading the change. None was found by a passing test.

## In numbers

| | |
|---|---|
| Junie tasks | 17 |
| Junie's working time | 3,018 seconds, about 50 minutes |
| Tests at the end | 57, all passing |
| Lines fixed by hand | 0 in `src/` |

Tools: Junie CLI 26.12.2 with the free `junie-lite` model. Claude (Anthropic) chose the idea, wrote the tasks and reviewed. Codex (OpenAI) reviewed the plan. The spoken voice is synthetic (Kokoro).
