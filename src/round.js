function randomFor(seed) {
  let value = 2166136261;
  const text = String(seed);

  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }

  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffledSides(random) {
  const sides = [0, 1, 2];

  for (let i = sides.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [sides[i], sides[j]] = [sides[j], sides[i]];
  }

  return sides;
}

export function makeRound(seed) {
  const random = randomFor(seed);
  const trials = [];

  for (let tier = 1; tier <= 3; tier += 1) {
    const steps = tier === 3 ? 1 : 2;
    const window = tier === 3 ? 1.25 : 2;

    shuffledSides(random).forEach((side) => {
      trials.push({
        side,
        at: 12 + trials.length * 4,
        steps,
        window,
        tier,
      });
    });
  }

  return { trials };
}

export function start(round) {
  return { score: 0, results: [], streak: 0, best: 0 };
}

export function answer(state, round, i, side, t) {
  if (state.results.some((result) => result.i === i)) return state;
  if (i !== state.results.length) throw new Error('Trials must be answered in order');

  const trial = round.trials[i];
  if (!trial) throw new Error('Unknown trial');

  const inWindow = typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= trial.window;
  let verdict = 'missed';
  let points = 0;

  if (inWindow) {
    if (side === trial.side) {
      verdict = 'hit';
      points = 10;
    } else {
      verdict = 'wrong';
      points = -5;
    }
  }

  const streak = verdict === 'hit' ? state.streak + 1 : 0;
  const result = { i, side, wanted: trial.side, verdict, points, t };

  return {
    score: Math.max(0, state.score + points),
    results: [...state.results, result],
    streak,
    best: Math.max(state.best, streak),
  };
}

export function isOver(state, round) {
  return state.results.length === round.trials.length;
}

export function summary(state) {
  const hits = state.results.filter((result) => result.verdict === 'hit');
  const wrong = state.results.filter((result) => result.verdict === 'wrong').length;
  const missed = state.results.filter((result) => result.verdict === 'missed').length;

  return {
    score: state.score,
    hits: hits.length,
    wrong,
    missed,
    best: state.best,
    average: hits.length
      ? hits.reduce((total, result) => total + result.t, 0) / hits.length
      : null,
  };
}