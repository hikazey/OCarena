// Parses the OCarena song text format.
//
//   title: Ode to Joy
//   bpm: 100
//   time: 4/4
//   E5 q E5 q F5 q G5 q | G5 q F5 q E5 q D5 q
//
// Notes carry their octave (C#5, Bb5). Durations: w h q e s, "." for dotted.
// A note without a duration reuses the previous one. "r" is a rest.
// "|" is a barline; a new line of text starts a new line of music.
// "//" starts a comment.

import { NOTE_RE, noteToMidi, prettyNote } from './notes.js';

const BEATS = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25 }; // in quarter notes
const DUR_RE = /^([whqes])(\.?)$/;
const HEADER_RE = /^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/;

export function parseSong(input) {
  const text = input.replace(/\r\n?/g, '\n');
  const meta = { title: '', bpm: 100, time: [4, 4], extra: {} };
  const errors = [];
  const warnings = [];
  const lines = [];

  let lastDur = { token: 'q', beats: 1 };
  let offset = 0;

  const problem = (list, src, message) => list.push({ ...src, message });

  text.split('\n').forEach((raw, i) => {
    const lineNo = i + 1;
    const lineStart = offset;
    offset += raw.length + 1;

    const commentAt = raw.indexOf('//');
    const content = commentAt >= 0 ? raw.slice(0, commentAt) : raw;
    if (!content.trim()) return;

    const header = HEADER_RE.exec(content);
    if (header) {
      readHeader(meta, header[1].toLowerCase(), header[2], {
        line: lineNo, col: 1, start: lineStart, end: lineStart + content.length,
      }, errors);
      return;
    }

    const line = { measures: [] };
    let events = [];
    let last = null; // last event, so a following duration token can attach to it
    const closeMeasure = () => {
      if (events.length) line.measures.push({ events });
      events = [];
      last = null;
    };

    const tokenRe = /\S+/g;
    let m;
    while ((m = tokenRe.exec(content))) {
      const tok = m[0];
      const src = { line: lineNo, col: m.index + 1, start: lineStart + m.index, end: lineStart + m.index + tok.length };

      if (tok === '|') { closeMeasure(); continue; }

      const dur = DUR_RE.exec(tok);
      if (dur) {
        if (!last || last.explicitDur) {
          problem(errors, src, `"${tok}" is a duration with no note before it`);
          continue;
        }
        const beats = BEATS[dur[1]] * (dur[2] ? 1.5 : 1);
        last.durToken = tok;
        last.beats = beats;
        last.explicitDur = true;
        last.src.end = src.end;
        lastDur = { token: tok, beats };
        continue;
      }

      if (tok === 'r' || tok === 'R') {
        last = { type: 'rest', beats: lastDur.beats, durToken: lastDur.token, explicitDur: false, src };
        events.push(last);
        continue;
      }

      if (NOTE_RE.test(tok)) {
        last = {
          type: 'note', name: prettyNote(tok), midi: noteToMidi(tok),
          beats: lastDur.beats, durToken: lastDur.token, explicitDur: false, src,
        };
        events.push(last);
        continue;
      }

      if (/^[A-Ga-g][#b]?$/.test(tok)) {
        problem(errors, src, `"${tok}" is missing an octave (for example ${prettyNote(tok + '5')})`);
      } else if (/^[A-Ga-g][#b]?\d[whqes]\.?$/.test(tok)) {
        problem(errors, src, `put a space between the note and its duration: "${tok.replace(/([whqes]\.?)$/, ' $1')}"`);
      } else {
        problem(errors, src, `don't know "${tok}"`);
      }
    }
    closeMeasure();
    if (line.measures.length) lines.push(line);
  });

  // Number bars and check their length against the time signature.
  // The first bar may be a pickup and the last may be short, so they're not checked.
  const expected = meta.time[0] * (4 / meta.time[1]);
  const all = lines.flatMap(l => l.measures);
  all.forEach((measure, i) => {
    measure.bar = i + 1;
    measure.beats = measure.events.reduce((sum, e) => sum + e.beats, 0);
    const isEdge = i === 0 || i === all.length - 1;
    if (!isEdge && Math.abs(measure.beats - expected) > 1e-9) {
      const first = measure.events[0].src;
      const lastSrc = measure.events[measure.events.length - 1].src;
      problem(warnings, { line: first.line, col: first.col, start: first.start, end: lastSrc.end },
        `bar ${measure.bar} has ${fmt(measure.beats)} beats, expected ${fmt(expected)}`);
    }
  });

  return { meta, lines, errors, warnings };
}

function readHeader(meta, key, value, src, errors) {
  if (key === 'title') {
    meta.title = value;
  } else if (key === 'bpm') {
    const bpm = Number(value);
    if (!Number.isFinite(bpm) || bpm < 20 || bpm > 400) {
      errors.push({ ...src, message: `bpm should be a number from 20 to 400, got "${value}"` });
    } else {
      meta.bpm = bpm;
    }
  } else if (key === 'time') {
    const t = /^(\d+)\s*\/\s*(1|2|4|8|16)$/.exec(value);
    if (!t || Number(t[1]) < 1) {
      errors.push({ ...src, message: `time should look like 4/4 or 6/8, got "${value}"` });
    } else {
      meta.time = [Number(t[1]), Number(t[2])];
    }
  } else {
    meta.extra[key] = value;
  }
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '');
}
