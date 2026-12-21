// The "Import ABC" window: paste or open a file, pick a tune, preview what
// will happen, and hand the converted song text back.

import { abcToSong, splitTunes } from './abc.js';
import { parseSong } from './parser.js';
import { bestShift, countUnplayable, setTranspose } from './transpose.js';

const $ = id => document.getElementById(id);

export function createImportDialog(instrument, onImport) {
  const dialog = $('import-dialog');
  const source = $('abc-source');
  const picker = $('abc-tune');
  const report = $('abc-report');
  const submit = $('abc-import');
  let tunes = [];
  let result = null;

  function readTunes() {
    tunes = splitTunes(source.value);
    picker.replaceChildren(...tunes.map((t, i) => new Option(t.title, i)));
    $('abc-tune-row').hidden = tunes.length < 2;
    convert();
  }

  function convert() {
    result = null;
    submit.disabled = true;
    report.replaceChildren();
    const tune = tunes[picker.value || 0];
    if (!tune) return;

    const { text, warnings } = abcToSong(tune);
    const song = parseSong(text);
    const midis = notesOf(song);
    const looksLikeAbc = /^K:/m.test(tune.abc) || tune.abc.includes('|');
    if (!midis.length || !looksLikeAbc) {
      line('No notes found. Is this ABC notation?', 'error');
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
  source.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(readTunes, 200); });
  picker.addEventListener('change', convert);
  $('abc-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    source.value = await file.text();
    readTunes();
  });
  $('abc-cancel').addEventListener('click', () => dialog.close());
  submit.addEventListener('click', () => {
    if (!result) return;
    dialog.close();
    source.value = '';
    onImport(result);
  });

  return () => { readTunes(); dialog.showModal(); source.focus(); };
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
