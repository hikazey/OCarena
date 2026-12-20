// Loads an instrument definition (JSON) and looks up fingerings.
//
// An override file can extend another instrument:
//   { "extends": "alto-c-12.json", "name": "...", "fingerings": { "C#5": { ... } } }
// Its fingerings replace the base ones note by note.

import { noteToMidi } from './notes.js';

export async function loadInstrument(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load instrument ${url} (${res.status})`);
  const data = await res.json();
  if (data.extends) {
    const base = await loadInstrument(new URL(data.extends, res.url).href);
    return prepare({
      ...base.data,
      ...data,
      layouts: { ...base.data.layouts, ...data.layouts },
      fingerings: { ...base.data.fingerings, ...data.fingerings },
    });
  }
  return prepare(data);
}

function prepare(data) {
  const byMidi = new Map();
  for (const [name, f] of Object.entries(data.fingerings)) {
    const midi = noteToMidi(name);
    if (midi === null) throw new Error(`Bad note name "${name}" in instrument ${data.id}`);
    const state = {};
    for (const h of data.holes) state[h.id] = 'open';
    for (const id of words(f.closed)) state[id] = 'closed';
    for (const id of words(f.half)) state[id] = 'half';
    byMidi.set(midi, { name, state, check: !!f.check, note: f.note || '' });
  }
  const keys = [...byMidi.keys()];
  return {
    data,
    id: data.id,
    name: data.name,
    holes: data.holes,
    layouts: data.layouts,
    range: { low: Math.min(...keys), high: Math.max(...keys) },
    fingering: midi => byMidi.get(midi) || null,
  };
}

function words(s) {
  return (s || '').split(/\s+/).filter(Boolean);
}
