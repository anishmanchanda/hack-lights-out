const STORAGE_KEY = 'lights-out-scores';
const SIDES_STORAGE_KEY = 'lights-out-sides';
const COLORS = [
  'Amber', 'Azure', 'Cobalt', 'Coral', 'Crimson', 'Emerald', 'Indigo', 'Ivory',
  'Jade', 'Lavender', 'Marigold', 'Onyx', 'Scarlet', 'Silver', 'Teal', 'Violet',
];
const ANIMALS = [
  'Heron', 'Badger', 'Otter', 'Falcon', 'Lynx', 'Robin', 'Tiger', 'Dolphin',
  'Koala', 'Fox', 'Panda', 'Raven', 'Turtle', 'Wolf', 'Mantis', 'Sparrow',
];
const NAME_COUNT = COLORS.length * ANIMALS.length;

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function localDateFor(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  return localDateKey(date) === key ? date : null;
}

function getDate(now) {
  const value = typeof now === 'function' ? now() : now;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value ?? Date.now());
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function validEntry(entry) {
  return entry && typeof entry.name === 'string' && entry.name.length > 0
    && Number.isFinite(entry.score) && entry.score > 0
    && Number.isInteger(entry.hits) && entry.hits >= 0 && entry.hits <= 9
    && typeof entry.at === 'string' && Number.isFinite(Date.parse(entry.at));
}

function read(storage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    const saved = JSON.parse(raw ?? '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return { data: {}, changed: true };
    const data = Object.fromEntries(Object.entries(saved)
      .filter(([, entries]) => Array.isArray(entries))
      .map(([date, entries]) => [date, entries.filter(validEntry).map((entry) => ({ ...entry }))]));
    return { data, changed: JSON.stringify(saved) !== JSON.stringify(data) };
  } catch {
    return { data: {}, changed: true };
  }
}

function validSidesEntry(entry) {
  return entry && Number.isInteger(entry.players) && entry.players >= 0
    && Array.isArray(entry.came) && entry.came.length === 3
    && entry.came.every((count) => Number.isInteger(count) && count >= 0)
    && Array.isArray(entry.stopped) && entry.stopped.length === 3
    && entry.stopped.every((count, side) => Number.isInteger(count) && count >= 0 && count <= entry.came[side]);
}

function readSides(storage) {
  try {
    const raw = storage?.getItem(SIDES_STORAGE_KEY);
    const saved = JSON.parse(raw ?? '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return { data: {}, changed: true };
    const data = Object.fromEntries(Object.entries(saved)
      .filter(([, entry]) => validSidesEntry(entry))
      .map(([date, entry]) => [date, {
        players: entry.players,
        came: [...entry.came],
        stopped: [...entry.stopped],
      }]));
    return { data, changed: JSON.stringify(saved) !== JSON.stringify(data) };
  } catch {
    return { data: {}, changed: true };
  }
}

function emptySides() {
  return { players: 0, came: [0, 0, 0], stopped: [0, 0, 0] };
}

function keepRecent(data, today) {
  const end = localDateFor(today);
  if (!end) return {};
  const start = new Date(end.getTime());
  start.setDate(start.getDate() - 6);
  return Object.fromEntries(Object.entries(data).filter(([key]) => {
    const date = localDateFor(key);
    return date && date >= start && date <= end;
  }));
}

function order(entries) {
  return [...entries].sort((a, b) => b.score - a.score || Date.parse(a.at) - Date.parse(b.at));
}

function makeName(entries, random) {
  const used = new Set(entries.map((entry) => entry.name));
  if (used.size < 200) {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const color = COLORS[Math.floor(random() * COLORS.length)];
      const animal = ANIMALS[Math.floor(random() * ANIMALS.length)];
      const name = `${color} ${animal}`;
      if (!used.has(name)) return name;
    }
  }

  for (let index = 0; index < NAME_COUNT; index += 1) {
    const name = `${COLORS[index % COLORS.length]} ${ANIMALS[Math.floor(index / COLORS.length)]}`;
    if (!used.has(name)) return name;
  }

  const base = `${COLORS[entries.length % COLORS.length]} ${ANIMALS[Math.floor(entries.length / COLORS.length) % ANIMALS.length]}`;
  for (let number = 2; number <= used.size + 2; number += 1) {
    const name = `${base} ${number}`;
    if (!used.has(name)) return name;
  }
}

export function openScores(storage, now = () => new Date(), random = Math.random) {
  let today = localDateKey(getDate(now));
  const saved = read(storage);
  const savedSides = readSides(storage);
  let data = keepRecent(saved.data, today);
  let sidesData = keepRecent(savedSides.data, today);

  function save() {
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(data)); } catch {}
  }

  function saveSides() {
    try { storage?.setItem(SIDES_STORAGE_KEY, JSON.stringify(sidesData)); } catch {}
  }

  function refreshDay() {
    const current = localDateKey(getDate(now));
    if (current !== today) {
      today = current;
      data = keepRecent(data, today);
      sidesData = keepRecent(sidesData, today);
      save();
      saveSides();
    }
  }

  if (saved.changed || JSON.stringify(saved.data) !== JSON.stringify(data)) save();
  if (savedSides.changed || JSON.stringify(savedSides.data) !== JSON.stringify(sidesData)) saveSides();

  function top() {
    refreshDay();
    return order(data[today] ?? []).slice(0, 10).map((entry) => ({ ...entry }));
  }

  function all() {
    refreshDay();
    return order(data[today] ?? []).map((entry) => ({ ...entry }));
  }

  function add(score, hits) {
    refreshDay();
    if (!Number.isFinite(score) || score <= 0 || !Number.isInteger(hits) || hits < 0 || hits > 9) {
      return { entry: null, place: null };
    }

    const entries = data[today] ?? (data[today] = []);
    const entry = { name: makeName(entries, random), score, hits, at: getDate(now).toISOString() };
    entries.push(entry);
    save();
    const place = order(entries).indexOf(entry) + 1;
    return { entry: { ...entry }, place: place <= 10 ? place : null };
  }

  function addSides(sides) {
    refreshDay();
    if (!Array.isArray(sides) || sides.length !== 3 || !sides.every((side) => (
      side && Number.isInteger(side.came) && side.came >= 0
      && Number.isInteger(side.stopped) && side.stopped >= 0 && side.stopped <= side.came
    )) || sides.every((side) => side.came === 0)) return sidesToday();

    const totals = sidesData[today] ?? (sidesData[today] = emptySides());
    totals.players += 1;
    sides.forEach((side, index) => {
      totals.came[index] += side.came;
      totals.stopped[index] += side.stopped;
    });
    saveSides();
    return sidesToday();
  }

  function sidesToday() {
    refreshDay();
    const totals = sidesData[today] ?? emptySides();
    return { players: totals.players, came: [...totals.came], stopped: [...totals.stopped] };
  }

  function clear() {
    refreshDay();
    delete data[today];
    delete sidesData[today];
    save();
    saveSides();
  }

  return { add, addSides, sidesToday, top, all, clear };
}