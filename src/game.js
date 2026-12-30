import { answer, makeRound, start, summary } from './round.js';

const PRACTICE_SIDES = [0, 1, 2];
const PRACTICE_WORDS = ['left', 'ahead', 'right'];

export function createGame({ clock, sound, say, seed, emit }) {
  let phase = 'idle';
  let round = null;
  let state = null;
  let startedAt = null;
  let practiceWord = 0;
  let practiceSound = 0;
  let practiceSide = null;
  let saidReal = false;
  let nextTrial = 0;
  let activeTrial = null;
  let saidOver = false;

  function setPhase(next) {
    if (phase === next) return;
    phase = next;
    emit({ type: 'phase', phase });
  }

  function clearRound() {
    round = null;
    state = null;
    startedAt = null;
    practiceWord = 0;
    practiceSound = 0;
    practiceSide = null;
    saidReal = false;
    nextTrial = 0;
    activeTrial = null;
    saidOver = false;
  }

  function startRound(now) {
    round = makeRound(seed());
    state = start(round);
    startedAt = now;
    practiceWord = 0;
    practiceSound = 0;
    practiceSide = null;
    saidReal = false;
    nextTrial = 0;
    activeTrial = null;
    saidOver = false;
    setPhase('practice');
    say('how');
  }

  function lockTrial(index, side, elapsed, now) {
    const trial = round.trials[index];
    state = answer(state, round, index, side, elapsed);
    const result = state.results[index];
    sound.verdict(result.verdict, now);
    emit({
      type: 'verdict',
      trial: index + 1,
      side,
      wanted: trial.side,
      verdict: result.verdict,
      points: result.points,
      score: state.score,
      streak: state.streak,
    });
    activeTrial = null;
    nextTrial = index + 1;
  }

  function processPractice(elapsed) {
    while (practiceWord < PRACTICE_WORDS.length && elapsed >= 2.3 + practiceWord * 3) {
      say(PRACTICE_WORDS[practiceWord]);
      practiceWord += 1;
    }

    while (practiceSound < PRACTICE_SIDES.length && elapsed >= 3 + practiceSound * 3) {
      const index = practiceSound;
      const at = 3 + index * 3;
      practiceSide = PRACTICE_SIDES[index];
      emit({ type: 'practice', index });
      sound.steps(practiceSide, 1, startedAt + at);
      practiceSound += 1;
    }

    if (!saidReal && elapsed >= 10.3) {
      say('real');
      saidReal = true;
    }
  }

  function processTrials(elapsed, now) {
    while (nextTrial < round.trials.length) {
      const index = nextTrial;
      const trial = round.trials[index];
      const at = trial.at;
      const ends = at + trial.window;

      if (elapsed < at) return;

      if (elapsed > ends) {
        lockTrial(index, null, null, now);
        continue;
      }

      if (activeTrial !== index) {
        activeTrial = index;
        emit({ type: 'waiting', trial: index + 1, of: round.trials.length });
        sound.steps(trial.side, trial.steps, startedAt + at);
      }
      return;
    }
  }

  function finishRound() {
    sound.stopAll();
    clearRound();
    setPhase('idle');
  }

  function advance(now) {
    if (phase === 'idle') return;
    const elapsed = now - startedAt;

    if (elapsed < 12) processPractice(elapsed);

    if (elapsed >= 12 && phase === 'practice') setPhase('play');
    if (phase === 'play') processTrials(elapsed, now);

    if (elapsed >= 48 && phase === 'play') {
      setPhase('result');
      const result = summary(state);
      say('stopped');
      say(String(result.hits));
      emit({ type: 'result', ...result });
    }

    if (phase === 'result' && elapsed >= 52 && !saidOver) {
      say('over');
      saidOver = true;
    }

    if (phase === 'result' && elapsed >= 60) finishRound();
  }

  function press(side) {
    if (![0, 1, 2].includes(side)) return;
    const now = clock.now();
    advance(now);

    if (phase === 'idle') {
      startRound(now);
      return;
    }

    if (phase === 'practice') {
      say(side === practiceSide ? 'yes' : 'again');
      return;
    }

    if (phase === 'play' && activeTrial !== null) {
      const trial = round.trials[activeTrial];
      const elapsed = now - startedAt - trial.at;
      if (elapsed >= 0 && elapsed <= trial.window) {
        lockTrial(activeTrial, side, elapsed, now);
      }
      return;
    }

    if (phase === 'result' && now - startedAt >= 51) startRound(now);
  }

  function tick() {
    advance(clock.now());
  }

  function reset() {
    sound.stopAll();
    clearRound();
    phase = 'idle';
    emit({ type: 'phase', phase });
  }

  return { press, reset, tick };
}