import test from 'node:test';
import assert from 'node:assert/strict';
import { openScores } from '../src/scores.js';

function makeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    values,
  };
}

function makeClock(date = new Date(2026, 11, 30, 12)) {
  let time = date.getTime();
  return {
    now: () => new Date(time),
    advance: (milliseconds) => { time += milliseconds; },
  };
}

function makeRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

test('scores sort high first and earlier entries win ties', () => {
  const clock = makeClock();
  const scores = openScores(makeStorage(), clock.now);
  const first = scores.add(100, 3);
  clock.advance(1000);
  scores.add(200, 5);
  clock.advance(1000);
  const tied = scores.add(100, 4);

  assert.deepEqual(scores.top().map(({ score, hits }) => [score, hits]), [
    [200, 5], [100, 3], [100, 4],
  ]);
  assert.equal(first.place, 1);
  assert.equal(tied.place, 3);
});

test('top keeps ten of eleven saved scores', () => {
  const clock = makeClock();
  const scores = openScores(makeStorage(), clock.now);
  for (let score = 1; score <= 11; score += 1) scores.add(score, score % 10);

  assert.equal(scores.top().length, 10);
  assert.deepEqual(scores.top().map((entry) => entry.score), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  assert.equal(scores.all().length, 11);
  assert.equal(scores.add(1, 1).place, null);
});

test('a new day starts empty while yesterday remains, and older days expire', () => {
  const storage = makeStorage();
  const clock = makeClock(new Date(2026, 11, 30, 12));
  openScores(storage, clock.now).add(500, 4);
  clock.advance(24 * 60 * 60 * 1000);
  const today = openScores(storage, clock.now);

  assert.deepEqual(today.top(), []);
  assert.equal(openScores(storage, () => new Date(2026, 11, 30, 12)).top()[0].score, 500);

  clock.advance(7 * 24 * 60 * 60 * 1000);
  assert.deepEqual(openScores(storage, clock.now).top(), []);
  const saved = JSON.parse(storage.values.get('lights-out-scores'));
  assert.deepEqual(Object.keys(saved), []);
});

test('broken JSON starts with an empty board', () => {
  const storage = makeStorage({ 'lights-out-scores': '{not json' });
  const scores = openScores(storage, makeClock().now);

  assert.deepEqual(scores.top(), []);
  assert.equal(scores.add(25, 1).entry.score, 25);
});

test('storage read and write failures do not stop scoring', () => {
  const storage = {
    getItem() { throw new Error('unavailable'); },
    setItem() { throw new Error('full'); },
  };
  const scores = openScores(storage, makeClock().now);

  assert.deepEqual(scores.top(), []);
  assert.equal(scores.add(40, 2).entry.score, 40);
  assert.equal(scores.top()[0].score, 40);
});

test('300 entries on one day have distinct randomized names', () => {
  const storage = makeStorage();
  const scores = openScores(storage, makeClock().now, makeRandom(42));
  for (let index = 1; index <= 300; index += 1) scores.add(index, index % 10);

  const names = Object.values(JSON.parse(storage.values.get('lights-out-scores')))
    .flat()
    .map((entry) => entry.name);
  assert.equal(names.length, 300);
  assert.equal(new Set(names).size, 300);
  assert.ok(new Set(names.slice(0, 5).map((name) => name.split(' ')[1])).size > 1);
  assert.ok(names.some((name) => / \d+$/.test(name)));
});

test('clear removes only today and preserves yesterday', () => {
  const storage = makeStorage();
  const yesterday = new Date(2026, 11, 29, 12);
  const today = new Date(2026, 11, 30, 12);
  openScores(storage, () => yesterday).add(100, 3);
  openScores(storage, () => yesterday).addSides([
    { came: 1, stopped: 0 }, { came: 1, stopped: 1 }, { came: 0, stopped: 0 },
  ]);
  const scores = openScores(storage, () => today);
  scores.add(200, 5);
  scores.addSides([
    { came: 1, stopped: 1 }, { came: 1, stopped: 0 }, { came: 0, stopped: 0 },
  ]);
  scores.clear();

  assert.deepEqual(scores.top(), []);
  assert.deepEqual(scores.sidesToday(), { players: 0, came: [0, 0, 0], stopped: [0, 0, 0] });
  assert.equal(openScores(storage, () => yesterday).top()[0].score, 100);
  assert.deepEqual(openScores(storage, () => yesterday).sidesToday(), {
    players: 1, came: [1, 1, 0], stopped: [0, 1, 0],
  });
});

test('a zero score is not saved', () => {
  const scores = openScores(makeStorage(), makeClock().now);

  assert.deepEqual(scores.add(0, 0), { entry: null, place: null });
  assert.deepEqual(scores.top(), []);
});

test('daily side totals add across answered rounds and survive reopening scores', () => {
  const storage = makeStorage();
  const now = () => new Date(2026, 11, 30, 12);
  const scores = openScores(storage, now);
  scores.addSides([
    { came: 2, stopped: 1 }, { came: 1, stopped: 1 }, { came: 1, stopped: 0 },
  ]);
  assert.equal(scores.add(0, 0).entry, null);
  scores.addSides([
    { came: 1, stopped: 0 }, { came: 2, stopped: 1 }, { came: 1, stopped: 1 },
  ]);

  const expected = { players: 2, came: [3, 3, 2], stopped: [1, 2, 1] };
  assert.deepEqual(scores.sidesToday(), expected);
  assert.deepEqual(JSON.parse(storage.values.get('lights-out-sides')), {
    '2026-12-30': expected,
  });
  assert.deepEqual(openScores(storage, now).sidesToday(), expected);
});

test('daily side totals keep only today and the previous six local dates', () => {
  const storage = makeStorage({
    'lights-out-sides': JSON.stringify({
      '2026-12-23': { players: 1, came: [1, 1, 1], stopped: [0, 0, 0] },
      '2026-12-24': { players: 2, came: [2, 2, 2], stopped: [1, 1, 1] },
      '2026-12-30': { players: 3, came: [3, 3, 3], stopped: [2, 2, 2] },
      '2026-12-31': { players: 4, came: [4, 4, 4], stopped: [3, 3, 3] },
    }),
  });

  const scores = openScores(storage, () => new Date(2026, 11, 30, 12));

  assert.deepEqual(scores.sidesToday(), { players: 3, came: [3, 3, 3], stopped: [2, 2, 2] });
  assert.deepEqual(Object.keys(JSON.parse(storage.values.get('lights-out-sides'))), ['2026-12-24', '2026-12-30']);
});

test('broken side data is empty and a round with no answers is not counted', () => {
  const storage = makeStorage({ 'lights-out-sides': '{not json' });
  const scores = openScores(storage, makeClock().now);

  assert.deepEqual(scores.sidesToday(), { players: 0, came: [0, 0, 0], stopped: [0, 0, 0] });
  scores.addSides([]);
  assert.deepEqual(scores.sidesToday(), { players: 0, came: [0, 0, 0], stopped: [0, 0, 0] });
  scores.addSides(null);
  assert.deepEqual(scores.sidesToday(), { players: 0, came: [0, 0, 0], stopped: [0, 0, 0] });
});

test('side totals stay usable when storage reads and writes fail', () => {
  const storage = {
    getItem() { throw new Error('unavailable'); },
    setItem() { throw new Error('full'); },
  };
  const scores = openScores(storage, makeClock().now);

  assert.doesNotThrow(() => scores.addSides([
    { came: 1, stopped: 0 }, { came: 0, stopped: 0 }, { came: 0, stopped: 0 },
  ]));
  assert.deepEqual(scores.sidesToday(), { players: 1, came: [1, 0, 0], stopped: [0, 0, 0] });
});