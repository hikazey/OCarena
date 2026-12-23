// The song library, kept in this browser's localStorage. Each song has its own
// entry, so two open tabs can't overwrite each other's whole list.

const PREFIX = 'ocarena.song.';
const CURRENT = 'ocarena.current';
const LEGACY = 'ocarena.song'; // the single song kept before there was a library

/** True until the library has been used in this browser. */
export function isNew() {
  return localStorage.getItem(CURRENT) === null && localStorage.getItem(LEGACY) === null;
}

/** Moves the song from before the library existed into it. */
export function migrate() {
  const text = localStorage.getItem(LEGACY);
  if (text === null) return;
  if (text.trim()) setCurrent(add(text).id);
  localStorage.removeItem(LEGACY);
}

/** All songs, most recently used first: [{ id, text, used }]. */
export function list() {
  return Object.keys(localStorage).filter(k => k.startsWith(PREFIX))
    .map(k => get(k.slice(PREFIX.length))).filter(Boolean)
    .sort((a, b) => b.used - a.used);
}

export function get(id) {
  try {
    const { text, used } = JSON.parse(localStorage.getItem(PREFIX + id));
    return typeof text === 'string' ? { id, text, used: used || 0 } : null;
  } catch {
    return null;
  }
}

/** Saves a song and marks it as just used. Throws if storage is full. */
export function save(id, text, used = Date.now()) {
  localStorage.setItem(PREFIX + id, JSON.stringify({ text, used }));
  return { id, text, used };
}

export function add(text, used) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return save(id, text, used);
}

export function remove(id) { localStorage.removeItem(PREFIX + id); }

export function getCurrent() { return get(localStorage.getItem(CURRENT)); }
export function setCurrent(id) { localStorage.setItem(CURRENT, id); }

export function toBackup() {
  return JSON.stringify({ app: 'OCarena', version: 1, songs: list().map(({ text, used }) => ({ text, used })) }, null, 2);
}

/** Adds the songs from a backup, skipping any already here. Returns counts. */
export function restore(json) {
  let data;
  try { data = JSON.parse(json); } catch { /* handled below */ }
  if (data?.app !== 'OCarena' || !Array.isArray(data.songs)) throw new Error("That file isn't an OCarena backup.");
  const have = new Set(list().map(s => s.text));
  let added = 0;
  let skipped = 0;
  for (const s of data.songs) {
    if (typeof s?.text !== 'string') continue;
    if (have.has(s.text)) { skipped++; continue; }
    add(s.text, Number(s.used) || 0);
    have.add(s.text);
    added++;
  }
  return { added, skipped };
}
