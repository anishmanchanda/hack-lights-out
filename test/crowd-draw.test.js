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
        return ['createLinearGradient', 'createRadialGradient'].includes(name) ? gradient : undefined;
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

test('idle text for ten entries stays above the figure and inside the canvas', () => {
  const { context, calls } = fakeContext();
  const idle = {
    ...screens[0][1],
    leaderboard: Array.from({ length: 10 }, (_, index) => ({
      name: `Player ${index + 1}`,
      score: 1000 - index,
      hits: 9 - index % 4,
    })),
  };

  draw(context, idle, 500, drawState);

  const positions = calls.filter(([name]) => name === 'fillText').map(([, text, x, y]) => ({ text, x, y }));
  assert.ok(positions.length >= 30);
  for (const { text, x, y } of positions) {
    assert.ok(x >= 0 && x <= 1280, `${text} x=${x} is outside the canvas`);
    assert.ok(y >= 0 && y <= 720, `${text} y=${y} is outside the canvas`);
    assert.ok(y <= 682, `${text} y=${y} is below the figure's top edge`);
  }
});

test('shield arc faces the pressed side: left, ahead, and right', () => {
  const expectedAngles = [-Math.PI / 3, 0, Math.PI / 3];

  for (const [side, angle] of expectedAngles.entries()) {
    const { context, calls } = fakeContext();
    const verdict = next(undefined, {
      type: 'verdict', verdict: 'hit', side, wanted: side, trial: 1,
    });
    draw(context, verdict, 500, drawState);

    const [shieldArc] = calls.filter(([name, x, y, radius]) => (
      name === 'arc' && x === 640 && y === 574 && radius === 142
    ));
    assert.ok(shieldArc, `missing shield arc for side ${side}`);
    assert.ok(Math.abs((shieldArc[4] + shieldArc[5]) / 2 - (angle - Math.PI / 2)) < 1e-12);
    assert.ok(Math.abs(shieldArc[5] - shieldArc[4] - Math.PI / 3) < 1e-12);
  }
});