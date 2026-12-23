import { parseSong } from './parser.js';
import { loadInstrument } from './instrument.js';
import { renderSong } from './song-view.js';
import * as library from './library.js';
import { midiToName } from './notes.js';
import { createPlayback } from './playback.js';
import { createImportDialog, notesOf, plural } from './import-dialog.js';
import { attempt, createSongsView } from './songs-view.js';
import { bestShift, countUnplayable, setTranspose } from './transpose.js';

const STORE = { layout: 'ocarena.layout' };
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
let songsView;
let songId = null; // null when no song is open
let text = '';
let layoutId = localStorage.getItem(STORE.layout) || 'outline';

async function init() {
  try {
    instrument = await loadInstrument(INSTRUMENT_URL);
    if (library.isNew()) library.setCurrent(library.add(await fetchText(SAMPLES[0].file)).id);
    library.migrate();
  } catch (err) {
    els.song.textContent = `${err.message}. Serve this folder over http (for example: python -m http.server).`;
    return;
  }
  const first = library.getCurrent() || library.list()[0];
  if (first) load(first);

  playback = createPlayback(els.song);
  songsView = createSongsView({
    instrument,
    open: openSong,
    currentId: () => songId,
    onRemoved: id => { if (id === songId) songId = null; },
  });

  for (const s of SAMPLES) els.sample.append(new Option(s.name, s.file));

  els.layout.addEventListener('change', () => setLayout(els.layout.value));
  $('print').addEventListener('click', () => window.print());
  $('songs-btn').addEventListener('click', () => go('songs'));
  $('edit-btn').addEventListener('click', () => go('edit'));
  $('done-btn').addEventListener('click', () => go(''));
  els.banner.addEventListener('click', () => go('edit'));

  let timer;
  els.source.addEventListener('input', () => {
    text = els.source.value;
    store();
    clearTimeout(timer);
    timer = setTimeout(showProblems, 200);
  });
  els.source.addEventListener('keydown', e => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      go('');
    }
  });

  $('new-song').addEventListener('click', () => addSong('title: New song\nbpm: 100\ntime: 4/4\n\n', { edit: true }));
  els.sample.addEventListener('change', async () => {
    const file = els.sample.value;
    els.sample.value = '';
    if (!file) return;
    const sample = await fetchText(file);
    const existing = library.list().find(s => s.text === sample);
    if (existing) openSong(existing.id);
    else addSong(sample);
  });

  const openImport = createImportDialog(instrument, song => addSong(song));
  document.querySelectorAll('[data-import]').forEach(b => b.addEventListener('click', openImport));

  $('transpose-down').addEventListener('click', () => transpose(parseSong(text).meta.transpose - 1));
  $('transpose-up').addEventListener('click', () => transpose(parseSong(text).meta.transpose + 1));
  $('transpose-fit').addEventListener('click', () => transpose(bestShift(notesOf(parseSong(text)), instrument)));

  window.addEventListener('hashchange', route);
  setLayout(layoutId);
  route();
}

// ---- Songs ----

function load(song) {
  songId = song.id;
  text = song.text;
  els.source.value = text;
  library.setCurrent(songId);
}

function openSong(id, { edit = false } = {}) {
  const song = library.get(id);
  if (!song) { songsView.render(); return; } // deleted in another tab
  load(song);
  store(); // marks it as the latest used
  window.scrollTo(0, 0);
  go(edit ? 'edit' : '');
}

function addSong(value, options) {
  const song = attempt(() => library.add(value));
  if (song) openSong(song.id, options);
}

function store() {
  if (songId) attempt(() => library.save(songId, text));
}

function transpose(shift) {
  text = setTranspose(text, shift);
  els.source.value = text;
  store();
  renderView();
}

// ---- Screens ----

/** Switches screen: '' (song), 'edit' or 'songs'. */
function go(screen) {
  if (location.hash.slice(1) === screen) route();
  else location.hash = screen;
}

function route() {
  let screen = ['edit', 'songs'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'view';
  if (!songId) screen = 'songs'; // nothing to show or edit
  els.viewSection.hidden = els.viewTools.hidden = $('player').hidden = screen !== 'view';
  els.editSection.hidden = els.editTools.hidden = screen !== 'edit';
  $('songs').hidden = $('songs-tools').hidden = screen !== 'songs';
  document.body.classList.toggle('viewing', screen === 'view');
  if (screen !== 'view') playback.pause();

  if (screen === 'edit') {
    showProblems();
    els.source.focus();
  } else if (screen === 'songs') {
    document.title = 'Songs \u00B7 OCarena';
    songsView.render();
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

  playback.render(song, `${songId}\n${text}`, () => renderSong(els.song, song, instrument, layoutId));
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
  if (!els.viewSection.hidden && songId) renderView();
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load ${url} (${res.status})`);
  return res.text();
}

init();
