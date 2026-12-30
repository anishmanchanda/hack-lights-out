import { openScores } from './scores.js';

const SCORE_STORAGE_KEY = 'lights-out-scores';
const SIDES_STORAGE_KEY = 'lights-out-sides';
const VOLUME_STORAGE_KEY = 'lights-out-volume';
const DEFAULT_VOLUME = 1;
const volume = document.querySelector('#volume');
const volumeValue = document.querySelector('#volume-value');
const scoresList = document.querySelector('#scores');
const sideTotals = document.querySelector('#side-totals');
const status = document.querySelector('#status');
let storage = null;
try { storage = window.localStorage; } catch {}
let scores = openScores(storage, () => new Date());
let audioContext = null;
let outputGain = null;
let voiceSource = null;
let voicePanner = null;
let clipVersion = 0;
const voiceBuffers = new Map();

function readVolume() {
  try {
    const saved = storage?.getItem(VOLUME_STORAGE_KEY);
    if (saved === null || saved === undefined) return DEFAULT_VOLUME;
    const value = Number(saved);
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function showVolume() {
  volume.value = String(readVolume());
  volumeValue.value = `${Math.round(Number(volume.value) * 100)}%`;
  volumeValue.textContent = volumeValue.value;
}

function showScores() {
  const entries = scores.all();
  scoresList.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No scores yet';
    scoresList.append(empty);
    return;
  }
  for (const entry of entries) {
    const row = document.createElement('li');
    row.textContent = `${entry.name} — ${entry.score} points — ${entry.hits}/9`;
    scoresList.append(row);
  }
}

function showSideTotals() {
  const totals = scores.sidesToday();
  const body = sideTotals.querySelector('tbody');
  body.replaceChildren();
  ['LEFT', 'AHEAD', 'RIGHT'].forEach((direction, side) => {
    const row = document.createElement('tr');
    const values = [
      direction,
      totals.came[side],
      totals.stopped[side],
      totals.came[side] ? `${Math.round(totals.stopped[side] / totals.came[side] * 100)}%` : '—',
      totals.players,
    ];
    values.forEach((value, index) => {
      const cell = document.createElement(index === 0 ? 'th' : 'td');
      if (index === 0) cell.scope = 'row';
      cell.textContent = String(value);
      row.append(cell);
    });
    body.append(row);
  });
}

function setVolume(value) {
  const amount = Math.max(0, Math.min(1, Number(value)));
  if (outputGain) outputGain.gain.value = amount;
  try {
    if (!storage) throw new Error('Storage unavailable');
    storage.setItem(VOLUME_STORAGE_KEY, String(amount));
    status.textContent = `Volume set to ${Math.round(amount * 100)} percent.`;
  } catch {
    status.textContent = 'Volume changed for this page, but could not be saved.';
  }
  volumeValue.value = `${Math.round(amount * 100)}%`;
  volumeValue.textContent = volumeValue.value;
}

function startAudio() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    audioContext = new AudioContextClass();
    outputGain = audioContext.createGain();
    outputGain.gain.value = readVolume();
    outputGain.connect(audioContext.destination);
  }
  if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  return true;
}

function stopVoice() {
  if (!voiceSource) return;
  try { voiceSource.stop(); } catch {}
  try { voiceSource.disconnect(); } catch {}
  try { voicePanner?.disconnect(); } catch {}
  voiceSource = null;
  voicePanner = null;
}

function loadVoice(name) {
  if (!voiceBuffers.has(name)) {
    voiceBuffers.set(name, fetch(new URL(`../voice/${name}.m4a`, import.meta.url))
      .then((response) => {
        if (!response.ok) throw new Error('Voice clip unavailable');
        return response.arrayBuffer();
      })
      .then((data) => audioContext.decodeAudioData(data))
      .catch(() => null));
  }
  return voiceBuffers.get(name);
}

async function playCheck(name, pan) {
  const version = ++clipVersion;
  stopVoice();
  if (!startAudio()) {
    status.textContent = 'Audio is not available in this browser.';
    return;
  }
  status.textContent = `Playing the ${pan < 0 ? 'left' : 'right'} ear check.`;
  const buffer = await loadVoice(name);
  if (!buffer || version !== clipVersion || !audioContext) {
    if (!buffer && version === clipVersion) status.textContent = 'The voice clip could not be loaded.';
    return;
  }

  const source = audioContext.createBufferSource();
  const panner = audioContext.createStereoPanner
    ? audioContext.createStereoPanner()
    : audioContext.createPanner();
  if ('pan' in panner) panner.pan.value = pan;
  else {
    panner.panningModel = 'equalpower';
    panner.setPosition(pan, 0, 1);
  }
  source.buffer = buffer;
  source.connect(panner);
  panner.connect(outputGain);
  source.onended = () => {
    if (voiceSource === source) {
      voiceSource = null;
      voicePanner = null;
      status.textContent = 'Sound check finished.';
    }
    try { source.disconnect(); } catch {}
    try { panner.disconnect(); } catch {}
  };
  voiceSource = source;
  voicePanner = panner;
  source.start();
}

volume.addEventListener('input', () => setVolume(volume.value));
document.querySelector('#check-left').addEventListener('click', () => playCheck('check-left', -1));
document.querySelector('#check-right').addEventListener('click', () => playCheck('check-right', 1));
document.querySelector('#clear-today').addEventListener('click', () => {
  if (!window.confirm('Clear today’s scores?')) return;
  scores.clear();
  showScores();
  showSideTotals();
  status.textContent = 'Today’s scores cleared.';
});

window.addEventListener('storage', (event) => {
  if (event.key === VOLUME_STORAGE_KEY) showVolume();
  if (event.key === SCORE_STORAGE_KEY || event.key === SIDES_STORAGE_KEY) {
    scores = openScores(storage, () => new Date());
    showScores();
    showSideTotals();
  }
});

showVolume();
showScores();
showSideTotals();