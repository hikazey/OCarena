// The Songs screen: open, edit, copy and delete songs, plus backup and restore.

import * as library from './library.js';
import { notesOf, plural } from './import-dialog.js';
import { parseSong } from './parser.js';
import { toast } from './toast.js';
import { countUnplayable } from './transpose.js';

const SEARCH_FROM = 8; // show the search box once there are this many songs
const $ = id => document.getElementById(id);

export function createSongsView({ instrument, open, currentId, onRemoved }) {
  const listEl = $('song-list');
  const search = $('song-search');

  function render() {
    const songs = library.list().map(s => ({ ...s, song: parseSong(s.text) }));
    search.hidden = songs.length < SEARCH_FROM;
    if (search.hidden) search.value = '';
    const query = search.value.trim().toLowerCase();
    const shown = songs.filter(s => titleOf(s.song).toLowerCase().includes(query));

    listEl.replaceChildren(...shown.map(row));
    $('songs-empty').hidden = shown.length > 0;
    $('songs-empty').textContent = songs.length
      ? 'No songs match that search.'
      : 'No songs yet. Start a new one, import an ABC tune, or add a sample.';
  }

  function row({ id, text, song }) {
    const title = titleOf(song);
    const li = document.createElement('li');
    li.classList.toggle('open', id === currentId());

    const main = button('', () => open(id));
    main.className = 'song-open';
    main.append(
      Object.assign(document.createElement('span'), { className: 'song-name', textContent: title }),
      Object.assign(document.createElement('span'), { className: 'song-info', textContent: describe(song) }),
    );

    const edit = button('Edit', () => open(id, { edit: true }), `Edit ${title}`);
    const copy = button('Copy', () => {
      attempt(() => library.add(withTitle(text, `${title} (copy)`)));
      render();
    }, `Make a copy of ${title}`);
    const del = button('Delete', () => {
      const saved = library.get(id);
      const wasCurrent = id === currentId();
      library.remove(id);
      onRemoved(id);
      render();
      toast(`Deleted "${title}".`, 'Undo', () => {
        library.save(id, saved.text, saved.used);
        if (wasCurrent) library.setCurrent(id);
        render();
      });
    }, `Delete ${title}`);

    li.append(main, edit, copy, del);
    return li;
  }

  function describe(song) {
    const notes = notesOf(song).map(m => m + song.meta.transpose);
    if (!notes.length) return 'No notes yet';
    const bars = song.lines.flatMap(l => l.measures).length;
    const out = countUnplayable(notes, instrument);
    return [
      plural(bars, 'bar'), song.meta.time.join('/'), `${song.meta.bpm} bpm`,
      ...(out ? [`${plural(out, 'note')} out of range`] : []),
    ].join(' \u00B7 ');
  }

  search.addEventListener('input', render);

  $('backup').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([library.toBackup()], { type: 'application/json' }));
    const date = new Date().toLocaleDateString('sv'); // YYYY-MM-DD, local time
    Object.assign(document.createElement('a'), { href: url, download: `ocarena-songs-${date}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });

  $('restore-btn').addEventListener('click', () => $('restore-file').click());
  $('restore-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const json = await file.text();
    attempt(() => {
      const { added, skipped } = library.restore(json);
      toast(`Added ${plural(added, 'song')}.` + (skipped ? ` Skipped ${skipped} you already have.` : ''));
    });
    render();
  });

  return { render };
}

/** Runs something that writes to storage, and says so if it fails. */
export function attempt(action) {
  try {
    return action();
  } catch (err) {
    toast(err.name === 'QuotaExceededError'
      ? "This browser's storage is full, so that wasn't saved. Back up, then delete some songs."
      : err.message);
    return null;
  }
}

function titleOf(song) { return song.meta.title || 'Untitled'; }

function withTitle(text, title) {
  const header = /^[ \t]*title[ \t]*:.*$/im;
  return header.test(text) ? text.replace(header, () => `title: ${title}`) : `title: ${title}\n${text}`;
}

function button(label, onClick, ariaLabel) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
  b.addEventListener('click', onClick);
  return b;
}
