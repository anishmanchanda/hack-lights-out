import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, isOver, makeRound, start, summary } from '../src/round.js';

test('the same seed always creates the same round', () => {
  assert.deepEqual(makeRound(42), makeRound(42));
});

test('round-wide side counts stay between two and four and seeded orders vary', () => {
  const orders = new Set();

  for (let seed = 0; seed < 2000; seed += 1) {
    const { trials } = makeRound(seed);
    assert.equal(trials.length, 9);
    assert.deepEqual(trials.map(({ at }) => at), [12, 16, 20, 24, 28, 32, 36, 40, 44]);

    const counts = [0, 0, 0];
    trials.forEach(({ side }) => { counts[side] += 1; });
    assert.ok(counts.every((count) => count >= 2 && count <= 4), `seed ${seed}: ${counts}`);

    for (let tier = 1; tier <= 3; tier += 1) {
      const tierTrials = trials.filter((trial) => trial.tier === tier);
      assert.deepEqual(
        tierTrials.map(({ steps, window }) => [steps, window]),
        tier === 3 ? [[1, 1.25], [1, 1.25], [1, 1.25]] : [[2, 2], [2, 2], [2, 2]],
      );
    }

    orders.add(trials.map(({ side }) => side).join(''));
  }

  assert.ok(orders.size >= 5);
});

test('nine hits score 900 at the window end, track a best streak of nine, and summarize hit time', () => {
  const round = makeRound(1);
  let state = start(round);
  assert.deepEqual(state, { score: 0, results: [], streak: 0, best: 0 });

  round.trials.forEach((trial, i) => {
    state = answer(state, round, i, trial.side, trial.window);
  });

  assert.equal(state.score, 900);
  assert.equal(state.streak, 9);
  assert.equal(state.best, 9);
  assert.equal(isOver(state, round), true);
  assert.deepEqual(summary(state), {
    score: 900,
    hits: 9,
    wrong: 0,
    missed: 0,
    best: 9,
    average: 1.75,
    sides: [0, 1, 2].map((side) => ({
      wanted: round.trials.filter((trial) => trial.side === side).length,
      came: round.trials.filter((trial) => trial.side === side).length,
      stopped: round.trials.filter((trial) => trial.side === side).length,
      average: round.trials.filter((trial) => trial.side === side)
        .reduce((total, trial) => total + trial.window, 0)
        / round.trials.filter((trial) => trial.side === side).length,
    })),
    blind: 2,
  });
});

test('summary counts guesses and arrivals and chooses the side with the fewest stops', () => {
  const result = summary({
    score: 0,
    best: 0,
    results: [
      { wanted: 0, side: 1, verdict: 'wrong', t: 0 },
      { wanted: 0, side: null, verdict: 'missed', t: null },
      { wanted: 1, side: 1, verdict: 'hit', t: 0.4 },
      { wanted: 1, side: 2, verdict: 'wrong', t: 0.8 },
      { wanted: 2, side: 2, verdict: 'hit', t: 0.2 },
      { wanted: 2, side: 2, verdict: 'hit', t: 0.6 },
    ],
  });

  assert.deepEqual(result.sides, [
    { wanted: 0, came: 2, stopped: 0, average: null },
    { wanted: 2, came: 2, stopped: 1, average: 0.4 },
    { wanted: 3, came: 2, stopped: 2, average: 0.4 },
  ]);
  assert.equal(result.blind, 0);
});

test('a tied stop rate chooses the slowest side, with no hits counting as slowest', () => {
  const result = summary({
    score: 0,
    best: 0,
    results: [
      { wanted: 0, side: 0, verdict: 'hit', t: 0.5 },
      { wanted: 0, side: 1, verdict: 'wrong', t: 0.5 },
      { wanted: 1, side: 0, verdict: 'wrong', t: 0.2 },
      { wanted: 1, side: 2, verdict: 'wrong', t: 0.2 },
      { wanted: 2, side: 2, verdict: 'hit', t: 0.8 },
      { wanted: 2, side: 1, verdict: 'wrong', t: 0.2 },
    ],
  });

  assert.equal(result.blind, 1);
});

test('a perfect round with identical side averages has no blind spot', () => {
  const round = makeRound(44);
  let state = start(round);
  round.trials.forEach((trial, i) => {
    state = answer(state, round, i, trial.side, 0.5);
  });

  const result = summary(state);
  assert.equal(result.hits, 9);
  assert.equal(result.blind, null);
  assert.ok(result.sides.every(({ came, stopped, average }) => came === stopped && average === 0.5));
});

test('speed bonus follows response time and nine instant hits reach 1350', () => {
  const round = makeRound(2);
  let state = start(round);

  for (let i = 0; i <= 6; i += 1) {
    state = answer(state, round, i, round.trials[i].side, 0.5);
  }

  assert.equal(state.results[0].points, 138);
  assert.equal(state.results[6].points, 130);

  state = start(round);
  round.trials.forEach((trial, i) => {
    state = answer(state, round, i, trial.side, 0);
  });

  assert.equal(state.score, 1350);
});

test('a wrong answer first cannot make the score negative', () => {
  const round = makeRound(8);
  const state = answer(start(round), round, 0, (round.trials[0].side + 1) % 3, 0);

  assert.equal(state.score, 0);
  assert.equal(state.results[0].verdict, 'wrong');
  assert.equal(state.results[0].points, -50);
  assert.equal(state.streak, 0);
});

test('the window end counts, but a time just after it is missed', () => {
  const round = makeRound(10);
  let state = start(round);

  state = answer(state, round, 0, round.trials[0].side, round.trials[0].window);
  state = answer(state, round, 1, round.trials[1].side, round.trials[1].window + Number.EPSILON * 10);

  assert.equal(state.results[0].verdict, 'hit');
  assert.equal(state.results[1].verdict, 'missed');
});

test('answering an already answered trial returns the same state', () => {
  const round = makeRound(12);
  const state = answer(start(round), round, 0, round.trials[0].side, 0.5);

  assert.equal(answer(state, round, 0, (round.trials[0].side + 1) % 3, 0), state);
});

test('trials must be answered in order', () => {
  const round = makeRound(13);
  assert.throws(() => answer(start(round), round, 1, round.trials[1].side, 0), Error);
});

test('round and state inputs are not changed', () => {
  const round = makeRound(14);
  const state = start(round);
  const roundBefore = structuredClone(round);
  const stateBefore = structuredClone(state);

  answer(state, round, 0, round.trials[0].side, 0.25);

  assert.deepEqual(round, roundBefore);
  assert.deepEqual(state, stateBefore);
});

function meanScore(makeBot) {
  let total = 0;

  for (let seed = 0; seed < 2000; seed += 1) {
    const round = makeRound(seed);
    const bot = makeBot();
    let state = start(round);

    round.trials.forEach((trial, i) => {
      const side = bot.choose(state, trial);
      state = answer(state, round, i, side, 0.5);
      bot.observe?.(state.results.at(-1));
    });

    total += state.score;
  }

  return total / 2000;
}

test('always choosing the same side has a mean score at most 300', (t) => {
  const means = [0, 1, 2].map((side) => meanScore(() => ({ choose: () => side })));
  const mean = means.reduce((total, score) => total + score, 0) / means.length;

  t.diagnostic(`always-same-side mean: ${mean.toFixed(2)}`);
  means.forEach((score, side) => {
    assert.ok(score <= 300, `side ${side} mean ${score.toFixed(2)} exceeds 300`);
  });
});

test('repeating the side that was right last time has a mean score at most 300', (t) => {
  const mean = meanScore(() => {
    let lastRight = 0;
    return {
      choose: () => lastRight,
      observe: (result) => {
        if (result.verdict === 'hit') lastRight = result.wanted;
      },
    };
  });

  t.diagnostic(`repeat-last-side mean: ${mean.toFixed(2)}`);
  assert.ok(mean <= 300, `mean ${mean.toFixed(2)} exceeds 300`);
});

test('choosing the least-seen side with lowest-side tie breaks has a mean score at most 400', (t) => {
  const mean = meanScore(() => ({
    choose: (state) => {
      const counts = [0, 0, 0];
      state.results.forEach(({ wanted }) => { counts[wanted] += 1; });
      let leastSeen = 0;
      for (let side = 1; side < counts.length; side += 1) {
        if (counts[side] < counts[leastSeen]) leastSeen = side;
      }
      return leastSeen;
    },
  }));

  t.diagnostic(`least-seen-side mean: ${mean.toFixed(2)}`);
  assert.ok(mean <= 400, `mean ${mean.toFixed(2)} exceeds 400`);
});

test('always answering right at t = 0.5 has a mean score of at least 1200', (t) => {
  const mean = meanScore(() => ({ choose: (_state, trial) => trial.side }));

  t.diagnostic(`always-right mean: ${mean.toFixed(2)}`);
  assert.ok(mean >= 1200, `mean ${mean.toFixed(2)} is below 1200`);
});

test('a summary without hits has a null average', () => {
  assert.deepEqual(summary(start(makeRound(15))), {
    score: 0,
    hits: 0,
    wrong: 0,
    missed: 0,
    best: 0,
    average: null,
    sides: [
      { wanted: 0, came: 0, stopped: 0, average: null },
      { wanted: 0, came: 0, stopped: 0, average: null },
      { wanted: 0, came: 0, stopped: 0, average: null },
    ],
    blind: null,
  });
});

test('a completed round without any answers has no blind side', () => {
  const round = makeRound(15);
  let state = start(round);
  round.trials.forEach((trial, i) => {
    state = answer(state, round, i, null, null);
  });

  const result = summary(state);
  assert.equal(result.hits, 0);
  assert.equal(result.blind, null);
  assert.ok(result.sides.every(({ wanted, came, stopped, average }) => (
    wanted === 0 && came > 0 && stopped === 0 && average === null
  )));
});