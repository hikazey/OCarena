// Converts MusicXML (.musicxml, .xml, and compressed .mxl) to the song format.
// Each part of the score can be picked separately; its first voice is used.

import { expandRepeats, mergeSplitBars, newBar, writeSong } from './song-writer.js';

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const BARS_PER_LINE = 4;

/** Score text -> [{ label, title, convert }], one per part that has notes. */
export function readMusicXml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error("That file isn't valid MusicXML.");
  if (doc.querySelector('score-timewise')) throw new Error('That is an uncommon kind of MusicXML (timewise). Try exporting it again from MuseScore.');
  if (!doc.querySelector('score-partwise')) throw new Error("That XML file isn't sheet music.");

  const title = textOf(doc, 'work > work-title') || textOf(doc, 'movement-title') || 'Untitled';
  return [...doc.querySelectorAll('score-partwise > part')]
    .filter(p => p.querySelector('note > pitch'))
    .map((part, i) => {
      const info = [...doc.querySelectorAll('part-list > score-part')].find(p => p.id === part.id);
      return { label: (info && textOf(info, 'part-name')) || `Part ${i + 1}`, title, convert: () => convertPart(part, title) };
    });
}

function convertPart(part, title) {
  const s = { meter: null, bpm: null, warnings: new Set() };
  const voice = textOf(part.querySelector('note > pitch').parentNode, 'voice') || '1';
  const bars = [];
  let divisions = 1;
  let shift = 0; // for transposing instruments
  let barLength = 4;

  for (const measure of part.querySelectorAll(':scope > measure')) {
    const bar = newBar();
    const notes = [];
    let at = 0;
    let longest = 0;
    let onset = 0;

    for (const el of measure.children) {
      const beats = (num(el, 'duration') || 0) / divisions;
      if (el.tagName === 'attributes') {
        divisions = num(el, 'divisions') || divisions;
        if (el.querySelector('transpose')) {
          shift = (num(el, 'transpose > chromatic') || 0) + 12 * (num(el, 'transpose > octave-change') || 0);
        }
        const count = (textOf(el, 'time > beats') || '').split('+').reduce((sum, n) => sum + Number(n), 0);
        const unit = num(el, 'time > beat-type');
        if (count && unit) {
          if (!s.meter) s.meter = [count, unit];
          else if (s.meter.join() !== [count, unit].join()) s.warnings.add(`The time signature changes partway. The chart keeps ${s.meter.join('/')}, so some bars will be flagged.`);
          barLength = count * 4 / unit;
        }
      } else if (el.tagName === 'backup') {
        at -= beats;
      } else if (el.tagName === 'forward') {
        at += beats;
      } else if (el.tagName === 'barline') {
        readBarline(el, bar);
      } else if (el.tagName === 'note' && !el.querySelector(':scope > grace')) {
        const isChord = !!el.querySelector(':scope > chord');
        if (!isChord) { onset = at; at += beats; }
        const pitch = el.querySelector(':scope > pitch');
        if (pitch && !el.querySelector(':scope > cue') && (textOf(el, ':scope > voice') || '1') === voice) {
          const letter = textOf(pitch, 'step');
          const alter = Math.round(num(pitch, 'alter') || 0);
          const octave = num(pitch, 'octave');
          const written = 12 * (octave + 1) + PITCH[letter] + alter;
          const note = { type: 'note', midi: written + shift, beats, start: onset, tie: !!el.querySelector(':scope > tie[type="start"]') };
          if (!shift) Object.assign(note, { letter, alter, octave });
          const same = notes.findIndex(n => n.start === onset);
          if (same < 0) {
            notes.push(note);
          } else {
            s.warnings.add('Chords were reduced to their top note, since an ocarina plays one note at a time.');
            if (note.midi > notes[same].midi) notes[same] = note;
          }
        }
      }
      longest = Math.max(longest, at);

      const tempo = el.tagName === 'sound' ? el : el.querySelector(':scope > sound[tempo]');
      if (tempo?.getAttribute('tempo')) s.bpm ??= Number(tempo.getAttribute('tempo'));
      if (el.matches('sound[dacapo], sound[dalsegno], sound[tocoda]') || el.querySelector('sound[dacapo], sound[dalsegno], sound[tocoda]')) {
        s.warnings.add("This score has a D.C., D.S. or coda jump, which isn't written out. Check the order of the sections.");
      }
    }

    // Lay the notes end to end, with rests in the gaps.
    let filled = 0;
    for (const n of notes.sort((a, b) => a.start - b.start)) {
      if (n.start > filled + 1e-6) bar.events.push({ type: 'rest', beats: n.start - filled });
      const next = notes[notes.indexOf(n) + 1];
      if (next) n.beats = Math.min(n.beats, next.start - n.start);
      bar.events.push(n);
      filled = n.start + n.beats;
    }
    const end = longest || barLength;
    if (end > filled + 1e-6) bar.events.push({ type: 'rest', beats: end - filled });
    bar.lineBreak = bars.length % BARS_PER_LINE === BARS_PER_LINE - 1;
    bars.push(bar);
  }

  if (s.bpm) s.bpm = Math.round(Math.max(20, Math.min(400, s.bpm)));
  const length = s.meter ? s.meter[0] * 4 / s.meter[1] : 4;
  return { text: writeSong(title, s, mergeSplitBars(expandRepeats(bars), length)), warnings: [...s.warnings] };
}

function readBarline(el, bar) {
  const repeat = el.querySelector('repeat');
  if (repeat?.getAttribute('direction') === 'forward') bar.repeatStart = true;
  if (repeat?.getAttribute('direction') === 'backward') bar.repeatEnd = Number(repeat.getAttribute('times')) || 2;
  const ending = el.querySelector('ending');
  if (ending?.getAttribute('type') === 'start') {
    const numbers = (ending.getAttribute('number') || '').match(/\d+/g);
    if (numbers) bar.endingStart = numbers.map(Number);
  } else if (ending) {
    bar.sectionEnd = true;
  }
}

const textOf = (el, selector) => el.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() || '';
const num = (el, selector) => Number(textOf(el, selector)) || 0;

/** Gets the score out of a compressed .mxl file (a zip archive). */
export async function unpackMxl(buffer) {
  const files = readZip(buffer);
  const container = files.find(f => f.name === 'META-INF/container.xml');
  const path = container && /full-path="([^"]+)"/.exec(await container.text())?.[1];
  const score = files.find(f => f.name === path) || files.find(f => /\.(musicxml|xml)$/i.test(f.name) && !f.name.startsWith('META-INF'));
  if (!score) throw new Error('No sheet music found inside that file.');
  return score.text();
}

function readZip(buffer) {
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That .mxl file couldn't be opened.");
  const files = [];
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.push({
      name: decoder.decode(new Uint8Array(buffer, at + 46, nameLength)),
      text: () => {
        const data = new Blob([new Uint8Array(buffer, start, size)]);
        return method === 0 ? data.text() : new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      },
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}
