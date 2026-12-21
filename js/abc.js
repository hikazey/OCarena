// Converts ABC notation (abcnotation.com) to the OCarena song format.
//
// Covers single-melody tunes: keys and modes, accidentals, repeats and
// alternate endings, broken rhythm, tuplets, ties, chords (top note) and
// several tunes in one file. OCarena has no repeat signs, so repeats are
// written out in full. Lyrics, chord names, ornaments and grace notes are dropped.

import { midiToName, noteToMidi } from './notes.js';

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACCIDENTAL = { '^^': 2, '^': 1, '=': 0, _: -1, __: -2 };
const KEY_FIFTHS = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, F: -1 };
const MODE_FIFTHS = { maj: 0, ion: 0, m: -3, min: -3, aeo: -3, mix: -1, dor: -2, phr: -4, lyd: 1, loc: -5 };
const EPS = 1e-6;
const near = (a, b) => Math.abs(a - b) < EPS;

/** Splits a file into tunes: [{ title, abc }]. */
export function splitTunes(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const parts = clean.split(/^(?=X:)/m);
  const tunes = parts.filter(p => /^X:/.test(p));
  const list = tunes.length ? tunes : [clean].filter(p => p.trim());
  // Blank lines end a tune, but a lone pasted tune may just be double-spaced.
  return list.map(abc => ({ title: readTitle(abc) || 'Untitled', abc, lone: list.length === 1 }));
}

/** Converts one tune from splitTunes(): { text, warnings }. */
export function abcToSong(tune) {
  const parsed = parseTune(tune);
  const bars = mergeSplitBars(expandRepeats(parsed.bars), parsed.barLength);
  const text = writeSong(tune.title, parsed, bars);
  return { text, warnings: [...parsed.warnings] };
}

function readTitle(abc) {
  const t = /^T:\s*(.*?)\s*(?:%.*)?$/m.exec(abc)?.[1] || '';
  const article = /^(.*),\s*(The|A|An)$/i.exec(t); // "Butterfly, The"
  return (article ? `${article[2]} ${article[1]}` : t).replace(/\/\/+/g, '/');
}

// ---- Reading ----

function parseTune({ abc, lone }) {
  const s = {
    meter: null, barLength: 4, unit: null, bpm: null, tempo: null, signature: {},
    bars: [], warnings: new Set(),
    bar: null, accidentals: {}, tuplet: null, broken: null, last: null,
    voice: null, firstVoice: null,
  };
  s.bar = newBar();
  let inBody = false;

  for (const raw of abc.replace(/\\[ \t]*(%.*)?\n/g, ' ').split('\n')) {
    if (/^%/.test(raw)) continue;
    const line = raw.replace(/(^|[^\\])%.*$/, '$1');
    if (!line.trim()) {
      if (inBody && !lone && (s.bars.length || s.bar.events.length)) break;
      continue;
    }
    // A field like "K:D", but not music such as "D:|".
    const field = /^([A-Za-z+]):(?![|:])\s*(.*?)\s*$/.exec(line);
    if (field) {
      readField(s, field[1], field[2], inBody);
      if (field[1] === 'K') inBody = true;
      continue;
    }
    inBody = true;
    if (s.voice === s.firstVoice) {
      readMusic(s, line);
    } else {
      const back = line.search(/\[V:/); // the line may switch back to the first voice
      if (back < 0) continue;
      readMusic(s, line.slice(back));
    }
    if (s.bar.events.length) s.bar.lineBreak = true;
    else if (s.bars.length) s.bars[s.bars.length - 1].lineBreak = true;
  }
  closeBar(s);
  finishTempo(s);
  if (!s.bars.length) s.warnings.add('No notes found. Is this ABC notation?');
  return s;
}

function readField(s, key, value, inBody) {
  if (key === 'M') {
    const meter = readMeter(value);
    if (!meter) return;
    if (s.meter && s.bars.length && meter.join() !== s.meter.join()) {
      s.warnings.add(`The time signature changes partway to ${meter.join('/')}. The chart keeps ${s.meter.join('/')}, so some bars will be flagged.`);
      return;
    }
    s.meter = meter;
    s.barLength = meter[0] * 4 / meter[1];
  } else if (key === 'L') {
    const m = /^(\d+)\s*\/\s*(\d+)/.exec(value) || /^(1)$/.exec(value);
    if (m) s.unit = 4 * m[1] / (m[2] || 1);
  } else if (key === 'Q') {
    s.tempo ??= value;
  } else if (key === 'K') {
    readKey(s, value);
  } else if (key === 'V') {
    const id = value.split(/\s+/)[0];
    if (!inBody) return; // declarations only
    if (s.firstVoice === null && !s.bars.length && !s.bar.events.length) s.firstVoice = id;
    s.voice = id;
    if (id !== s.firstVoice) s.warnings.add('This tune has several voices. Only the first was imported.');
  }
}

function readMeter(value) {
  if (/^C\|/.test(value)) return [2, 2];
  if (/^C/.test(value)) return [4, 4];
  const m = /^\(?([\d+\s]+)\)?\s*\/\s*(\d+)/.exec(value);
  if (!m) return null;
  const count = m[1].split('+').reduce((sum, n) => sum + Number(n), 0);
  return count > 0 && [1, 2, 4, 8, 16].includes(Number(m[2])) ? [count, Number(m[2])] : null;
}

function readKey(s, value) {
  const sig = {};
  const m = /^([A-G])([#b]?)\s*(maj|ion|min|aeo|mix|dor|phr|lyd|loc|m(?![a-z]))?/i.exec(value);
  if (/^H[Pp]/.test(value)) {
    if (value[1] === 'p') Object.assign(sig, { F: 1, C: 1 });
  } else if (m && m[1] === m[1].toUpperCase()) {
    let fifths = KEY_FIFTHS[m[1]] + (m[2] === '#' ? 7 : m[2] === 'b' ? -7 : 0) + (MODE_FIFTHS[m[3]?.toLowerCase()] ?? 0);
    if (/\bexp\b/.test(value)) fifths = 0;
    for (let i = 0; i < Math.min(Math.abs(fifths), 7); i++) sig[fifths > 0 ? 'FCGDAEB'[i] : 'BEADGCF'[i]] = Math.sign(fifths);
  } else if (!/^none\b/i.test(value) && !/(^|\s)[_^=]/.test(value)) {
    return; // clef-only change
  }
  for (const a of value.matchAll(/(?:^|\s)(\^\^|\^|__|_|=)([A-Ga-g])/g)) sig[a[2].toUpperCase()] = ACCIDENTAL[a[1]];
  s.signature = sig;
}

function finishTempo(s) {
  if (!s.tempo) return;
  const v = s.tempo.replace(/"[^"]*"/g, ' ');
  const full = /((?:\d+\/\d+\s*)+)=\s*(\d+(?:\.\d+)?)/.exec(v);
  let bpm;
  if (full) {
    const beat = [...full[1].matchAll(/(\d+)\/(\d+)/g)].reduce((sum, f) => sum + 4 * f[1] / f[2], 0);
    bpm = beat * full[2];
  } else {
    const plain = /(\d+(?:\.\d+)?)\s*$/.exec(v);
    if (plain) bpm = plain[1] * (/^\s*C/.test(v) ? unitOf(s) : 1); // a bare number is read as quarter notes
  }
  if (bpm) s.bpm = Math.round(Math.max(20, Math.min(400, bpm)));
}

function unitOf(s) {
  return s.unit ?? (s.meter && s.meter[0] / s.meter[1] < 0.75 ? 0.25 : 0.5);
}

function newBar() { return { events: [], repeatStart: false, repeatEnd: 0, endingStart: null, sectionEnd: false, lineBreak: false }; }

const TOKENS = {
  inlineField: /\[([A-Za-z]):([^\]]*)\]/y,
  ending: /\[\s*(\d+(?:\s*[,-]\s*\d+)*)/y,
  bar: /:+\|+:+|::+(?![|:])|:*(?:\[\||\|+\]|\|+):*/y,
  text: /"[^"]*"|![^!\s|]+!|\+[^+\s|]+\+|\{[^}]*\}/y,
  tuplet: /\((\d+)(?::(\d*))?(?::(\d*))?/y,
  chord: /\[([^\]]*)\](\d*)(\/*)(\d*)/y,
  note: /(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)(\d*)(\/*)(\d*)/y,
  rest: /[zx](\d*)(\/*)(\d*)/y,
  barRest: /[ZX](\d*)/y,
  broken: />+|<+/y,
};

function readMusic(s, line) {
  let at = 0;
  const take = name => {
    const re = TOKENS[name];
    re.lastIndex = at;
    const m = re.exec(line);
    if (m) at = re.lastIndex;
    return m;
  };

  while (at < line.length) {
    let m;
    if ((m = take('text'))) continue;
    if ((m = take('inlineField'))) {
      readField(s, m[1], m[2].trim(), true);
      if (s.voice !== s.firstVoice) {
        // Skip to where the first voice comes back on this line, if it does.
        const back = line.slice(at).search(/\[V:/);
        if (back < 0) return;
        at += back;
      }
      continue;
    }
    if ((m = take('ending'))) { closeBar(s); s.bar.endingStart = readEndings(m[1]); continue; }
    if ((m = take('bar'))) {
      readBarline(s, m[0]);
      const n = /^\s*(\d+(?:[,-]\d+)*)/.exec(line.slice(at)); // "|1" and ":|2"
      if (n) { at += n[0].length; s.bar.endingStart = readEndings(n[1]); }
      continue;
    }
    if ((m = take('tuplet'))) {
      const p = Number(m[1]);
      const compound = s.meter && s.meter[1] === 8 && s.meter[0] % 3 === 0;
      const q = Number(m[2]) || { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[p] || (compound ? 3 : 2);
      s.tuplet = { left: Number(m[3]) || p, ratio: q / p };
      continue;
    }
    if ((m = take('chord'))) {
      const notes = [...m[1].matchAll(new RegExp(TOKENS.note.source, 'g'))];
      if (!notes.length) continue;
      const pitches = notes.map(n => readPitch(s, n)).sort((a, b) => b.midi - a.midi);
      const beats = readLength(s, notes[0][4], notes[0][5], notes[0][6]) * factor(m[2], m[3], m[4]);
      addEvent(s, { type: 'note', ...pitches[0], beats });
      if (notes.length > 1) s.warnings.add('Chords were reduced to their top note, since an ocarina plays one note at a time.');
      if (/-/.test(m[1])) s.last.tie = true;
      continue;
    }
    if ((m = take('note'))) { addEvent(s, { type: 'note', ...readPitch(s, m), beats: readLength(s, m[4], m[5], m[6]) }); continue; }
    if ((m = take('rest'))) { addEvent(s, { type: 'rest', beats: readLength(s, m[1], m[2], m[3]) }); continue; }
    if ((m = take('barRest'))) {
      const count = Math.min(Number(m[1]) || 1, 64);
      for (let i = 0; i < count; i++) {
        if (i) closeBar(s);
        s.bar.events.push({ type: 'rest', beats: s.barLength });
      }
      s.last = null;
      continue;
    }
    if ((m = take('broken'))) {
      if (s.last) {
        const short = 0.5 ** m[0].length;
        const [now, next] = m[0][0] === '>' ? [2 - short, short] : [short, 2 - short];
        s.last.beats *= now;
        s.broken = next;
      }
      continue;
    }
    if (line[at] === '-') { if (s.last?.type === 'note') s.last.tie = true; at++; continue; }
    if (line[at] === '&') { // overlaid second voice: skip to the barline
      const bar = line.slice(at).search(/\|/);
      s.warnings.add('A second voice inside some bars was left out.');
      if (bar < 0) return;
      at += bar;
      continue;
    }
    at++; // slurs, spaces, ornaments and anything else
  }
}

const factor = (num, slashes, den) => (Number(num) || 1) / (slashes ? Number(den) || 2 ** slashes.length : 1);
const readLength = (s, ...parts) => unitOf(s) * factor(...parts);

function readPitch(s, [, accidental, letter, octaveMarks]) {
  const name = letter.toUpperCase();
  const octave = (letter === name ? 4 : 5) + [...octaveMarks].reduce((n, c) => n + (c === "'" ? 1 : -1), 0);
  let alter;
  if (accidental) alter = s.accidentals[name] = ACCIDENTAL[accidental];
  else if (s.last?.tie && s.last.letter === name && s.last.octave === octave) alter = s.last.alter; // ties carry over the barline
  else alter = s.accidentals[name] ?? s.signature[name] ?? 0;
  return { letter: name, octave, alter, midi: 12 * (octave + 1) + PITCH[name] + alter };
}

function addEvent(s, event) {
  if (s.tuplet) {
    event.beats *= s.tuplet.ratio;
    if (--s.tuplet.left <= 0) s.tuplet = null;
  }
  if (s.broken) { event.beats *= s.broken; s.broken = null; }
  s.bar.events.push(event);
  s.last = event;
}

function closeBar(s) {
  if (s.bar.events.length) {
    s.bars.push(s.bar);
    s.bar = newBar();
  }
  s.accidentals = {};
}

function readBarline(s, token) {
  const [, before, after] = /^(:*)[^:]*(:*)$/.exec(token);
  const both = /^::+$/.test(token);
  const ends = both ? 1 : before.length;
  closeBar(s);
  const previous = s.bars[s.bars.length - 1];
  if (previous) {
    if (ends) previous.repeatEnd = ends + 1; // times played
    if (/\|\||\]|\[/.test(token)) previous.sectionEnd = true;
  }
  if (both || after) s.bar.repeatStart = true;
}

function readEndings(list) {
  return list.split(',').flatMap(part => {
    const [from, to = from] = part.split('-').map(Number);
    return Array.from({ length: Math.min(Math.max(to - from + 1, 1), 16) }, (_, i) => from + i);
  });
}

// ---- Repeats and bars ----

function expandRepeats(bars) {
  // An ending runs until the repeat sign, double bar or next section.
  let ending = null;
  for (const b of bars) {
    if (b.repeatStart) ending = null;
    if (b.endingStart) ending = b.endingStart;
    b.ending = ending;
    if (b.repeatEnd || b.sectionEnd) ending = null;
  }

  const out = [];
  let start = 0;
  let pass = 1;
  for (let i = 0; i < bars.length && out.length < 2000; i++) {
    const b = bars[i];
    if (i > start && (b.repeatStart || (!b.ending && (bars[i - 1].ending || bars[i - 1].repeatEnd)))) {
      start = i; // a new section
      pass = 1;
    }
    if (b.ending && !b.ending.includes(pass)) continue;
    out.push({ ...b });
    if (b.repeatEnd) {
      let times = b.repeatEnd;
      for (let j = start; j < bars.length && (j <= i || bars[j].ending); j++) times = Math.max(times, ...(bars[j].ending || []));
      if (pass < times) {
        pass++;
        out[out.length - 1].lineBreak = true;
        i = start - 1;
      }
    }
  }
  return out;
}

/** Joins a bar cut in two by a repeat sign (a short last bar plus its pickup). */
function mergeSplitBars(bars, barLength) {
  const length = b => b.events.reduce((sum, e) => sum + e.beats, 0);
  const out = [];
  for (const b of bars) {
    const prev = out[out.length - 1];
    if (prev && length(prev) < barLength - EPS && near(length(prev) + length(b), barLength)) {
      prev.events = [...prev.events, ...b.events];
      prev.lineBreak = prev.lineBreak || b.lineBreak;
    } else {
      out.push(b);
    }
  }
  return out;
}

// ---- Writing ----

const PLAIN = [[6, 'w.'], [4, 'w'], [3, 'h.'], [2, 'h'], [1.5, 'q.'], [1, 'q'], [0.75, 'e.'], [0.5, 'e'], [0.375, 's.'], [0.25, 's'], [0.1875, 'x.'], [0.125, 'x']];
const TRIPLET = [[4, 'wt'], [2, 'ht'], [1, 'qt'], [0.5, 'et'], [0.25, 'st'], [0.125, 'xt']];

/** Beats -> the duration tokens that add up to it, or null if none do. */
export function toDurations(beats) {
  return fill(beats, PLAIN) || fill(beats * 1.5, TRIPLET);
}

function fill(beats, table) {
  const tokens = [];
  let left = beats;
  for (const [size, token] of table) {
    while (left > size - EPS) { tokens.push(token); left -= size; }
  }
  return Math.abs(left) < EPS && tokens.length ? tokens : null;
}

function writeSong(title, s, bars) {
  const events = bars.flatMap(b => b.events);
  let exact = 0;   // where the music really is
  let written = 0; // where the written notes have got to
  let last = null;
  let index = 0;   // position in `events`; repeats reuse the same event objects
  const lines = [[]];

  for (const b of bars) {
    const words = [];
    for (const e of b.events) {
      const next = events[++index];
      exact += e.beats;
      let durations = near(exact - e.beats, written) ? toDurations(e.beats) : null;
      if (!durations) {
        // Odd tuplets: round the end to the nearest 32nd so the bar still adds up.
        s.warnings.add('Some unusual rhythms were rounded to the nearest short note.');
        durations = toDurations(Math.round(exact * 8) / 8 - written);
        if (!durations) continue;
        written = Math.round(exact * 8) / 8;
      } else {
        written = exact;
      }
      const tied = e.tie && next?.midi === e.midi;
      const name = e.type === 'rest' ? 'r' : spell(e);
      durations.forEach((d, i) => {
        const tie = e.type === 'note' && (i < durations.length - 1 || tied) ? '~' : '';
        words.push(name);
        if (tie || d !== last) words.push(d + tie);
        last = d;
      });
    }
    lines[lines.length - 1].push(words.join(' '));
    if (b.lineBreak) { lines.push([]); last = null; }
  }

  const meter = s.meter || [4, 4];
  return [
    `title: ${title}`,
    `bpm: ${s.bpm || 100}`,
    `time: ${meter.join('/')}`,
    '',
    ...lines.filter(l => l.length).map(l => l.join(' | ')),
  ].join('\n') + '\n';
}

function spell(e) {
  const name = e.letter + ({ 1: '#', '-1': 'b' }[e.alter] ?? '') + e.octave;
  return Math.abs(e.alter) < 2 && noteToMidi(name) === e.midi ? name : midiToName(e.midi);
}
