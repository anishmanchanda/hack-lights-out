export const ANGLES = [-60, 0, 60];

export function makeSound(ctx, random = Math.random) {
  const sources = [];
  const nodes = [];
  const sharedNodes = new Map();
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  const outputGain = ctx.createGain();
  master.gain.value = 0.8;
  outputGain.gain.value = 1;
  limiter.threshold.value = -1;
  limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.003; limiter.release.value = 0.1;
  master.connect(limiter); limiter.connect(outputGain); outputGain.connect(ctx.destination);

  function track(node) { nodes.push(node); return node; }

  function disconnectNode(node) {
    try { node.disconnect(); } catch {}
    const index = nodes.indexOf(node);
    if (index !== -1) nodes.splice(index, 1);
  }

  function envelope(level, when, attack, end) {
    const gain = track(ctx.createGain());
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(level, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + end);
    return gain;
  }

  function start(source, when, duration, result, ownedNodes = [], shared = []) {
    sources.push(source);
    result.push(source);
    for (const node of shared) sharedNodes.set(node, (sharedNodes.get(node) || 0) + 1);
    const ended = () => {
      const index = sources.indexOf(source);
      if (index === -1) return;
      sources.splice(index, 1);
      try { source.disconnect(); } catch {}
      for (const node of ownedNodes) disconnectNode(node);
      for (const node of shared) {
        const remaining = sharedNodes.get(node) - 1;
        if (remaining === 0) {
          sharedNodes.delete(node);
          disconnectNode(node);
        } else sharedNodes.set(node, remaining);
      }
    };
    if (typeof source.addEventListener === 'function') source.addEventListener('ended', ended, { once: true });
    else source.onended = ended;
    source.start(when);
    source.stop(when + duration);
  }

  function noiseBuffer(duration) {
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = random() * 2 - 1;
    return buffer;
  }

  function tone(frequency, when, duration, level, type = 'sine', endFrequency) {
    const result = [];
    const source = ctx.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(frequency, when);
    if (endFrequency) source.frequency.linearRampToValueAtTime(endFrequency, when + duration);
    const amp = envelope(level, when, 0.004, duration);
    source.connect(amp); amp.connect(master);
    start(source, when, duration + 0.005, result, [amp]);
    return result[0];
  }

  function steps(side, count, when) {
    const result = [];
    const angle = ANGLES[side] * Math.PI / 180;
    const x = Math.sin(angle);
    const z = -Math.cos(angle);
    for (let i = 0; i < count; i += 1) {
      const at = when + i * 0.8;
      const loudness = 0.7 + random() * 0.3;
      const pitch = 70 + random() * 50;
      const scrape = 0.14 + random() * 0.14;
      const panner = track(ctx.createPanner());
      panner.panningModel = 'HRTF'; panner.rolloffFactor = 0;
      if (panner.positionX) {
        panner.positionX.value = x;
        panner.positionY.value = 0;
        panner.positionZ.value = z;
      } else panner.setPosition(x, 0, z);
      panner.connect(master);

      const thud = ctx.createOscillator();
      thud.type = 'sine'; thud.frequency.setValueAtTime(pitch, at);
      const thudAmp = envelope(0.12 * loudness, at, 0.003, 0.065);
      thud.connect(thudAmp); thudAmp.connect(panner);
      start(thud, at, 0.16, result, [thudAmp], [panner]);

      const scrapeSource = ctx.createBufferSource();
      scrapeSource.buffer = noiseBuffer(0.16);
      const filter = track(ctx.createBiquadFilter());
      filter.type = 'lowpass';
      filter.frequency.value = 7000;
      const scrapeAmp = envelope(scrape * loudness, at, 0.008, 0.14);
      scrapeSource.connect(filter); filter.connect(scrapeAmp);
      scrapeAmp.connect(panner);
      start(scrapeSource, at, 0.16, result, [filter, scrapeAmp], [panner]);

      const click = ctx.createBufferSource();
      click.buffer = noiseBuffer(0.006);
      const clickAmp = envelope(0.22 * loudness, at, 0.001, 0.006);
      click.connect(clickAmp); clickAmp.connect(panner);
      start(click, at, 0.006, result, [clickAmp], [panner]);
    }
    return result;
  }

  function verdict(kind, when) {
    if (kind === 'hit') {
      return [tone(660, when, 0.12, 0.1), tone(880, when + 0.12, 0.15, 0.1)];
    }
    if (kind === 'wrong') return [tone(95, when, 0.23, 0.09, 'sawtooth')];
    if (kind === 'missed') return [tone(500, when, 0.25, 0.08, 'sine', 300)];
    throw new RangeError('Unknown verdict');
  }

  function tick(when) {
    const result = [];
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(0.008);
    const amp = envelope(0.025, when, 0.001, 0.008);
    source.connect(amp);
    amp.connect(master);
    start(source, when, 0.008, result, [amp]);
    return result;
  }

  function stopAll() {
    for (const source of [...sources]) {
      try { source.stop(); } catch {}
      try { source.disconnect(); } catch {}
    }
    for (const node of nodes) {
      try { node.disconnect(); } catch {}
    }
    sources.length = 0;
    nodes.length = 0;
    sharedNodes.clear();
  }

  function setVolume(value) {
    outputGain.gain.value = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1));
  }

  return { steps, verdict, tick, stopAll, setVolume, outputGain, active: () => sources.length };
}