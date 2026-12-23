// Converts a MIDI file to the song format. MIDI stores when keys go down and up,
// not written rhythms, so notes are snapped to sixteenths or triplets, and the
// top line is taken wherever several notes sound at once.

import { midiToName } from './notes.js';
import { newBar, writeSong } from './song-writer.js';

const BARS_PER_LINE = 4;
const DRUMS = 9;
const FLATS = { 'C#': 'Db', 'D#': 'Eb', 'F#': 'Gb', 'G#': 'Ab', 'A#': 'Bb' };

/** MIDI bytes -> [{ label, title, convert }], likeliest melody first. */
export function readMidi(buffer, title) {
  const midi = parse(buffer);
  const parts = midi.parts.filter(p => p.channel !== DRUMS && p.notes.length);
  if (!parts.length) throw new Error('No melody notes found in that MIDI file.');

  // A melody is usually high, mostly one note at a time, and not just a few notes.
  const most = Math.max(...parts.map(p => p.notes.length));
  const score = p => {
    const pitch = p.notes.reduce((sum, n) => sum + n.midi, 0) / p.notes.length;
    const single = new Set(p.notes.map(n => n.start)).size / p.notes.length;
    return pitch + 40 * single - (p.notes.length < most * 0.2 ? 100 : 0);
  };
  return parts.map(p => ({ p, score: score(p) })).sort((a, b) => b.score - a.score).map(({ p }) => ({
    label: `${p.name || `Track ${p.track + 1}`} (${p.notes.length} notes)`,
    title,
    convert: () => convertPart(p, midi, title),
  }));
}

function parse(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const tag = at => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (buffer.byteLength < 14 || tag(0) !== 'MThd') throw new Error("That isn't a MIDI file.");
  const ticks = view.getUint16(12);
  if (!ticks || ticks & 0x8000) throw new Error('That MIDI file is timed in video frames, not beats, so its rhythm can\'t be read.');

  const out = { meters: [], tempo: null, flats: false, parts: [] };
  let at = 8 + view.getUint32(4);
  for (let track = 0; at + 8 <= bytes.length; track++) {
    const end = Math.min(at + 8 + view.getUint32(at + 4), bytes.length);
    if (tag(at) === 'MTrk') readTrack(bytes, at + 8, end, ticks, track, out);
    at = end;
  }
  return out;
}

function readTrack(bytes, at, end, ticks, track, out) {
  const channels = new Map();
  let name = '';
  let time = 0;
  let status = 0;
  const varint = () => {
    let n = 0;
    let b;
    do { b = bytes[at++]; n = n * 128 + (b & 0x7f); } while (b & 0x80 && at < end);
    return n;
  };

  while (at < end) {
    time += varint();
    if (bytes[at] & 0x80) status = bytes[at++];
    const beat = time / ticks;
    if (status === 0xff) {
      const type = bytes[at++];
      const length = varint();
      const data = bytes.subarray(at, at + length);
      at += length;
      if (type === 0x03) name ||= new TextDecoder().decode(data).replace(/\0/g, '').trim();
      else if (type === 0x51) out.tempo ??= 60e6 / (data[0] * 65536 + data[1] * 256 + data[2]);
      else if (type === 0x58) out.meters.push({ beat, meter: [data[0], 2 ** data[1]] });
      else if (type === 0x59) out.flats ||= data[0] > 127;
      else if (type === 0x2f) break;
      continue;
    }
    if (status >= 0xf0) { at += varint(); continue; }

    const kind = status >> 4;
    const a = bytes[at++];
    const b = kind === 0xc || kind === 0xd ? 0 : bytes[at++];
    if (kind !== 8 && kind !== 9) continue;
    const id = status & 15;
    if (!channels.has(id)) channels.set(id, { notes: [], held: new Map() });
    const channel = channels.get(id);
    const held = channel.held.get(a);
    if (held) { held.end = beat; channel.held.delete(a); }
    if (kind === 9 && b > 0) {
      const note = { midi: a, start: beat, end: beat + 1 };
      channel.notes.push(note);
      channel.held.set(a, note);
    }
  }
  for (const [channel, { notes }] of channels) out.parts.push({ track, channel, name, notes });
}

function convertPart(part, midi, title) {
  const warnings = new Set(['MIDI files don\'t store written rhythms, so check the timing by ear.']);
  const meters = midi.meters.sort((a, b) => a.beat - b.beat).map(m => m.meter);
  const meter = meters[0] && [1, 2, 4, 8, 16].includes(meters[0][1]) && meters[0][0] ? meters[0] : [4, 4];
  if (meters.some(m => m.join() !== meters[0].join())) warnings.add(`The time signature changes partway. The chart keeps ${meter.join('/')}.`);
  const barLength = meter[0] * 4 / meter[1];

  const notes = snap(topLine(part.notes, warnings));
  // Start at the first bar with music in it.
  const offset = Math.floor(notes[0].start / barLength + 1e-6) * barLength;

  const bars = [];
  const put = (event, start, end) => {
    let at = start - offset;
    const stop = end - offset;
    while (at < stop - 1e-6) {
      const index = Math.floor(at / barLength + 1e-6);
      while (bars.length <= index) bars.push({ ...newBar(), lineBreak: bars.length % BARS_PER_LINE === BARS_PER_LINE - 1 });
      const cut = Math.min(stop, (index + 1) * barLength);
      bars[index].events.push({ ...event, beats: cut - at, tie: event.type === 'note' && cut < stop - 1e-6 });
      at = cut;
    }
  };

  let at = offset;
  for (const n of notes) {
    put({ type: 'rest' }, at, n.start);
    const sharp = midiToName(n.midi);
    const name = midi.flats ? sharp.replace(/^[A-G]#/, s => FLATS[s]) : sharp;
    put({ type: 'note', midi: n.midi, name }, n.start, n.end);
    at = n.end;
  }
  put({ type: 'rest' }, at, offset + Math.ceil((at - offset) / barLength - 1e-6) * barLength);

  const bpm = midi.tempo && Math.round(Math.max(20, Math.min(400, midi.tempo)));
  return { text: writeSong(title, { meter, bpm, warnings }, bars), warnings: [...warnings] };
}

/** One note at a time: the highest wins, and each note gives way to the next. */
function topLine(notes, warnings) {
  const SAME = 0.06; // beats; chords are rarely struck perfectly together
  const line = [];
  let dropped = false;
  for (const n of [...notes].sort((a, b) => a.start - b.start || b.midi - a.midi)) {
    const last = line[line.length - 1];
    if (last && n.start - last.start < SAME) {
      dropped = true;
      if (n.midi > last.midi) line[line.length - 1] = { ...n, start: last.start };
      continue;
    }
    if (last && n.midi < last.midi && last.end - n.start > 0.2) { dropped = true; continue; } // under a held note
    if (last) last.end = Math.min(last.end, n.start);
    line.push({ ...n });
  }
  if (dropped) warnings.add('This part plays several notes at once. Only the top line was kept.');
  return line;
}

/** Snaps each beat to sixteenths, or to triplets where those fit clearly better. */
function snap(notes) {
  const byBeat = new Map();
  for (const n of notes) {
    const beat = Math.floor(n.start + 0.1);
    byBeat.set(beat, [...(byBeat.get(beat) || []), n.start]);
  }
  const error = (times, grid) => times.reduce((sum, t) => sum + Math.abs(t * grid - Math.round(t * grid)) / grid, 0);
  const to = (time, beat) => {
    const times = byBeat.get(beat) || [];
    const grid = times.length > 1 && error(times, 3) < error(times, 4) * 0.6 ? 3 : 4;
    return Math.round(time * grid) / grid;
  };

  const out = [];
  for (const n of notes) {
    const start = to(n.start, Math.floor(n.start + 0.1));
    const last = out[out.length - 1];
    if (last && start <= last.start + 1e-6) {
      if (n.midi > last.midi) last.midi = n.midi;
      continue;
    }
    out.push({ ...n, start });
  }
  out.forEach((n, i) => {
    const next = out[i + 1]?.start ?? Infinity;
    let end = Math.max(to(n.end, Math.floor(n.end - 1e-6)), n.start + 0.25);
    // Players let go early: a short gap before the next note isn't a written rest.
    const room = next - n.start;
    if (next - end < Math.max(0.3, Math.min(room * 0.4, 0.5))) end = next;
    n.end = Math.min(end, next);
  });
  return out;
}
