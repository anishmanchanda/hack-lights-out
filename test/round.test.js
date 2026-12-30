import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, isOver, makeRound, start, summary } from '../src/round.js';

test('the same seed always creates the same round', () => {
  assert.deepEqual(makeRound(42), makeRound(42));
});

test('each tier contains every side once and seeded orders vary', () => {
  const orders = new Set();

  for (let seed = 0; seed < 200; seed += 1) {
    const { trials } = makeRound(seed);
    assert.equal(trials.length, 9);
    assert.deepEqual(trials.map(({ at }) => at), [12, 16, 20, 24, 28, 32, 36, 40, 44]);

    for (let tier = 1; tier <= 3; tier += 1) {
      const tierTrials = trials.filter((trial) => trial.tier === tier);
      assert.deepEqual(tierTrials.map(({ side }) => side).sort(), [0, 1, 2]);
      assert.deepEqual(
        tierTrials.map(({ steps, window }) => [steps, window]),
        tier === 3 ? [[1, 1.25], [1, 1.25], [1, 1.25]] : [[2, 2], [2, 2], [2, 2]],
      );
    }

    orders.add(trials.map(({ side }) => side).join(''));
  }

  assert.ok(orders.size >= 5);
});

test('nine hits score 90, track a best streak of nine, and summarize hit time', () => {
  const round = makeRound(1);
  let state = start(round);
  assert.deepEqual(state, { score: 0, results: [], streak: 0, best: 0 });

  round.trials.forEach((trial, i) => {
    state = answer(state, round, i, trial.side, trial.window);
  });

  assert.equal(state.score, 90);
  assert.equal(state.streak, 9);
  assert.equal(state.best, 9);
  assert.equal(isOver(state, round), true);
  assert.deepEqual(summary(state), {
    score: 90,
    hits: 9,
    wrong: 0,
    missed: 0,
    best: 9,
    average: 1.75,
  });
});

test('a wrong answer first cannot make the score negative', () => {
  const round = makeRound(8);
  const state = answer(start(round), round, 0, (round.trials[0].side + 1) % 3, 0);

  assert.equal(state.score, 0);
  assert.equal(state.results[0].verdict, 'wrong');
  assert.equal(state.results[0].points, -5);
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

test('always choosing one side scores at most 30 for every seed', () => {
  for (let seed = 0; seed < 200; seed += 1) {
    const round = makeRound(seed);
    let state = start(round);

    round.trials.forEach((trial, i) => {
      state = answer(state, round, i, 1, 0);
    });

    assert.ok(state.score <= 30, `seed ${seed} scored ${state.score}`);
  }
});

test('a summary without hits has a null average', () => {
  assert.deepEqual(summary(start(makeRound(15))), {
    score: 0,
    hits: 0,
    wrong: 0,
    missed: 0,
    best: 0,
    average: null,
  });
});