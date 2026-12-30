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

test('idle text for ten entries stays inside the canvas without a figure', () => {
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
  assert.equal(calls.some(([name]) => ['translate', 'createRadialGradient'].includes(name)), false);
});

test('today blind spot appears at five players with the lowest stop rate and rounded percentage', () => {
  const today = {
    players: 5,
    came: [8, 8, 8],
    stopped: [6, 5, 7],
  };
  const lines = ["TODAY'S BLIND SPOT: AHEAD", '38% got past 5 players'];
  assert.equal(blindSpotLine({ ...today, players: 4 }), null);
  assert.deepEqual(blindSpotLine(today), lines);

  const { context, calls } = fakeContext();
  draw(context, { ...screens[0][1], today }, 500, drawState);
  const blindSpotCalls = calls.filter(([name, text]) => name === 'fillText' && lines.includes(text));
  assert.equal(blindSpotCalls.length, 2);
  for (const call of blindSpotCalls) {
    const [, text, x, y, maxWidth, font] = call;
    assert.equal(x, 76);
    assert.ok(x + maxWidth <= 650, `${text} extends past the left half`);
    assert.ok(text.length * Number(font.match(/(\d+)px/)[1]) * 0.6 <= maxWidth, `${text} exceeds its max width`);
    assert.ok(y > 372, `${text} must be below the question`);
  }

  const underThreshold = fakeContext();
  draw(underThreshold.context, { ...screens[0][1], today: { ...today, players: 4 } }, 500, drawState);
  assert.equal(underThreshold.calls.some(([name, text]) => name === 'fillText' && lines.includes(text)), false);
});

test('daily totals from a result stay visible after the crowd returns to idle', () => {
  const today = { players: 5, came: [8, 8, 8], stopped: [6, 5, 7] };
  const result = next(screens[0][1], { type: 'result', hits: 0, today });
  const idle = next(result, { type: 'phase', phase: 'idle' });

  assert.deepEqual(result.today, today);
  assert.deepEqual(idle.today, today);
});

test('result has no figure, text overlap, or out-of-bounds side cards', () => {
  const sides = [
    { wanted: 2, came: 3, stopped: 2, average: 0.61 },
    { wanted: 3, came: 3, stopped: 3, average: 0.2 },
    { wanted: 2, came: 3, stopped: 1, average: 0.4 },
  ];
  const result = next(undefined, {
    type: 'result', score: 720, hits: 8, sides, blind: 1,
    entry: { name: 'PLAYER', score: 720, hits: 8 }, place: 1,
  });
  const resultTexts = [
    '8 of 9 stopped',
    'The safest way to sneak up on you: from straight ahead.',
    'LEFT', '2 of 3', '0.61 s', 'BLIND SPOT',
    'AHEAD', '3 of 3', '0.20 s',
    'RIGHT', '1 of 3', '0.40 s',
    "PLAYER · TODAY'S TOP TEN #1",
  ];

  const { context, calls } = fakeContext();
  draw(context, result, 500, drawState);

  const textCalls = calls.filter(([name]) => name === 'fillText');
  for (const text of resultTexts) {
    assert.ok(textCalls.some(([, rendered]) => rendered === text), `missing ${text}`);
  }
  const boxes = textCalls.map((call) => {
    const [, text, x, y] = call;
    const hasMaxWidth = call.length === 7;
    const maxWidth = hasMaxWidth ? call[4] : Infinity;
    const font = call[hasMaxWidth ? 5 : 4];
    const align = call[hasMaxWidth ? 6 : 5];
    const size = Number(font.match(/(\d+)px/)[1]);
    const textWidth = Math.min(text.length * size * 0.6, maxWidth);
    return {
      text,
      left: align === 'center' ? x - textWidth / 2 : align === 'right' ? x - textWidth : x,
      right: align === 'center' ? x + textWidth / 2 : align === 'right' ? x : x + textWidth,
      top: y - size,
      bottom: y,
      size,
      y,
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
      assert.equal(overlap, false, `${a.text} overlaps ${b.text}`);
    }
  }

  const findText = (text) => boxes.find((box) => box.text === text);
  assert.deepEqual([findText('8 of 9 stopped').size, findText('8 of 9 stopped').y], [64, 170]);
  assert.deepEqual([findText(resultTexts[1]).size, findText(resultTexts[1]).y], [40, 235]);
  assert.deepEqual([findText('LEFT').size, findText('LEFT').y], [30, 335]);
  assert.deepEqual([findText('2 of 3').size, findText('2 of 3').y], [64, 410]);
  assert.deepEqual([findText('0.61 s').size, findText('0.61 s').y], [26, 458]);
  assert.deepEqual([findText('BLIND SPOT').size, findText('BLIND SPOT').y], [26, 493]);
  assert.deepEqual([findText(resultTexts.at(-1)).size, findText(resultTexts.at(-1)).y], [32, 580]);

  const cardBoxes = calls.filter(([name, x, y, width, height]) => (
    name === 'strokeRect' && y === 285 && width === 340 && height === 220
  ));
  assert.deepEqual(cardBoxes.map(([, x]) => x), [70, 470, 870]);
  assert.equal(calls.some(([name]) => ['translate', 'bezierCurveTo', 'createRadialGradient'].includes(name)), false);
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

test('hit walkers stop outside the player head circle on every side', () => {
  for (const side of [0, 1, 2]) {
    const { context, calls } = fakeContext();
    const verdict = next(undefined, {
      type: 'verdict', verdict: 'hit', side, wanted: side, trial: 1,
    });
    draw(context, verdict, 1500, drawState);

    const transforms = calls.flatMap((call, index) => (
      call[0] === 'translate' && calls[index + 1]?.[0] === 'scale'
        ? [{ x: call[1], y: call[2], scale: calls[index + 1][1] }]
        : []
    ));
    const walker = transforms.find(({ x, y }) => x !== 640 || y !== 574);
    assert.ok(walker, `missing walker transform for side ${side}`);
    const left = walker.x - 21 * walker.scale;
    const right = walker.x + 17 * walker.scale;
    const top = walker.y - 34 * walker.scale;
    const bottom = walker.y + 45 * walker.scale;
    const margin = 12;
    const expandedLeft = left - margin;
    const expandedRight = right + margin;
    const expandedTop = top - margin;
    const expandedBottom = bottom + margin;
    const nearestX = Math.max(expandedLeft, Math.min(640, expandedRight));
    const shieldY = Math.max(expandedTop, Math.min(574, expandedBottom));
    const headY = Math.max(expandedTop, Math.min(466, expandedBottom));
    assert.ok(Math.hypot(640 - nearestX, 574 - shieldY) > 157, `walker enters shield on side ${side}`);
    assert.ok(Math.hypot(640 - nearestX, 466 - headY) > 59, `walker reaches head on side ${side}`);
  }
});