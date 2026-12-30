const SIDES = [0, 1, 2];
const EMPTY_MARKS = () => Array(9).fill('empty');
const VERDICT_WORDS = {
  hit: 'BLOCKED',
  wrong: 'WRONG SIDE',
  missed: 'TOO LATE',
};

function initialView(leaderboard = []) {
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
  };
}

function scoreMark(verdict) {
  if (verdict === 'hit') return 'tick';
  if (verdict === 'wrong') return 'cross';
  return 'dash';
}

export function next(view, event) {
  const current = view ?? initialView();
  if (!event || typeof event !== 'object') return current;

  if (event.type === 'phase' && event.phase === 'idle') {
    return initialView(current.leaderboard ?? []);
  }

  if (event.type === 'phase' && event.phase === 'practice') {
    return { ...initialView(current.leaderboard ?? []), screen: 'practice', message: 'Get ready' };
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
    const entry = {
      score: Number.isFinite(event.score) ? event.score : current.score ?? 0,
      hits: Number.isFinite(event.hits) ? event.hits : 0,
    };
    const leaderboard = [...(current.leaderboard ?? []), entry]
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    const rank = leaderboard.indexOf(entry);

    return {
      ...current,
      screen: 'result',
      message: `${entry.hits} of 9 stopped`,
      scoreFrom: 0,
      score: entry.score,
      hits: entry.hits,
      place: rank >= 0 && rank < 10 ? rank + 1 : null,
      leaderboard,
    };
  }

  return current;
}

const canvas = typeof document === 'undefined' ? null : document.querySelector('#crowd');

if (canvas) {
  const context = canvas.getContext('2d');
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('lights-out');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const VERDICT_MS = 1600;
  const IDLE_MS = 90000;
  const DAY_KEY = `lights-out-top-ten-${localDateKey()}`;

  let view = initialView(readLeaderboard());
  let verdictTimer = null;
  let idleTimer = null;
  let frameId = null;
  let verdictStartedAt = 0;
  let waitingStartedAt = 0;
  let resultStartedAt = 0;

  function localDateKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function readLeaderboard() {
    try {
      const saved = JSON.parse(localStorage.getItem(DAY_KEY) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => entry && Number.isFinite(entry.score) && Number.isFinite(entry.hits))
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
    } catch {
      return [];
    }
  }

  function saveLeaderboard() {
    try { localStorage.setItem(DAY_KEY, JSON.stringify(view.leaderboard)); } catch {}
  }

  function fitCanvas() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    paint();
  }

  function setView(event) {
    view = next(view, event);
    if (event.type === 'verdict') verdictStartedAt = performance.now();
    if (event.type === 'waiting') waitingStartedAt = performance.now();
    if (event.type === 'result') {
      resultStartedAt = performance.now();
      saveLeaderboard();
    }
    if (event.type === 'phase' && event.phase === 'idle') {
      verdictStartedAt = 0;
      waitingStartedAt = 0;
      resultStartedAt = 0;
    }
    paint();
  }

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
    draw(context, view, performance.now(), reducedMotion);
    if (shouldAnimate(performance.now())) frameId = requestAnimationFrame(paint);
  }

  function shouldAnimate(now) {
    if (reducedMotion) return false;
    if (view.screen === 'idle') return true;
    if (view.screen === 'waiting') return now - waitingStartedAt < 2200;
    if (view.screen === 'verdict') return now - verdictStartedAt < VERDICT_MS;
    if (view.screen === 'result') return now - resultStartedAt < 1050;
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

function draw(ctx, view, now, reducedMotion) {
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
  drawPaths(ctx, view.screen === 'verdict' ? view.figureSide : null);
  drawPlayer(ctx, 640, 574);

  if (view.screen === 'idle') {
    drawIdle(ctx, view, now, reducedMotion);
    drawFullscreenHint(ctx);
    return;
  }

  drawHud(ctx, view, now, reducedMotion);
  if (view.screen === 'practice') {
    drawCenteredText(ctx, 'Get ready', 340, 64, '#f2f6f7');
  } else if (view.screen === 'waiting') {
    drawRing(ctx, now, reducedMotion);
    drawCenteredText(ctx, 'Listening…', 330, 68, '#f2f6f7');
  } else if (view.screen === 'verdict') {
    drawVerdict(ctx, view, now, reducedMotion);
  } else if (view.screen === 'result') {
    drawResult(ctx, view, now, reducedMotion);
  }
  drawFullscreenHint(ctx);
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
  const starts = [[220, 180], [640, 145], [1060, 180]];
  const ends = [[548, 520], [640, 520], [732, 520]];
  const controls = [
    [[250, 300], [400, 440]],
    [[640, 280], [640, 435]],
    [[1030, 300], [880, 440]],
  ];
  ctx.moveTo(...starts[side]);
  ctx.bezierCurveTo(...controls[side][0], ...controls[side][1], ...ends[side]);
}

function pathPoint(side, t) {
  const starts = [[220, 180], [640, 145], [1060, 180]];
  const ends = [[548, 520], [640, 520], [732, 520]];
  const controls = [
    [[250, 300], [400, 440]],
    [[640, 280], [640, 435]],
    [[1030, 300], [880, 440]],
  ];
  const u = 1 - t;
  return [
    u ** 3 * starts[side][0] + 3 * u ** 2 * t * controls[side][0][0] + 3 * u * t ** 2 * controls[side][1][0] + t ** 3 * ends[side][0],
    u ** 3 * starts[side][1] + 3 * u ** 2 * t * controls[side][0][1] + 3 * u * t ** 2 * controls[side][1][1] + t ** 3 * ends[side][1],
  ];
}

function drawPlayer(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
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

function drawFigure(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = '#faffc4';
  ctx.shadowBlur = 26;
  ctx.fillStyle = '#fff9bd';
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

function drawShield(ctx, side, scale) {
  const [x, y] = pathPoint(side, 0.69);
  ctx.save();
  ctx.translate(x, y - 10);
  ctx.scale(scale, scale);
  ctx.shadowColor = '#5ce7f1';
  ctx.shadowBlur = 25;
  ctx.fillStyle = 'rgba(67, 220, 237, 0.26)';
  ctx.strokeStyle = '#7cf4f2';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, -35);
  ctx.lineTo(31, -22);
  ctx.lineTo(25, 10);
  ctx.lineTo(0, 34);
  ctx.lineTo(-25, 10);
  ctx.lineTo(-31, -22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawRing(ctx, now, reducedMotion) {
  const progress = reducedMotion ? 1 : Math.min(1, Math.max(0, (now - waitingStartedAt) / 2200));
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

function drawHud(ctx, view, now, reducedMotion) {
  const scoreProgress = view.screen === 'result'
    ? reducedMotion ? 1 : Math.min(1, Math.max(0, (now - resultStartedAt) / 950))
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

function drawVerdict(ctx, view, now, reducedMotion) {
  const raw = reducedMotion ? 1 : Math.min(1, Math.max(0, (now - verdictStartedAt) / 1500));
  const hit = view.verdict === 'hit';
  const progress = hit ? Math.min(raw, 0.58) : raw;
  if (view.shieldSide !== null) drawShield(ctx, view.shieldSide, reducedMotion ? 1 : Math.min(1, raw * 8));
  if (view.figureSide !== null) drawFigure(ctx, ...pathPoint(view.figureSide, progress));
  drawCenteredText(ctx, view.word, 315, 66, view.verdict === 'hit' ? '#8df4bf' : view.verdict === 'wrong' ? '#ff9b8e' : '#f1f3f4');
}

function drawResult(ctx, view, now, reducedMotion) {
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4f8fa';
  ctx.font = '800 58px system-ui, sans-serif';
  ctx.fillText(`${view.hits ?? 0} of 9 stopped`, 640, 300);
  ctx.fillStyle = '#70e3f0';
  ctx.font = '700 26px system-ui, sans-serif';
  if (view.place !== null) ctx.fillText(`TODAY'S TOP TEN · #${view.place}`, 640, 345);
}

function drawIdle(ctx, view, now, reducedMotion) {
  const shimmer = reducedMotion ? 0 : (Math.sin(now / 4300) + 1) / 2;
  ctx.textAlign = 'center';
  ctx.shadowColor = `rgba(82, 214, 235, ${0.12 + shimmer * 0.13})`;
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#eef5f6';
  ctx.font = '900 76px system-ui, sans-serif';
  ctx.fillText('LIGHTS OUT', 640, 260);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#a9bdc4';
  ctx.font = '600 32px system-ui, sans-serif';
  ctx.fillText('Can you find them in the dark?', 640, 310);
  ctx.fillStyle = '#70e3f0';
  ctx.font = '800 21px system-ui, sans-serif';
  ctx.fillText("TODAY'S TOP TEN", 640, 374);
  drawLeaderboard(ctx, view.leaderboard, 412, 25);
}

function drawLeaderboard(ctx, entries = [], y, lineHeight) {
  ctx.textAlign = 'center';
  ctx.font = '650 19px system-ui, sans-serif';
  if (!entries.length) {
    ctx.fillStyle = '#82959d';
    ctx.fillText('No scores yet', 640, y + 22);
    return;
  }
  for (let index = 0; index < Math.min(entries.length, 10); index += 1) {
    ctx.fillStyle = index === 0 ? '#f4f5c2' : '#d4dfe2';
    ctx.fillText(`${String(index + 1).padStart(2, '0')}     ${entries[index].score}     ·     ${entries[index].hits}/9`, 640, y + index * lineHeight + 20);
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
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(191, 207, 212, 0.72)';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('F  ·  FULL SCREEN', 640, 694);
}