import { openScores } from './scores.js';

const SIDES = [0, 1, 2];
const SIDE_NAMES = ['LEFT', 'AHEAD', 'RIGHT'];
const EMPTY_MARKS = () => Array(9).fill('empty');
const VERDICT_WORDS = {
  hit: 'BLOCKED',
  wrong: 'WRONG SIDE',
  missed: 'TOO LATE',
};
const EMPTY_DRAW_STATE = Object.freeze({
  waitingStartedAt: 0,
  verdictStartedAt: 0,
  resultStartedAt: 0,
  reducedMotion: false,
});

function initialView(leaderboard = [], today = { players: 0, came: [0, 0, 0], stopped: [0, 0, 0] }) {
  return {
    screen: 'idle',
    message: 'Lights Out',
    score: 0,
    streak: 0,
    marks: EMPTY_MARKS(),
    trial: 0,
    word: '',
    verdict: null,
    shieldSide: null,
    figureSide: null,
    hits: 0,
    place: null,
    leaderboard,
    today,
  };
}

export function blindSpotLine(today) {
  if (!today || !Number.isInteger(today.players) || today.players < 5) return null;
  let blind = -1;
  let lowestRate = Infinity;
  for (const side of SIDES) {
    const came = today.came?.[side];
    const stopped = today.stopped?.[side];
    if (!Number.isInteger(came) || came <= 0 || !Number.isInteger(stopped) || stopped < 0 || stopped > came) continue;
    const rate = stopped / came;
    if (rate < lowestRate) {
      blind = side;
      lowestRate = rate;
    }
  }
  if (blind < 0) return null;
  const gotPast = Math.round(100 * (1 - lowestRate));
  return [
    `TODAY'S BLIND SPOT: ${SIDE_NAMES[blind]}`,
    `${gotPast}% got past ${today.players} players`,
  ];
}

function scoreMark(verdict) {
  if (verdict === 'hit') return 'tick';
  if (verdict === 'wrong') return 'cross';
  return 'dash';
}

export function shieldAngle(side) {
  return (side - 1) * Math.PI / 3;
}

export function next(view, event) {
  const current = view ?? initialView();
  if (!event || typeof event !== 'object') return current;

  if (event.type === 'phase' && event.phase === 'idle') {
    return initialView(current.leaderboard ?? [], current.today);
  }

  if (event.type === 'phase' && event.phase === 'practice') {
    return { ...initialView(current.leaderboard ?? [], current.today), screen: 'practice', message: 'Get ready' };
  }

  if (event.type === 'waiting') {
    return {
      ...current,
      screen: 'waiting',
      message: 'Listening…',
      trial: event.trial ?? current.trial,
      word: '',
      verdict: null,
      shieldSide: null,
      figureSide: null,
    };
  }

  if (event.type === 'verdict') {
    const marks = (current.marks ?? EMPTY_MARKS()).slice();
    const index = Number.isInteger(event.trial) ? event.trial - 1 : -1;
    if (index >= 0 && index < marks.length) marks[index] = scoreMark(event.verdict);
    const shieldSide = event.verdict === 'hit'
      ? event.wanted
      : event.verdict === 'wrong' ? event.side : null;

    return {
      ...current,
      screen: 'verdict',
      message: VERDICT_WORDS[event.verdict] ?? '',
      word: VERDICT_WORDS[event.verdict] ?? '',
      verdict: event.verdict,
      trial: event.trial ?? current.trial,
      marks,
      scoreFrom: current.score ?? 0,
      score: Number.isFinite(event.score) ? event.score : current.score ?? 0,
      streak: Number.isFinite(event.streak) ? event.streak : current.streak ?? 0,
      shieldSide: SIDES.includes(shieldSide) ? shieldSide : null,
      figureSide: SIDES.includes(event.wanted) ? event.wanted : null,
    };
  }

  if (event.type === 'verdict-end' && current.screen === 'verdict') {
    return {
      ...current,
      screen: 'waiting',
      message: 'Listening…',
      word: '',
      verdict: null,
      shieldSide: null,
      figureSide: null,
    };
  }

  if (event.type === 'result') {
    const entry = event.entry ?? {
      score: Number.isFinite(event.score) ? event.score : current.score ?? 0,
      hits: Number.isFinite(event.hits) ? event.hits : 0,
    };
    const authoritativeBoard = Array.isArray(event.leaderboard);
    const leaderboard = authoritativeBoard
      ? event.leaderboard
      : [...(current.leaderboard ?? []), entry].sort((a, b) => b.score - a.score).slice(0, 10);
    const rank = leaderboard.indexOf(entry);

    return {
      ...current,
      screen: 'result',
      message: `${entry.hits} of 9 stopped`,
      scoreFrom: 0,
      score: entry.score,
      hits: entry.hits,
      sides: event.sides ?? [],
      blind: SIDES.includes(event.blind) ? event.blind : null,
      place: event.place !== undefined ? event.place : rank >= 0 && rank < 10 ? rank + 1 : null,
      entry: event.entry ?? null,
      leaderboard,
      today: event.today ?? current.today,
    };
  }

  return current;
}

const canvas = typeof document === 'undefined' ? null : document.querySelector('#crowd');

if (canvas) {
  const context = canvas.getContext('2d');
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('lights-out');
  const VERDICT_MS = 1600;
  const IDLE_MS = 90000;
  const SCORE_STORAGE_KEY = 'lights-out-scores';
  const SIDES_STORAGE_KEY = 'lights-out-sides';
  const drawState = {
    waitingStartedAt: 0,
    verdictStartedAt: 0,
    resultStartedAt: 0,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  let storage = null;
  try { storage = window.localStorage; } catch {}
  let scores = openScores(storage, () => new Date());
  let view = initialView(scores.top(), scores.sidesToday());
  let verdictTimer = null;
  let idleTimer = null;
  let frameId = null;

  function fitCanvas() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    paint();
  }

  function setView(event) {
    view = next(view, event);
    if (event.type === 'verdict') drawState.verdictStartedAt = performance.now();
    if (event.type === 'waiting') drawState.waitingStartedAt = performance.now();
    if (event.type === 'result') drawState.resultStartedAt = performance.now();
    if (event.type === 'phase' && event.phase === 'idle') {
      drawState.verdictStartedAt = 0;
      drawState.waitingStartedAt = 0;
      drawState.resultStartedAt = 0;
    }
    paint();
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== SCORE_STORAGE_KEY && event.key !== SIDES_STORAGE_KEY) return;
    scores = openScores(storage, () => new Date());
    view = { ...view, leaderboard: scores.top(), today: scores.sidesToday() };
    paint();
  });

  function clearTimer(timer) {
    if (timer !== null) clearTimeout(timer);
  }

  function handleMessage(event) {
    const data = event.data;
    if (!data || !['phase', 'practice', 'waiting', 'verdict', 'result'].includes(data.type)) return;

    clearTimer(verdictTimer);
    verdictTimer = null;
    clearTimer(idleTimer);
    idleTimer = null;

    if (data.type === 'verdict') {
      verdictTimer = setTimeout(() => {
        verdictTimer = null;
        setView({ type: 'verdict-end' });
      }, VERDICT_MS);
    }

    setView(data);
    if (view.screen !== 'idle') {
      idleTimer = setTimeout(() => {
        idleTimer = null;
        clearTimer(verdictTimer);
        verdictTimer = null;
        setView({ type: 'phase', phase: 'idle' });
      }, IDLE_MS);
    }
  }

  function paint() {
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
    draw(context, view, performance.now(), drawState);
    if (shouldAnimate(performance.now())) frameId = requestAnimationFrame(paint);
  }

  function shouldAnimate(now) {
    if (drawState.reducedMotion) return false;
    if (view.screen === 'idle') return true;
    if (view.screen === 'waiting') return now - drawState.waitingStartedAt < 2200;
    if (view.screen === 'verdict') return now - drawState.verdictStartedAt < VERDICT_MS;
    if (view.screen === 'result') return now - drawState.resultStartedAt < 1050;
    return false;
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  function onKeydown(event) {
    if (event.key.toLowerCase() !== 'f' || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    toggleFullscreen();
  }

  channel?.addEventListener('message', handleMessage);
  window.addEventListener('resize', fitCanvas);
  window.addEventListener('keydown', onKeydown);
  fitCanvas();
}

export function draw(ctx, view, now, state = EMPTY_DRAW_STATE) {
  const { reducedMotion } = state;
  const width = 1280;
  const height = 720;
  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, '#070d16');
  background.addColorStop(0.57, '#0b1118');
  background.addColorStop(1, '#111920');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(86, 122, 139, 0.06)';
  ctx.fillRect(0, 170, width, 1);
  if (view.screen !== 'idle' && view.screen !== 'result') {
    drawPaths(ctx, view.screen === 'verdict' ? view.figureSide : null);
  }
  if (!['idle', 'result', 'verdict'].includes(view.screen)) drawPlayer(ctx, 640, 574, 2);

  if (view.screen === 'idle') {
    drawIdle(ctx, view, now, reducedMotion);
    drawFullscreenHint(ctx);
    return;
  }

  drawHud(ctx, view, now, state);
  if (view.screen === 'practice') {
    drawCenteredText(ctx, 'Get ready', 340, 64, '#f2f6f7');
  } else if (view.screen === 'waiting') {
    drawRing(ctx, now, state);
    drawCenteredText(ctx, 'Listening…', 330, 68, '#f2f6f7');
  } else if (view.screen === 'verdict') {
    drawVerdict(ctx, view, now, state);
    drawPlayer(ctx, 640, 574, 2);
  } else if (view.screen === 'result') {
    drawResult(ctx, view);
  }
}

function drawPaths(ctx, highlightSide) {
  for (const side of SIDES) {
    ctx.save();
    ctx.beginPath();
    tracePath(ctx, side);
    ctx.lineWidth = highlightSide === side ? 12 : 7;
    ctx.strokeStyle = highlightSide === side ? 'rgba(119, 222, 245, 0.9)' : 'rgba(111, 143, 154, 0.24)';
    ctx.lineCap = 'round';
    ctx.shadowColor = highlightSide === side ? '#52d5ef' : 'transparent';
    ctx.shadowBlur = highlightSide === side ? 18 : 0;
    ctx.stroke();
    ctx.restore();
  }
}

function tracePath(ctx, side) {
  const starts = [[220, 230], [640, 210], [1060, 230]];
  const ends = [[548, 520], [640, 520], [732, 520]];
  const controls = [
    [[250, 330], [400, 440]],
    [[640, 320], [640, 435]],
    [[1030, 330], [880, 440]],
  ];
  ctx.moveTo(...starts[side]);
  ctx.bezierCurveTo(...controls[side][0], ...controls[side][1], ...ends[side]);
}

function pathPoint(side, t) {
  const starts = [[220, 230], [640, 210], [1060, 230]];
  const ends = [[548, 520], [640, 520], [732, 520]];
  const controls = [
    [[250, 330], [400, 440]],
    [[640, 320], [640, 435]],
    [[1030, 330], [880, 440]],
  ];
  const u = 1 - t;
  return [
    u ** 3 * starts[side][0] + 3 * u ** 2 * t * controls[side][0][0] + 3 * u * t ** 2 * controls[side][1][0] + t ** 3 * ends[side][0],
    u ** 3 * starts[side][1] + 3 * u ** 2 * t * controls[side][0][1] + 3 * u * t ** 2 * controls[side][1][1] + t ** 3 * ends[side][1],
  ];
}

function drawPlayer(ctx, x, y, scale = 2) {
  ctx.save();
  if (scale > 1) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.ellipse(x, y + 128, 82, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (scale > 1) {
    const light = ctx.createRadialGradient(0, -135, 8, 0, -45, 205);
    light.addColorStop(0, 'rgba(231, 251, 255, 0.24)');
    light.addColorStop(0.42, 'rgba(121, 205, 221, 0.09)');
    light.addColorStop(1, 'rgba(121, 205, 221, 0)');
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(0, -36, 155, 190, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#d7e1e4';
  ctx.strokeStyle = '#d7e1e4';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(0, -49, 18, 21, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -54, 25, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.fillStyle = '#41d4ee';
  ctx.beginPath();
  ctx.roundRect(-31, -62, 11, 24, 5);
  ctx.roundRect(20, -62, 11, 24, 5);
  ctx.fill();
  ctx.fillStyle = '#c9d6d9';
  ctx.beginPath();
  ctx.moveTo(-26, -20);
  ctx.lineTo(26, -20);
  ctx.lineTo(34, 20);
  ctx.lineTo(22, 23);
  ctx.lineTo(16, 3);
  ctx.lineTo(13, 36);
  ctx.lineTo(26, 63);
  ctx.lineTo(8, 67);
  ctx.lineTo(0, 44);
  ctx.lineTo(-8, 67);
  ctx.lineTo(-27, 63);
  ctx.lineTo(-13, 36);
  ctx.lineTo(-16, 3);
  ctx.lineTo(-23, 23);
  ctx.lineTo(-35, 20);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFigure(ctx, x, y, progress) {
  const scale = 1.85 + progress * 1.35;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.shadowColor = '#fff46b';
  ctx.shadowBlur = 30;
  ctx.fillStyle = '#fff36b';
  ctx.beginPath();
  ctx.arc(0, -22, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-13, -7);
  ctx.lineTo(13, -7);
  ctx.lineTo(17, 18);
  ctx.lineTo(9, 20);
  ctx.lineTo(8, 3);
  ctx.lineTo(4, 25);
  ctx.lineTo(13, 42);
  ctx.lineTo(2, 45);
  ctx.lineTo(-2, 30);
  ctx.lineTo(-8, 45);
  ctx.lineTo(-18, 41);
  ctx.lineTo(-8, 24);
  ctx.lineTo(-9, 3);
  ctx.lineTo(-13, 19);
  ctx.lineTo(-21, 17);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawWalkerShadow(ctx, x, y, progress) {
  const scale = 1.85 + progress * 1.35;
  const startX = x;
  const startY = y + 30 * scale;
  const endX = 640;
  const endY = 574;
  const dx = endX - startX;
  const dy = endY - startY;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;

  ctx.save();
  ctx.translate((startX + endX) / 2, (startY + endY) / 2);
  ctx.rotate(Math.atan2(dy, dx));
  const shadow = ctx.createLinearGradient(-length / 2, 0, length / 2, 0);
  shadow.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0.04)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(0, 0, length / 2, 11 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFootprints(ctx, side, progress) {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 244, 126, 0.88)';
  ctx.shadowColor = '#fff36b';
  ctx.shadowBlur = 12;
  for (let t = 0.1; t < progress; t += 0.11) {
    const [x, y] = pathPoint(side, t);
    const [nextX, nextY] = pathPoint(side, Math.min(1, t + 0.01));
    const size = 0.85 + t * 0.65;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(nextY - y, nextX - x));
    ctx.scale(size, size);
    ctx.beginPath();
    ctx.ellipse(-5, -7, 4, 8, -0.2, 0, Math.PI * 2);
    ctx.ellipse(5, 7, 4, 8, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawShield(ctx, side) {
  const angle = shieldAngle(side) - Math.PI / 2;
  const halfWidth = Math.PI / 6;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.shadowColor = '#5ce7f1';
  ctx.shadowBlur = 42;
  ctx.strokeStyle = '#7cf4f2';
  ctx.lineWidth = 30;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(640, 574, 142, angle - halfWidth, angle + halfWidth);
  ctx.stroke();
  ctx.restore();
}

function drawShieldBurst(ctx, side, progress) {
  const strength = Math.max(0, 1 - progress / 0.22);
  if (!strength) return;
  const center = shieldAngle(side) - Math.PI / 2;
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.strokeStyle = '#e8ffff';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (let index = -3; index <= 3; index += 1) {
    const angle = center + index * 0.18;
    const inner = 153;
    const outer = inner + 21 * strength;
    ctx.beginPath();
    ctx.moveTo(640 + Math.cos(angle) * inner, 574 + Math.sin(angle) * inner);
    ctx.lineTo(640 + Math.cos(angle) * outer, 574 + Math.sin(angle) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function walkerOutsideShield(side, progress) {
  const [x, y] = pathPoint(side, progress);
  const scale = 1.85 + progress * 1.35;
  const margin = 12;
  const left = x - 21 * scale - margin;
  const right = x + 17 * scale + margin;
  const top = y - 34 * scale - margin;
  const bottom = y + 45 * scale + margin;
  const nearestX = Math.max(left, Math.min(640, right));
  const nearestY = Math.max(top, Math.min(574, bottom));
  const headNearestY = Math.max(top, Math.min(466, bottom));
  return Math.hypot(640 - nearestX, 574 - nearestY) > 157
    && Math.hypot(640 - nearestX, 466 - headNearestY) > 59;
}

function shieldStopProgress(side) {
  for (let step = 1; step <= 100; step += 1) {
    const progress = step / 100;
    if (!walkerOutsideShield(side, progress)) return (step - 1) / 100;
  }
  return 1;
}

function drawRing(ctx, now, state) {
  const progress = state.reducedMotion ? 1 : Math.min(1, Math.max(0, (now - state.waitingStartedAt) / 2200));
  const radius = 145 - 82 * progress;
  ctx.save();
  ctx.beginPath();
  ctx.arc(640, 529, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(103, 226, 238, 0.88)';
  ctx.lineWidth = 5;
  ctx.shadowColor = '#55dce9';
  ctx.shadowBlur = 15;
  ctx.stroke();
  ctx.restore();
}

function drawHud(ctx, view, now, state) {
  const scoreProgress = view.screen === 'result'
    ? state.reducedMotion ? 1 : Math.min(1, Math.max(0, (now - state.resultStartedAt) / 950))
    : 1;
  const displayScore = Math.round((view.scoreFrom ?? view.score ?? 0)
    + ((view.score ?? 0) - (view.scoreFrom ?? view.score ?? 0)) * scoreProgress);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fa3ad';
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.fillText('SCORE', 62, 46);
  ctx.fillStyle = '#f4f8fa';
  ctx.font = '800 72px system-ui, sans-serif';
  ctx.fillText(String(displayScore), 60, 120);

  ctx.textAlign = 'right';
  if ((view.streak ?? 0) >= 3) {
    ctx.fillStyle = '#8fa3ad';
    ctx.font = '700 19px system-ui, sans-serif';
    ctx.fillText('STREAK', 1218, 46);
    ctx.fillStyle = '#f4f8fa';
    ctx.font = '800 72px system-ui, sans-serif';
    ctx.fillText(String(view.streak), 1218, 120);
  }
  drawMarks(ctx, view.marks ?? EMPTY_MARKS());
}

function drawMarks(ctx, marks) {
  const size = 39;
  const gap = 12;
  const total = size * 9 + gap * 8;
  const start = (1280 - total) / 2;
  for (let index = 0; index < 9; index += 1) {
    const x = start + index * (size + gap);
    const mark = marks[index];
    ctx.fillStyle = '#111c25';
    ctx.strokeStyle = mark === 'tick' ? '#78edb4' : mark === 'cross' ? '#ff7d76' : mark === 'dash' ? '#aab6bd' : '#35444e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, 58, size, size, 10);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = mark === 'tick' ? '#78edb4' : mark === 'cross' ? '#ff7d76' : '#aab6bd';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (mark === 'tick') {
      ctx.moveTo(x + 9, 78);
      ctx.lineTo(x + 16, 85);
      ctx.lineTo(x + 30, 68);
    } else if (mark === 'cross') {
      ctx.moveTo(x + 11, 69);
      ctx.lineTo(x + 28, 86);
      ctx.moveTo(x + 28, 69);
      ctx.lineTo(x + 11, 86);
    } else if (mark === 'dash') {
      ctx.moveTo(x + 11, 78);
      ctx.lineTo(x + 28, 78);
    }
    ctx.stroke();
  }
}

function drawVerdict(ctx, view, now, state) {
  const raw = state.reducedMotion ? 1 : Math.min(1, Math.max(0, (now - state.verdictStartedAt) / 1500));
  const hit = view.verdict === 'hit';
  const stopProgress = view.figureSide === null ? 1 : shieldStopProgress(view.figureSide);
  const progress = hit ? Math.min(raw, stopProgress) : raw;
  if (view.figureSide !== null) {
    drawWalkerShadow(ctx, ...pathPoint(view.figureSide, progress), progress);
    drawFootprints(ctx, view.figureSide, progress);
    drawFigure(ctx, ...pathPoint(view.figureSide, progress), progress);
  }
  if (view.shieldSide !== null) drawShield(ctx, view.shieldSide);
  if (hit && view.shieldSide !== null) drawShieldBurst(ctx, view.shieldSide, raw);
  drawCenteredText(ctx, view.word, 165, 56, view.verdict === 'hit' ? '#8df4bf' : view.verdict === 'wrong' ? '#ff9b8e' : '#f1f3f4');
}

function drawResult(ctx, view) {
  const directions = ['the left', 'straight ahead', 'the right'];
  const sentence = SIDES.includes(view.blind)
    ? `The safest way to sneak up on you: from ${directions[view.blind]}.`
    : view.hits === 9 ? 'Nobody is sneaking up on you today.' : '';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4f8fa';
  ctx.font = '800 64px system-ui, sans-serif';
  ctx.fillText(`${view.hits ?? 0} of 9 stopped`, 640, 170);
  if (sentence) {
    ctx.fillStyle = '#f4f8fa';
    ctx.font = '750 40px system-ui, sans-serif';
    ctx.fillText(sentence, 640, 235, 1200);
  }

  const centers = [240, 640, 1040];
  for (const [side, center] of centers.entries()) {
    const stats = view.sides?.[side] ?? { came: 0, stopped: 0, average: null };
    const blind = side === view.blind;
    ctx.fillStyle = blind ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.025)';
    ctx.fillRect(center - 170, 285, 340, 220);
    ctx.strokeStyle = blind ? '#fff' : 'rgba(180, 200, 208, 0.28)';
    ctx.lineWidth = blind ? 5 : 1;
    ctx.strokeRect(center - 170, 285, 340, 220);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#70e3f0';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(['LEFT', 'AHEAD', 'RIGHT'][side], center, 335);
    ctx.fillStyle = '#f4f8fa';
    ctx.font = '750 64px system-ui, sans-serif';
    ctx.fillText(`${stats.stopped} of ${stats.came}`, center, 410);
    if (Number.isFinite(stats.average)) {
      ctx.fillStyle = '#b7c8ce';
      ctx.font = '650 26px system-ui, sans-serif';
      ctx.fillText(`${stats.average.toFixed(2)} s`, center, 458);
    }
    if (blind) {
      ctx.fillStyle = '#fff';
      ctx.font = '800 26px system-ui, sans-serif';
      ctx.fillText('BLIND SPOT', center, 493);
    }
  }

  ctx.fillStyle = '#70e3f0';
  ctx.font = '700 32px system-ui, sans-serif';
  if (view.entry && view.place !== null) ctx.fillText(`${view.entry.name} · TODAY'S TOP TEN #${view.place}`, 640, 580, 1120);
  else if (view.entry) ctx.fillText(`${view.entry.name} · OUTSIDE TODAY'S TOP TEN`, 640, 580, 1120);
}

function drawIdle(ctx, view, now, reducedMotion) {
  const shimmer = reducedMotion ? 0 : (Math.sin(now / 4300) + 1) / 2;
  ctx.textAlign = 'left';
  ctx.shadowColor = `rgba(82, 214, 235, ${0.12 + shimmer * 0.13})`;
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#eef5f6';
  ctx.font = '900 76px system-ui, sans-serif';
  ctx.fillText('LIGHTS OUT', 72, 320);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#a9bdc4';
  ctx.font = '600 32px system-ui, sans-serif';
  ctx.fillText('Can you find them in the dark?', 76, 372);
  const blindSpot = blindSpotLine(view.today);
  if (blindSpot) {
    ctx.fillStyle = '#70e3f0';
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.fillText(blindSpot[0], 76, 430, 574);
    ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillText(blindSpot[1], 76, 474, 574);
  }
  ctx.fillStyle = '#70e3f0';
  ctx.font = '800 21px system-ui, sans-serif';
  ctx.fillText("TODAY'S TOP TEN", 690, 100);
  drawLeaderboard(ctx, view.leaderboard, 145, 43);
}

function drawLeaderboard(ctx, entries = [], y, rowHeight) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#82959d';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('PLACE', 690, y);
  ctx.fillText('NAME', 780, y);
  ctx.textAlign = 'right';
  ctx.fillText('SCORE', 1210, y);
  if (!entries.length) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#82959d';
    ctx.font = '650 21px system-ui, sans-serif';
    ctx.fillText('No scores yet', 780, y + 48);
    return;
  }
  for (let index = 0; index < Math.min(entries.length, 10); index += 1) {
    const rowY = y + 34 + index * rowHeight;
    ctx.fillStyle = index === 0 ? '#f4f5c2' : '#d4dfe2';
    ctx.textAlign = 'left';
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillText(String(index + 1).padStart(2, '0'), 690, rowY);
    ctx.font = '650 21px system-ui, sans-serif';
    ctx.fillText(entries[index].name, 780, rowY, 395);
    ctx.textAlign = 'right';
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillText(String(entries[index].score), 1210, rowY);
  }
}

function drawCenteredText(ctx, text, y, size, color) {
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.font = `900 ${size}px system-ui, sans-serif`;
  ctx.shadowColor = color;
  ctx.shadowBlur = 15;
  ctx.fillText(text, 640, y);
  ctx.shadowBlur = 0;
}

function drawFullscreenHint(ctx) {
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(191, 207, 212, 0.72)';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('F  ·  FULL SCREEN', 24, 674);
}