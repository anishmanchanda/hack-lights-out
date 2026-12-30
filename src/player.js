import { createGame } from './game.js';
import { makeSound } from './sound.js';
import { openScores } from './scores.js';

const buttons = [...document.querySelectorAll('.choice')];
const intro = document.querySelector('#intro');
const resultPanel = document.querySelector('#result');
const resultHeading = document.querySelector('#result-heading');
const scoreLabel = document.querySelector('#score');
const blindMessage = document.querySelector('#blind-message');
const sideStats = [...document.querySelectorAll('.side-stat')];
const resultPlace = document.querySelector('#result-place');
const announcements = document.querySelector('#announcements');
const voiceNames = [
  'again', 'ahead', 'best', 'check-left', 'check-right', 'faster', 'how', 'left', 'over', 'real',
  'right', 'sneak0', 'sneak1', 'sneak2', 'start', 'stopped0', 'stopped1', 'stopped2', 'stopped3', 'stopped4', 'stopped5',
  'stopped6', 'stopped7', 'stopped8', 'stopped9', 'yes',
];

const SCORE_STORAGE_KEY = 'lights-out-scores';
const SIDES_STORAGE_KEY = 'lights-out-sides';
const VOLUME_STORAGE_KEY = 'lights-out-volume';
const DEFAULT_VOLUME = 1;
let storage = null;
try { storage = window.localStorage; } catch {}
let scores = openScores(storage, () => new Date());
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('lights-out');
const heldKeys = new Set();
const heldGamepadButtons = new Set();
let audioContext = null;
let soundEngine = null;
let voiceBuffers = null;
let voiceSource = null;
let voiceVersion = 0;
let flashTimer = null;
let bestTimer = null;
let frameId = null;

function readVolume() {
  try {
    const saved = storage?.getItem(VOLUME_STORAGE_KEY);
    if (saved === null || saved === undefined) return DEFAULT_VOLUME;
    const volume = Number(saved);
    return Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function stopVoice() {
  voiceVersion += 1;
  if (!voiceSource) return;
  try { voiceSource.stop(); } catch {}
  try { voiceSource.disconnect(); } catch {}
  voiceSource = null;
}

function startAudio() {
  if (audioContext) {
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    return;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  audioContext = new AudioContextClass();
  soundEngine = makeSound(audioContext);
  soundEngine.setVolume(readVolume());
  if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  voiceBuffers = new Map(voiceNames.map((name) => [
    name,
    fetch(new URL(`../voice/${name}.m4a`, import.meta.url))
      .then((response) => {
        if (!response.ok) throw new Error('Voice clip unavailable');
        return response.arrayBuffer();
      })
      .then((data) => audioContext.decodeAudioData(data))
      .catch(() => null),
  ]));
}

function say(name) {
  stopVoice();
  if (!audioContext || !voiceBuffers?.has(name)) return;

  const version = voiceVersion;
  voiceBuffers.get(name).then((buffer) => {
    if (!buffer || version !== voiceVersion || !audioContext) return;
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(soundEngine.outputGain);
    source.onended = () => {
      if (voiceSource === source) voiceSource = null;
    };
    voiceSource = source;
    source.start();
  });
}

function stopAllSound() {
  stopVoice();
  soundEngine?.stopAll();
}

const sound = {
  steps: (...args) => soundEngine?.steps(...args),
  verdict: (...args) => soundEngine?.verdict(...args),
  tick: (...args) => soundEngine?.tick(...args),
  stopAll: stopAllSound,
};

function clearFlash() {
  if (flashTimer !== null) window.clearTimeout(flashTimer);
  flashTimer = null;
  for (const button of buttons) {
    button.classList.remove('hit', 'wrong');
    button.querySelector('.feedback').textContent = '';
  }
}

function flash(side, verdict) {
  clearFlash();
  if (side === null || side === undefined) return;
  const button = buttons[side];
  button.classList.add(verdict === 'hit' ? 'hit' : 'wrong');
  button.querySelector('.feedback').textContent = verdict === 'hit' ? '✓' : '×';
  flashTimer = window.setTimeout(clearFlash, 300);
}

function resultSentence(event) {
  const directions = ['the left', 'straight ahead', 'the right'];
  if (Number.isInteger(event.blind) && directions[event.blind]) {
    return `The safest way to sneak up on you: from ${directions[event.blind]}.`;
  }
  return event.hits === 9 ? 'Nobody is sneaking up on you today.' : '';
}

function emit(event) {
  if (event.type === 'result') {
    const hadPreviousScore = scores.top().length > 0;
    scores.addSides(event.hits + event.wrong > 0 ? event.sides : []);
    event.today = scores.sidesToday();
    const result = scores.add(event.score, event.hits);
    event.entry = result.entry;
    event.place = result.place;
    event.leaderboard = scores.top();
    if (result.place === 1 && hadPreviousScore) {
      bestTimer = window.setTimeout(() => {
        bestTimer = null;
        say('best');
      }, 1800);
    }
  }
  channel?.postMessage(event);
  if (event.type === 'phase') {
    if (event.phase !== 'result' && bestTimer !== null) {
      window.clearTimeout(bestTimer);
      bestTimer = null;
    }
    const idle = event.phase === 'idle';
    intro.hidden = !idle;
    resultPanel.hidden = event.phase !== 'result';
    if (idle) {
      clearFlash();
    }
    announcements.textContent = idle ? 'Ready. Headphones on. Press any button.' : '';
  }
  if (event.type === 'verdict') flash(event.side, event.verdict);
  if (event.type === 'result') {
    resultHeading.textContent = `You stopped ${event.hits} of 9`;
    scoreLabel.textContent = String(event.score);
    const sentence = resultSentence(event);
    blindMessage.textContent = sentence;
    blindMessage.hidden = !sentence;
    sideStats.forEach((card, side) => {
      const stats = event.sides?.[side] ?? { came: 0, stopped: 0, average: null };
      card.querySelector('.side-count').textContent = `${stats.stopped} of ${stats.came}`;
      const average = card.querySelector('.side-average');
      average.hidden = !Number.isFinite(stats.average);
      average.textContent = Number.isFinite(stats.average) ? `${stats.average.toFixed(2)} s` : '';
      const isBlind = event.blind === side;
      card.classList.toggle('blind-side', isBlind);
      card.querySelector('.blind-label').hidden = !isBlind;
    });
    resultPlace.hidden = !event.entry;
    resultPlace.textContent = event.entry
      ? `On the board you are ${event.entry.name}${event.place ? `, place ${event.place} today` : ''}`
      : '';
    announcements.textContent = event.entry
      ? `On the board you are ${event.entry.name}${event.place ? `, place ${event.place} today` : ''}. Score ${event.score}.${sentence ? ` ${sentence}` : ''} Best streak ${event.best}.`
      : `You stopped ${event.hits} of 9. Score ${event.score}; no score saved.${sentence ? ` ${sentence}` : ''} Best streak ${event.best}.`;
  }
}

window.addEventListener('storage', (event) => {
  if (event.key === VOLUME_STORAGE_KEY) soundEngine?.setVolume(readVolume());
  if (event.key === SCORE_STORAGE_KEY || event.key === SIDES_STORAGE_KEY) {
    scores = openScores(storage, () => new Date());
  }
});

const game = createGame({
  clock: { now: () => audioContext?.currentTime ?? 0 },
  sound,
  say,
  seed: () => Math.floor(Math.random() * 0x100000000),
  emit,
});

window.lightsOut = { game };

function press(side) {
  startAudio();
  game.press(side);
}

for (const button of buttons) {
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    press(Number(button.dataset.side));
  });
}

const keySides = new Map([
  ['ArrowLeft', 0], ['KeyA', 0], ['Digit1', 0], ['Numpad1', 0],
  ['ArrowUp', 1], ['KeyW', 1], ['Digit2', 1], ['Numpad2', 1],
  ['ArrowRight', 2], ['KeyD', 2], ['Digit3', 2], ['Numpad3', 2],
  ['a', 0], ['A', 0], ['1', 0], ['w', 1], ['W', 1], ['2', 1],
  ['d', 2], ['D', 2], ['3', 2],
]);

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    game.reset();
    return;
  }

  const side = keySides.get(event.code) ?? keySides.get(event.key);
  const buttonSide = event.code === 'Space' || event.code === 'Enter'
    ? Number(event.target?.closest?.('.choice')?.dataset.side)
    : NaN;
  const selectedSide = side ?? (Number.isInteger(buttonSide) && buttonSide >= 0 && buttonSide <= 2 ? buttonSide : null);
  const keyId = event.code || event.key;
  if (selectedSide === null || event.repeat || heldKeys.has(keyId)) return;
  event.preventDefault();
  heldKeys.add(keyId);
  press(selectedSide);
});

window.addEventListener('keyup', (event) => heldKeys.delete(event.code || event.key));
window.addEventListener('blur', () => heldKeys.clear());

function pollGamepads() {
  if (navigator.getGamepads) {
    try {
      const down = new Set();
      const pressed = [];
      const mapping = [[14, 0, 'dpad-left'], [12, 1, 'dpad-up'], [15, 2, 'dpad-right'], [2, 0, 'x'], [3, 1, 'y'], [1, 2, 'b']];
      for (const pad of navigator.getGamepads()) {
        if (!pad) continue;
        for (const [index, side, name] of mapping) {
          if (pad.buttons[index]?.pressed) {
            const id = `${pad.index}:${name}`;
            down.add(id);
            if (!heldGamepadButtons.has(id)) pressed.push(side);
          }
        }
      }
      heldGamepadButtons.clear();
      for (const id of down) heldGamepadButtons.add(id);
      for (const side of pressed) press(side);
    } catch {}
  }
}

function frame() {
  game.tick();
  pollGamepads();
  frameId = window.requestAnimationFrame(frame);
}

frameId = window.requestAnimationFrame(frame);
const backgroundTick = window.setInterval(() => game.tick(), 250);

window.addEventListener('pagehide', () => {
  window.clearInterval(backgroundTick);
  if (frameId !== null) window.cancelAnimationFrame(frameId);
  game.reset();
  channel?.close();
}, { once: true });