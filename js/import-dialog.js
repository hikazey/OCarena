// The Import window: paste ABC or open a music file, pick a tune or part, preview what
// will happen, and hand the converted song text back.

import { abcToSong, splitTunes } from './abc.js';
import { readMidi } from './midi.js';
import { readMusicXml, unpackMxl } from './musicxml.js';
import { parseSong } from './parser.js';
import { bestShift, countUnplayable, setTranspose } from './transpose.js';

const $ = id => document.getElementById(id);

export function createImportDialog(instrument, onImport) {
  const dialog = $('import-dialog');
  const source = $('abc-source');
  const picker = $('abc-tune');
  const report = $('abc-report');
  const submit = $('abc-import');
  let tunes = []; // [{ label, title, convert }]
  let result = null;

  function show(list) {
    tunes = list;
    picker.replaceChildren(...tunes.map((t, i) => new Option(t.label, i)));
    $('abc-tune-row').hidden = tunes.length < 2;
    convert();
  }

  function readAbc() {
    show(splitTunes(source.value).map(t => ({
      label: t.title,
      title: t.title,
      convert: () => {
        if (!/^K:/m.test(t.abc) && !t.abc.includes('|')) throw new Error("That doesn't look like ABC notation.");
        return abcToSong(t);
      },
    })));
  }

  /** Works out the format from the contents, since file extensions can mislead. */
  async function readFile(file) {
    const buffer = await file.arrayBuffer();
    const magic = String.fromCharCode(...new Uint8Array(buffer.slice(0, 4)));
    const name = file.name.replace(/\.[^.]*$/, '').replace(/_/g, ' ');
    source.value = '';
    if (!buffer.byteLength) throw new Error('That file is empty.');
    if (magic === 'MThd') return show(readMidi(buffer, name));
    let text;
    if (magic.startsWith('PK')) {
      text = await unpackMxl(buffer);
    } else {
      const start = new Uint8Array(buffer.slice(0, 2));
      const utf16 = start[0] === 0xff && start[1] === 0xfe ? 'utf-16le' : start[0] === 0xfe && start[1] === 0xff ? 'utf-16be' : 'utf-8';
      text = new TextDecoder(utf16).decode(buffer);
    }
    if (/^\s*</.test(text)) {
      const parts = readMusicXml(text);
      if (!parts.length) throw new Error('No notes found in that file.');
      return show(parts.map(p => ({ ...p, title: p.title === 'Untitled' ? name : p.title })));
    }
    source.value = text;
    return readAbc();
  }

  function convert() {
    result = null;
    submit.disabled = true;
    report.replaceChildren();
    const tune = tunes[picker.value || 0];
    if (!tune) return;

    let converted;
    try {
      converted = tune.convert();
    } catch (err) {
      line(err.message, 'error');
      return;
    }
    const { warnings } = converted;
    const text = converted.text.replace(/^title: Untitled$/m, () => `title: ${tune.title}`);
    const song = parseSong(text);
    const midis = notesOf(song);
    if (!midis.length) {
      line('No notes found.', 'error');
      return;
    }

    const bars = song.lines.flatMap(l => l.measures).length;
    line(`${tune.title}: ${plural(bars, 'bar')}, ${midis.length} notes`, 'title');

    const before = countUnplayable(midis, instrument);
    const shift = before ? bestShift(midis, instrument) : 0;
    if (!before) {
      line('Every note fits your ocarina.');
    } else {
      const after = countUnplayable(midis.map(m => m + shift), instrument);
      if (shift) line(`${plural(before, 'note')} out of range, so it will be moved ${describeShift(shift)}.`);
      if (after) line(`${plural(after, 'note')} won't fit in any key. They'll be marked in red.`, 'warning');
      else line('After that, every note fits your ocarina.');
    }
    for (const w of warnings) line(w, 'warning');

    result = setTranspose(text, shift);
    submit.disabled = false;
  }

  function line(text, className = '') {
    report.append(Object.assign(document.createElement('li'), { textContent: text, className }));
  }

  let timer;
  source.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(readAbc, 200); });
  picker.addEventListener('change', convert);
  $('abc-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      await readFile(file);
    } catch (err) {
      show([]);
      line(err.message, 'error');
    }
  });
  $('abc-cancel').addEventListener('click', () => dialog.close());
  submit.addEventListener('click', () => {
    if (!result) return;
    dialog.close();
    source.value = '';
    onImport(result);
  });

  return () => { readAbc(); dialog.showModal(); source.focus(); };
}

/** Written pitches (before the song's own transpose), one per struck note. */
export function notesOf(song) {
  return song.lines.flatMap(l => l.measures).flatMap(m => m.events)
    .filter(e => e.type === 'note' && !e.tied).map(e => e.midi - song.meta.transpose);
}

export function describeShift(n) {
  const size = Math.abs(n);
  const octaves = Math.floor(size / 12);
  const rest = size % 12;
  const parts = [];
  if (octaves) parts.push(plural(octaves, 'octave'));
  if (rest) parts.push(plural(rest, 'semitone'));
  return `${n > 0 ? 'up' : 'down'} ${parts.join(' and ')}`;
}

export function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }
