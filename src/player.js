import { createGame } from './game.js';
import { makeSound } from './sound.js';

const buttons = [...document.querySelectorAll('.choice')];
const intro = document.querySelector('#intro');
const resultPanel = document.querySelector('#result');
const resultHeading = document.querySelector('#result-heading');
const scoreLabel = document.querySelector('#score');
const announcements = document.querySelector('#announcements');
const voiceNames = [
  'again', 'ahead', 'best', 'check-left', 'check-right', 'faster', 'how', 'left', 'over', 'real',
  'right', 'start', 'stopped0', 'stopped1', 'stopped2', 'stopped3', 'stopped4', 'stopped5',
  'stopped6', 'stopped7', 'stopped8', 'stopped9', 'yes',
];

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('lights-out');
const heldKeys = new Set();
const heldGamepadButtons = new Set();
let audioContext = null;
let soundEngine = null;
let voiceBuffers = null;
let voiceSource = null;
let voiceVersion = 0;
let pendingStopped = false;
let flashTimer = null;
let announcementQueue = [];
let announcementTimer = null;
let frameId = null;

function stopVoice() {
  voiceVersion += 1;
  pendingStopped = false;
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
  if (name === 'stopped') {
    pendingStopped = true;
    return;
  }

  const clipName = pendingStopped && /^\d$/.test(name) ? `stopped${name}` : name;
  stopVoice();
  if (!audioContext || !voiceBuffers?.has(clipName)) return;

  const version = voiceVersion;
  voiceBuffers.get(clipName).then((buffer) => {
    if (!buffer || version !== voiceVersion || !audioContext) return;
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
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

function announce(message) {
  announcementQueue.push(message);
  if (announcementTimer === null) showNextAnnouncement();
}

function showNextAnnouncement() {
  const message = announcementQueue.shift();
  if (!message) {
    announcementTimer = null;
    return;
  }
  announcements.textContent = message;
  announcementTimer = window.setTimeout(showNextAnnouncement, 700);
}

function resetAnnouncements(message) {
  if (announcementTimer !== null) window.clearTimeout(announcementTimer);
  announcementTimer = null;
  announcementQueue = [];
  announcements.textContent = message;
}

function flash(side, verdict) {
  clearFlash();
  if (side === null || side === undefined) return;
  const button = buttons[side];
  button.classList.add(verdict === 'hit' ? 'hit' : 'wrong');
  button.querySelector('.feedback').textContent = verdict === 'hit' ? '✓' : '×';
  flashTimer = window.setTimeout(clearFlash, 300);
}

function describeEvent(event) {
  if (event.type === 'phase') {
    if (event.phase === 'idle') return 'Ready. Headphones on. Press any button.';
    if (event.phase === 'practice') return 'Practice begins. Listen for the footsteps, then choose where they came from.';
    if (event.phase === 'play') return 'The round begins. Listen for the footsteps, then choose where they came from.';
    if (event.phase === 'result') return 'Round complete.';
  }
  if (event.type === 'practice') return 'Practice footsteps. Listen and choose a direction.';
  if (event.type === 'waiting') return `Trial ${event.trial} of ${event.of}. Listen for the footsteps.`;
  if (event.type === 'verdict') {
    if (event.verdict === 'hit') return `Correct. Score ${event.score}.`;
    if (event.verdict === 'wrong') return `Wrong direction. Score ${event.score}.`;
    return `No answer in time. Score ${event.score}.`;
  }
  if (event.type === 'result') return `You stopped ${event.hits} of 9. Score ${event.score}. Best streak ${event.best}.`;
  return '';
}

function emit(event) {
  channel?.postMessage(event);
  if (event.type === 'phase') {
    const idle = event.phase === 'idle';
    intro.hidden = !idle;
    resultPanel.hidden = event.phase !== 'result';
    if (idle) {
      clearFlash();
      resetAnnouncements('Ready. Headphones on. Press any button.');
    }
  }
  if (event.type === 'verdict') flash(event.side, event.verdict);
  if (event.type === 'result') {
    resultHeading.textContent = `You stopped ${event.hits} of 9`;
    scoreLabel.textContent = String(event.score);
  }
  const words = describeEvent(event);
  if (words && !(event.type === 'phase' && event.phase === 'idle')) announce(words);
}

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