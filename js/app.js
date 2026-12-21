import { parseSong } from './parser.js';
import { loadInstrument } from './instrument.js';
import { renderSong } from './song-view.js';
import { midiToName } from './notes.js';
import { createPlayback } from './playback.js';
import { createImportDialog, notesOf, plural } from './import-dialog.js';
import { bestShift, countUnplayable, setTranspose } from './transpose.js';

const STORE = { song: 'ocarena.song', layout: 'ocarena.layout' };
const INSTRUMENT_URL = 'instruments/alto-c-12.json';
const SAMPLES = [
  { file: 'songs/ode-to-joy.txt', name: 'Ode to Joy' },
  { file: 'songs/chromatic.txt', name: 'Chromatic scale (fingering check)' },
];

const $ = id => document.getElementById(id);
const els = {
  viewTools: $('view-tools'),
  editTools: $('edit-tools'),
  viewSection: $('view'),
  editSection: $('edit'),
  title: $('song-title'),
  meta: $('song-meta'),
  banner: $('problems-banner'),
  song: $('song'),
  source: $('source'),
  problems: $('problems'),
  sample: $('sample'),
  layout: $('layout'),
};

let instrument;
let playback;
let text = '';
let layoutId = localStorage.getItem(STORE.layout) || 'outline';

async function init() {
  try {
    instrument = await loadInstrument(INSTRUMENT_URL);
    text = localStorage.getItem(STORE.song) ?? await fetchText(SAMPLES[0].file);
  } catch (err) {
    els.song.textContent = `${err.message}. Serve this folder over http (for example: python -m http.server).`;
    return;
  }
  els.source.value = text;
  playback = createPlayback(els.song);

  for (const s of SAMPLES) els.sample.append(new Option(s.name, s.file));

  els.layout.addEventListener('change', () => setLayout(els.layout.value));
  $('print').addEventListener('click', () => window.print());
  $('edit-btn').addEventListener('click', () => { location.hash = 'edit'; });
  $('done-btn').addEventListener('click', () => { location.hash = ''; });
  els.banner.addEventListener('click', () => { location.hash = 'edit'; });

  let timer;
  els.source.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      text = els.source.value;
      localStorage.setItem(STORE.song, text);
      showProblems();
    }, 200);
  });
  els.source.addEventListener('keydown', e => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      location.hash = '';
    }
  });

  els.sample.addEventListener('change', async () => {
    const file = els.sample.value;
    els.sample.value = '';
    if (!file) return;
    if (els.source.value.trim() && !confirm('Replace the current song with this sample?')) return;
    setText(await fetchText(file));
    showProblems();
  });

  const openImport = createImportDialog(instrument, song => {
    setText(song);
    location.hash = '';
  });
  $('import-btn').addEventListener('click', openImport);

  $('transpose-down').addEventListener('click', () => transpose(parseSong(text).meta.transpose - 1));
  $('transpose-up').addEventListener('click', () => transpose(parseSong(text).meta.transpose + 1));
  $('transpose-fit').addEventListener('click', () => transpose(bestShift(notesOf(parseSong(text)), instrument)));

  window.addEventListener('hashchange', route);
  setLayout(layoutId);
  route();
}

function setText(value) {
  text = value;
  els.source.value = value;
  localStorage.setItem(STORE.song, value);
}

function transpose(shift) {
  setText(setTranspose(text, shift));
  renderView();
}

function route() {
  const editing = location.hash === '#edit';
  els.viewSection.hidden = editing;
  els.viewTools.hidden = editing;
  els.editSection.hidden = !editing;
  els.editTools.hidden = !editing;
  document.body.classList.toggle('editing', editing);
  $('player').hidden = editing;
  if (editing) {
    playback.pause();
    showProblems();
    els.source.focus();
  } else {
    renderView();
  }
}

function renderView() {
  const song = parseSong(text);
  const title = song.meta.title || 'Untitled';
  els.title.textContent = title;
  document.title = `${title} · OCarena`;

  const [beats, unit] = song.meta.time;
  const { low, high } = instrument.range;
  els.meta.textContent =
    `\u2669 = ${song.meta.bpm} \u00B7 ${beats}/${unit} \u00B7 ${instrument.name} (${midiToName(low)}\u2013${midiToName(high)})`;

  const written = notesOf(song);
  const shift = song.meta.transpose;
  const unplayable = countUnplayable(written.map(m => m + shift), instrument);
  $('transpose-value').textContent = shift > 0 ? `+${shift}` : String(shift).replace('-', '\u2212');
  $('transpose-note').textContent = unplayable ? `${plural(unplayable, 'note')} out of range` : '';
  $('transpose-fit').disabled = !written.length;

  const n = song.errors.length;
  els.banner.hidden = n === 0;
  els.banner.textContent = `${n} problem${n === 1 ? '' : 's'} in the song text. Click to fix.`;

  playback.render(song, text, () => renderSong(els.song, song, instrument, layoutId));
}

function showProblems() {
  const song = parseSong(els.source.value);
  const items = [
    ...song.errors.map(p => ({ ...p, level: 'error' })),
    ...song.warnings.map(p => ({ ...p, level: 'warning' })),
  ].sort((a, b) => a.start - b.start);

  els.problems.replaceChildren();
  if (!items.length) {
    const ok = document.createElement('li');
    ok.className = 'ok';
    ok.textContent = 'No problems.';
    els.problems.append(ok);
    return;
  }
  for (const p of items) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = p.level;
    btn.textContent = `Line ${p.line}: ${p.message}`;
    btn.addEventListener('click', () => {
      els.source.focus();
      els.source.setSelectionRange(p.start, p.end);
    });
    li.append(btn);
    els.problems.append(li);
  }
}

function setLayout(id) {
  if (!instrument.layouts[id]) id = Object.keys(instrument.layouts)[0];
  layoutId = id;
  localStorage.setItem(STORE.layout, id);
  els.layout.value = id;
  if (location.hash !== '#edit') renderView();
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load ${url} (${res.status})`);
  return res.text();
}

init();
