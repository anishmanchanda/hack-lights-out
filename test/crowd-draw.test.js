import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotLine, draw, next } from '../src/crowd.js';

function fakeContext(width = 1280, height = 720) {
  const calls = [];
  const gradient = {
    addColorStop(...args) { calls.push(['addColorStop', ...args]); },
  };
  const context = new Proxy({ canvas: { width, height } }, {
    get(target, name) {
      if (name in target) return target[name];
      return (...args) => {
        calls.push(name === 'fillText'
          ? [name, ...args, target.font, target.textAlign]
          : [name, ...args]);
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

test('today blind spot appears at five players with the lowest stop rate and rounded percentage', () => {
  const today = {
    players: 5,
    came: [8, 8, 8],
    stopped: [6, 5, 7],
  };
  const line = "Today's blind spot: AHEAD. 38% got past 5 players.";
  assert.equal(blindSpotLine({ ...today, players: 4 }), null);
  assert.equal(blindSpotLine(today), line);

  const { context, calls } = fakeContext();
  draw(context, { ...screens[0][1], today }, 500, drawState);
  assert.ok(calls.some(([name, text]) => name === 'fillText' && text === line));

  const underThreshold = fakeContext();
  draw(underThreshold.context, { ...screens[0][1], today: { ...today, players: 4 } }, 500, drawState);
  assert.equal(underThreshold.calls.some(([name, text]) => name === 'fillText' && text === line), false);
});

test('daily totals from a result stay visible after the crowd returns to idle', () => {
  const today = { players: 5, came: [8, 8, 8], stopped: [6, 5, 7] };
  const result = next(screens[0][1], { type: 'result', hits: 0, today });
  const idle = next(result, { type: 'phase', phase: 'idle' });

  assert.deepEqual(result.today, today);
  assert.deepEqual(idle.today, today);
});

test('result sentence and side cards fit without overlapping at booth display sizes', () => {
  const sides = [
    { wanted: 2, came: 3, stopped: 1, average: 0.61 },
    { wanted: 3, came: 3, stopped: 3, average: 0.2 },
    { wanted: 2, came: 3, stopped: 2, average: 0.4 },
  ];
  const result = next(undefined, { type: 'result', score: 720, hits: 6, sides, blind: 0 });
  const resultTexts = [
    '6 of 9 stopped',
    'The safest way to sneak up on you: from the left.',
    'LEFT', '1 of 3', '0.61 s', 'BLIND SPOT',
    'AHEAD', '3 of 3', '0.20 s',
    'RIGHT', '2 of 3', '0.40 s',
  ];

  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    const { context, calls } = fakeContext(width, height);
    draw(context, result, 500, drawState);

    const textCalls = calls.filter(([name, text]) => name === 'fillText' && resultTexts.includes(text));
    for (const text of resultTexts) {
      assert.ok(textCalls.some(([, rendered]) => rendered === text), `missing ${text} at ${width}x${height}`);
    }
    const boxes = textCalls.map(([, text, x, y, font, align]) => {
      const size = Number(font.match(/(\d+)px/)[1]);
      const textWidth = text.length * size * 0.6;
      return {
        text,
        left: align === 'center' ? x - textWidth / 2 : x,
        right: align === 'center' ? x + textWidth / 2 : x + textWidth,
        top: y - size,
        bottom: y,
      };
    });
    for (const box of boxes) {
      assert.ok(box.left >= 0 && box.right <= 1280, `${box.text} exceeds logical canvas bounds`);
      assert.ok(box.top >= 0 && box.bottom <= 720, `${box.text} exceeds logical canvas bounds`);
    }
    for (let first = 0; first < boxes.length; first += 1) {
      for (let second = first + 1; second < boxes.length; second += 1) {
        const a = boxes[first];
        const b = boxes[second];
        const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        assert.equal(overlap, false, `${a.text} overlaps ${b.text} at ${width}x${height}`);
      }
    }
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