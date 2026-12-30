import { answer, makeRound, start, summary } from './round.js';

const PRACTICE_SIDES = [0, 1, 2];
const PRACTICE_WORDS = ['left', 'ahead', 'right'];
const SOUND_LOOKAHEAD = 0.15;

export function createGame({ clock, sound, say, seed, emit }) {
  let phase = 'idle';
  let round = null;
  let state = null;
  let startedAt = null;
  let practiceWord = 0;
  let practiceSound = 0;
  let practiceSide = null;
  let practiceAt = null;
  let practiceAnswered = false;
  let saidReal = false;
  let nextTrial = 0;
  let activeTrial = null;
  let saidOver = false;
  let saidSneak = false;
  let resultBlind = null;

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
    practiceAt = null;
    practiceAnswered = false;
    saidReal = false;
    nextTrial = 0;
    activeTrial = null;
    saidOver = false;
    saidSneak = false;
    resultBlind = null;
  }

  function startRound(now) {
    round = makeRound(seed());
    state = start(round);
    startedAt = now;
    practiceWord = 0;
    practiceSound = 0;
    practiceSide = null;
    practiceAt = null;
    practiceAnswered = false;
    saidReal = false;
    nextTrial = 0;
    activeTrial = null;
    saidOver = false;
    saidSneak = false;
    resultBlind = null;
    setPhase('practice');
    say('how');
  }

  function lockTrial(index, side, elapsed, now, playVerdict = true) {
    const trial = round.trials[index];
    state = answer(state, round, index, side, elapsed);
    const result = state.results[index];
    if (playVerdict) sound.verdict(result.verdict, now);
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

    while (practiceSound < PRACTICE_SIDES.length && elapsed >= 3 + practiceSound * 3 - SOUND_LOOKAHEAD) {
      const index = practiceSound;
      const at = 3 + index * 3;
      practiceSide = PRACTICE_SIDES[index];
      practiceAt = at;
      practiceAnswered = false;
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
    let playedVerdict = false;

    while (nextTrial < round.trials.length) {
      const index = nextTrial;
      const trial = round.trials[index];
      const at = trial.at;
      const ends = at + trial.window;

      if (elapsed < at - SOUND_LOOKAHEAD) return;

      if (elapsed > ends) {
        lockTrial(index, null, null, now, !playedVerdict);
        playedVerdict = true;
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

    if (elapsed >= round.trials[0].at - SOUND_LOOKAHEAD && phase === 'practice') setPhase('play');
    if (phase === 'play') processTrials(elapsed, now);

    if (elapsed >= 48 && phase === 'play') {
      setPhase('result');
      const result = summary(state);
      resultBlind = result.blind;
      say(`stopped${result.hits}`);
      emit({ type: 'result', ...result });
    }

    if (phase === 'result' && elapsed >= 51.6 && !saidSneak) {
      if (resultBlind !== null) say(`sneak${resultBlind}`);
      saidSneak = true;
    }

    if (phase === 'result' && elapsed >= 55.5 && !saidOver) {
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
      if (practiceSide === null || practiceAt === null || now < startedAt + practiceAt || practiceAnswered) return;
      say(side === practiceSide ? 'yes' : 'again');
      practiceAnswered = true;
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