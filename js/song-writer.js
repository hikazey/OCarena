// Shared by the importers: writes out repeats and turns bars of notes into song text.
//
// A bar holds events ({ type, midi, beats, tie }) plus its repeat marks. Beats are
// quarter notes. An event is spelled from letter/alter/octave, else from `name`.

import { midiToName, noteToMidi } from './notes.js';

const EPS = 1e-6;
const near = (a, b) => Math.abs(a - b) < EPS;

export function newBar() {
  return { events: [], repeatStart: false, repeatEnd: 0, endingStart: null, sectionEnd: false, lineBreak: false };
}

// ---- Repeats and bars ----

export function expandRepeats(bars) {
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
export function mergeSplitBars(bars, barLength) {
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

export function writeSong(title, s, bars) {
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
  if (!e.letter) return e.name || midiToName(e.midi);
  const name = e.letter + ({ 1: '#', '-1': 'b' }[e.alter] ?? '') + e.octave;
  return Math.abs(e.alter) < 2 && noteToMidi(name) === e.midi ? name : midiToName(e.midi);
}
