import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createGame } from '../src/game.js';
import { makeRound } from '../src/round.js';

function makeHarness(firstSeed = 1) {
  const calls = { steps: [], stepTimes: [], verdict: [], tick: [], stopAll: 0 };
  const spoken = [];
  const events = [];
  const time = { value: 0 };
  let nextSeed = firstSeed;
  const sound = {
    steps: (...args) => {
      calls.steps.push(args);
      calls.stepTimes.push(time.value);
    },
    verdict: (...args) => calls.verdict.push(args),
    tick: (...args) => calls.tick.push(args),
    stopAll: () => { calls.stopAll += 1; },
  };
  const game = createGame({
    clock: { now: () => time.value },
    sound,
    say: (name) => spoken.push(name),
    seed: () => nextSeed++,
    emit: (event) => events.push(event),
  });

  return { calls, events, game, spoken, time };
}

function moveTo(harness, time) {
  harness.time.value = time;
  harness.game.tick();
}

function beginPlay(harness) {
  harness.game.press(0);
  moveTo(harness, 12);
}

function phaseOf(harness) {
  return harness.events.filter((event) => event.type === 'phase').at(-1)?.phase ?? 'idle';
}

test('practice cues are spoken before each sound and the game can score nine perfect hits', () => {
  const harness = makeHarness(31);
  const round = makeRound(31);

  harness.game.press(0);
  assert.equal(phaseOf(harness), 'practice');
  assert.equal(harness.spoken[0], 'how');

  for (const [time, word, side] of [[2.3, 'left', 0], [5.3, 'ahead', 1], [8.3, 'right', 2]]) {
    moveTo(harness, time);
    assert.equal(harness.spoken.at(-1), word);
    moveTo(harness, time + 0.7);
    assert.deepEqual(harness.calls.steps.at(-1), [side, 1, time + 0.7]);
    harness.game.press(side);
    assert.equal(harness.spoken.at(-1), 'yes');
    harness.game.press((side + 1) % 3);
    assert.equal(harness.spoken.at(-1), 'yes');
  }

  moveTo(harness, 10.3);
  assert.equal(harness.spoken.at(-1), 'real');

  for (const trial of round.trials) {
    moveTo(harness, trial.at);
    harness.game.press(trial.side);
  }
  moveTo(harness, 48);

  const verdicts = harness.events.filter((event) => event.type === 'verdict');
  const waiting = harness.events.filter((event) => event.type === 'waiting');
  assert.equal(verdicts.length, 9);
  assert.deepEqual(harness.events.find((event) => event.type === 'result'), {
    type: 'result',
    score: 1350,
    hits: 9,
    wrong: 0,
    missed: 0,
    best: 9,
    average: 0,
    sides: [0, 1, 2].map((side) => {
      const count = round.trials.filter((trial) => trial.side === side).length;
      return { wanted: count, came: count, stopped: count, average: 0 };
    }),
    blind: null,
  });
  assert.equal(harness.spoken.at(-1), 'stopped9');
  assert.deepEqual(harness.spoken.filter((name) => name.startsWith('stopped')), ['stopped9']);
  moveTo(harness, 52);
  assert.notEqual(harness.spoken.at(-1), 'over');
  moveTo(harness, 55.5);
  assert.equal(harness.spoken.at(-1), 'over');
  assert.ok(waiting.length >= 9);
  for (const event of waiting) {
    const json = JSON.stringify(event);
    assert.equal(json.includes('side'), false);
    assert.equal(json.includes('wanted'), false);
  }
  assert.ok(harness.events.some((event) => event.type === 'result' && event.hits === 9));
});

test('presses between trials are ignored and only the first press answers a trial', () => {
  const harness = makeHarness(7);
  const round = makeRound(7);
  beginPlay(harness);

  harness.game.press(round.trials[0].side);
  harness.game.press((round.trials[0].side + 1) % 3);
  assert.equal(harness.events.filter((event) => event.type === 'verdict').length, 1);

  harness.time.value = 15;
  harness.game.press(2);
  assert.equal(harness.events.filter((event) => event.type === 'verdict').length, 1);
  assert.equal(harness.calls.verdict.length, 1);
});

test('a round with no answers misses all trials and returns to idle at 60 seconds', () => {
  const harness = makeHarness(12);
  harness.game.press(0);
  moveTo(harness, 60);

  const result = harness.events.find((event) => event.type === 'result');
  assert.deepEqual(
    { hits: result.hits, wrong: result.wrong, missed: result.missed },
    { hits: 0, wrong: 0, missed: 9 },
  );
  assert.equal(phaseOf(harness), 'idle');
});

test('reset from every phase clears the round and prevents later tick events', () => {
  for (const phase of ['idle', 'practice', 'play', 'result']) {
    const harness = makeHarness();
    if (phase !== 'idle') harness.game.press(0);
    if (phase === 'play') moveTo(harness, 12);
    if (phase === 'result') moveTo(harness, 48);
    assert.equal(phaseOf(harness), phase);

    harness.game.reset();
    assert.equal(phaseOf(harness), 'idle');
    assert.equal(harness.calls.stopAll, 1);
    const countAfterReset = harness.events.length;
    harness.time.value += 100;
    harness.game.tick();
    assert.equal(harness.events.length, countAfterReset);
  }
});

test('a ten-second freeze skips expired trials and starts no more than one new trial sound', () => {
  const harness = makeHarness(19);
  harness.game.press(0);
  moveTo(harness, 12);
  const priorSteps = harness.calls.steps.length;

  moveTo(harness, 22);

  assert.equal(harness.calls.steps.length - priorSteps, 1);
  const verdicts = harness.events.filter((event) => event.type === 'verdict');
  assert.equal(verdicts.length, 2);
  assert.ok(verdicts.every((event) => event.verdict === 'missed'));
  assert.equal(harness.events.filter((event) => event.type === 'waiting').length, 2);
});

test('500 consecutive rounds start with a clean score and eventually return to idle', () => {
  const harness = makeHarness(100);
  let random = 0x12345678;
  const randomSide = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random % 3;
  };

  for (let roundNumber = 0; roundNumber < 500; roundNumber += 1) {
    const seed = 100 + roundNumber;
    const round = makeRound(seed);
    const startTime = roundNumber * 60;

    harness.time.value = startTime;
    harness.game.press(0);
    moveTo(harness, startTime + 12);
    harness.game.press(round.trials[0].side);
    const firstVerdict = harness.events.filter((event) => event.type === 'verdict').at(-1);
    assert.equal(firstVerdict.score, 150);

    for (let i = 1; i < round.trials.length; i += 1) {
      const trial = round.trials[i];
      moveTo(harness, startTime + trial.at);
      harness.game.press(randomSide());
    }
    moveTo(harness, startTime + 60);
    assert.equal(phaseOf(harness), 'idle');
  }
});

test('result presses are ignored for three seconds and accepted at the boundary', () => {
  const harness = makeHarness(4);
  harness.game.press(0);
  moveTo(harness, 48);

  harness.time.value = 50.999;
  harness.game.press(1);
  assert.equal(phaseOf(harness), 'result');

  harness.time.value = 51;
  harness.game.press(1);
  assert.equal(phaseOf(harness), 'practice');
});

test('result voice names the blind side at 51.6 seconds and says over at 55.5 seconds', () => {
  const harness = makeHarness(31);
  const round = makeRound(31);
  harness.game.press(0);

  for (const trial of round.trials) {
    moveTo(harness, trial.at + trial.side * 0.25);
    harness.game.press(trial.side);
  }
  moveTo(harness, 48);

  const result = harness.events.find((event) => event.type === 'result');
  assert.equal(result.blind, 2);
  assert.equal(harness.spoken.filter((name) => name.startsWith('sneak')).length, 0);
  moveTo(harness, 51.59);
  assert.equal(harness.spoken.filter((name) => name.startsWith('sneak')).length, 0);
  moveTo(harness, 51.6);
  assert.deepEqual(harness.spoken.filter((name) => name.startsWith('sneak')), ['sneak2']);
  moveTo(harness, 55.49);
  assert.notEqual(harness.spoken.at(-1), 'over');
  moveTo(harness, 55.5);
  assert.equal(harness.spoken.at(-1), 'over');
});

test('restarting at 52 seconds leaves no late result voice', () => {
  const harness = makeHarness(31);
  const round = makeRound(31);
  harness.game.press(0);

  for (const trial of round.trials) {
    moveTo(harness, trial.at + trial.side * 0.25);
    harness.game.press(trial.side);
  }
  moveTo(harness, 48);
  moveTo(harness, 51.6);
  assert.deepEqual(harness.spoken.filter((name) => name.startsWith('sneak')), ['sneak2']);

  harness.time.value = 52;
  harness.game.press(0);
  assert.equal(phaseOf(harness), 'practice');
  assert.equal(harness.spoken.at(-1), 'how');
  moveTo(harness, 55.5);
  assert.equal(harness.spoken.includes('over'), false);
  assert.deepEqual(harness.spoken.filter((name) => name.startsWith('sneak')), ['sneak2']);
});

test('all spoken names in 50 rounds match clips present in voice', () => {
  const harness = makeHarness(1000);
  const voiceNames = new Set(
    readdirSync(new URL('../voice/', import.meta.url)).map((file) => file.replace(/\.[^.]+$/, '')),
  );
  let random = 0x12345678;
  const randomSide = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random % 3;
  };

  for (let round = 0; round < 50; round += 1) {
    const startTime = round * 60;
    harness.time.value = startTime;
    harness.game.press(0);
    for (let practice = 0; practice < 3; practice += 1) {
      moveTo(harness, startTime + 2.3 + practice * 3);
      moveTo(harness, startTime + 3 + practice * 3);
      harness.game.press(randomSide());
    }
    moveTo(harness, startTime + 10.3);
    for (const trial of makeRound(1000 + round).trials) {
      moveTo(harness, startTime + trial.at);
      harness.game.press(randomSide());
    }
    moveTo(harness, startTime + 48);
    moveTo(harness, startTime + 52);
    moveTo(harness, startTime + 60);
  }

  assert.equal(harness.spoken.filter((name) => name.startsWith('stopped')).length, 50);
  assert.ok(harness.spoken.every((name) => voiceNames.has(name)));
});

test('practice and trial sounds are scheduled 150 ms ahead of their exact start', () => {
  const harness = makeHarness(17);
  harness.game.press(0);

  for (let time = 0.016; time < 48; time += 0.016) moveTo(harness, time);

  assert.ok(harness.calls.steps.length > 3);
  assert.ok(harness.calls.steps.every(([, , when], index) => when > harness.calls.stepTimes[index]));
  assert.equal(harness.calls.steps[0][2], 3);
  assert.equal(harness.calls.steps[3][2], 12);
});

test('trial presses before the exact start are ignored after its sound is scheduled', () => {
  const harness = makeHarness(23);
  const round = makeRound(23);
  beginPlay(harness);
  harness.game.press(round.trials[0].side);

  moveTo(harness, round.trials[1].at - 0.15);
  harness.time.value = round.trials[1].at - 0.01;
  harness.game.press(round.trials[1].side);

  assert.equal(harness.events.filter((event) => event.type === 'verdict').length, 1);
  harness.time.value = round.trials[1].at;
  harness.game.press(round.trials[1].side);
  assert.equal(harness.events.filter((event) => event.type === 'verdict').length, 2);
});

test('a 20-second freeze emits every missed verdict but plays at most one verdict sound', () => {
  const harness = makeHarness(29);
  harness.game.press(0);
  moveTo(harness, 12);
  moveTo(harness, 32);

  const verdicts = harness.events.filter((event) => event.type === 'verdict');
  assert.equal(verdicts.length, 5);
  assert.ok(verdicts.every((event) => event.verdict === 'missed'));
  assert.equal(harness.calls.verdict.length, 1);
});

test('practice ignores presses before sound onset and accepts only one answer per sound', () => {
  const harness = makeHarness(31);
  harness.game.press(0);

  harness.game.press(0);
  assert.deepEqual(harness.spoken, ['how']);
  moveTo(harness, 2.85);
  harness.time.value = 2.9;
  harness.game.press(0);
  assert.deepEqual(harness.spoken, ['how', 'left']);

  harness.time.value = 3;
  harness.game.press(1);
  assert.equal(harness.spoken.at(-1), 'again');
  harness.game.press(0);
  assert.equal(harness.spoken.at(-1), 'again');

  moveTo(harness, 5.85);
  harness.time.value = 6;
  harness.game.press(1);
  assert.equal(harness.spoken.at(-1), 'yes');
  harness.game.press(2);
  assert.equal(harness.spoken.at(-1), 'yes');
});