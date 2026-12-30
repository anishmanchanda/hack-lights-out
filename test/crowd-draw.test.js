import test from 'node:test';
import assert from 'node:assert/strict';
import { draw, next } from '../src/crowd.js';

function fakeContext() {
  const calls = [];
  const gradient = {
    addColorStop(...args) { calls.push(['addColorStop', ...args]); },
  };
  const context = new Proxy({ canvas: { width: 1280, height: 720 } }, {
    get(target, name) {
      if (name in target) return target[name];
      return (...args) => {
        calls.push([name, ...args]);
        return name === 'createLinearGradient' ? gradient : undefined;
      };
    },
    set(target, name, value) {
      target[name] = value;
      return true;
    },
  });
  return { context, calls };
}

const screens = [
  ['idle', next(undefined, { type: 'phase', phase: 'idle' })],
  ['waiting', next(undefined, { type: 'waiting', trial: 1 })],
  ...['hit', 'wrong', 'missed'].flatMap((verdict) => [0, 1, 2].map((side) => [
    `${verdict} on side ${side}`,
    next(undefined, { type: 'verdict', verdict, side, wanted: side, trial: 1 }),
  ])),
  ['result', next(undefined, { type: 'result', score: 300, hits: 3 })],
];
const drawState = {
  waitingStartedAt: 0,
  verdictStartedAt: 0,
  resultStartedAt: 0,
  reducedMotion: false,
};

test('crowd drawing handles each screen and verdict side', () => {
  for (const [screen, view] of screens) {
    const { context } = fakeContext();
    assert.doesNotThrow(() => draw(context, view, 500, drawState), screen);
  }
});

test('waiting drawing is unchanged by any upcoming direction', () => {
  const callsBySide = [0, 1, 2].map((side) => {
    const { context, calls } = fakeContext();
    const waiting = { ...screens[1][1], nextSide: side, wanted: side, side };
    draw(context, waiting, 500, drawState);
    return calls;
  });

  assert.deepEqual(callsBySide[1], callsBySide[0]);
  assert.deepEqual(callsBySide[2], callsBySide[0]);
});