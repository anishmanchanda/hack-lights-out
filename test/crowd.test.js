import test from 'node:test';
import assert from 'node:assert/strict';
import { next } from '../src/crowd.js';

test('waiting reveals no side', () => {
  const view = next(undefined, { type: 'waiting', trial: 1, of: 9 });

  assert.equal(view.screen, 'waiting');
  assert.equal(view.message, 'Listening…');
  assert.equal('side' in view, false);
  assert.equal('wanted' in view, false);
  assert.equal('blind' in view, false);
  assert.equal('sides' in view, false);
});

test('each verdict sets its word, shield side, and round mark', () => {
  const verdicts = [
    { event: { verdict: 'hit', side: 0, wanted: 0 }, word: 'BLOCKED', shieldSide: 0, mark: 'tick' },
    { event: { verdict: 'wrong', side: 2, wanted: 1 }, word: 'WRONG SIDE', shieldSide: 2, mark: 'cross' },
    { event: { verdict: 'missed', side: null, wanted: 2 }, word: 'TOO LATE', shieldSide: null, mark: 'dash' },
  ];

  for (const [index, item] of verdicts.entries()) {
    const view = next(undefined, {
      type: 'verdict', trial: index + 1, score: 100, streak: 1, ...item.event,
    });

    assert.equal(view.word, item.word);
    assert.equal(view.shieldSide, item.shieldSide);
    assert.equal(view.marks[index], item.mark);
  }
});

test('idle clears the round and a new round starts with nine empty marks', () => {
  const playing = next(undefined, {
    type: 'verdict', trial: 1, verdict: 'hit', side: 0, wanted: 0, score: 120, streak: 1,
  });
  const idle = next(playing, { type: 'phase', phase: 'idle' });

  assert.equal(idle.screen, 'idle');
  assert.equal(idle.score, 0);
  assert.equal(idle.streak, 0);
  assert.deepEqual(idle.marks, Array(9).fill('empty'));

  const freshRound = next(idle, { type: 'phase', phase: 'practice' });
  assert.deepEqual(freshRound.marks, Array(9).fill('empty'));
  assert.equal(freshRound.score, 0);
  assert.equal(freshRound.screen, 'practice');
});

test('result reports the score and place only when it lands in the top ten', () => {
  const result = next(undefined, { type: 'result', score: 720, hits: 7 });
  assert.equal(result.screen, 'result');
  assert.equal(result.message, '7 of 9 stopped');
  assert.equal(result.place, 1);

  const outsideTopTen = next({
    leaderboard: Array.from({ length: 10 }, (_, index) => ({ score: 1000 - index, hits: 9 })),
    score: 0,
  }, { type: 'result', score: 0, hits: 0 });
  assert.equal(outsideTopTen.place, null);
  assert.equal(outsideTopTen.leaderboard.length, 10);
});

test('result carries side statistics and the blind side only after the answer round', () => {
  const sides = [
    { wanted: 2, came: 3, stopped: 1, average: 0.61 },
    { wanted: 3, came: 3, stopped: 3, average: 0.2 },
    { wanted: 2, came: 3, stopped: 2, average: 0.4 },
  ];
  const result = next(undefined, { type: 'result', score: 720, hits: 6, sides, blind: 0 });

  assert.deepEqual(result.sides, sides);
  assert.equal(result.blind, 0);
  assert.equal(result.hits, 6);
});