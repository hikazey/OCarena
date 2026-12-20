// Fingering check sheet: every note the instrument plays, with a place to
// record what the tuner says. Results are kept in localStorage and can be
// copied as plain text.

import { loadInstrument } from './instrument.js';
import { renderDiagram } from './diagram.js';
import { midiToName } from './notes.js';

const INSTRUMENT_URL = 'instruments/alto-c-12.json';
const STATUSES = [
  { id: 'ok', label: 'In tune' },
  { id: 'sharp', label: 'Sharp' },
  { id: 'flat', label: 'Flat' },
  { id: 'wrong', label: 'Wrong note' },
];

const $ = id => document.getElementById(id);
let instrument;
let results;
let storeKey;

async function init() {
  instrument = await loadInstrument(INSTRUMENT_URL);
  storeKey = `ocarena.check.${instrument.id}`;
  results = JSON.parse(localStorage.getItem(storeKey) || '{}');

  $('inst-name').textContent = instrument.name;
  $('hole-map').append(holeMap());
  renderCards();
  updateProgress();

  document.querySelectorAll('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    $('cards').classList.toggle('only-unsure', btn.dataset.filter === 'check');
  }));
  $('print').addEventListener('click', () => window.print());
  $('copy').addEventListener('click', copyResults);
}

function notes() {
  const list = [];
  for (let m = instrument.range.low; m <= instrument.range.high; m++) {
    const f = instrument.fingering(m);
    if (f) list.push({ midi: m, name: midiToName(m), f });
  }
  return list;
}

function renderCards() {
  const cards = $('cards');
  cards.replaceChildren();
  for (const { name, f } of notes()) {
    const card = document.createElement('article');
    card.className = 'card' + (f.check ? ' unsure' : '');
    card.dataset.note = name;

    const head = document.createElement('div');
    head.className = 'card-head';
    head.innerHTML = `<h2>${name}</h2>` + (f.check ? '<span class="badge">Unsure, check first</span>' : '');

    const words = document.createElement('p');
    words.className = 'words';
    words.textContent = inWords(f);

    const note = document.createElement('p');
    note.className = 'source-note';
    note.textContent = f.note;
    note.hidden = !f.note;

    const statusRow = document.createElement('div');
    statusRow.className = 'status';
    for (const s of STATUSES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.status = s.id;
      b.textContent = s.label;
      b.addEventListener('click', () => {
        const r = get(name);
        r.status = r.status === s.id ? '' : s.id;
        save(name, r);
        paint(card, r);
      });
      statusRow.append(b);
    }

    const heard = document.createElement('input');
    heard.type = 'text';
    heard.placeholder = 'Tuner reading, e.g. D +12';
    heard.setAttribute('aria-label', `Tuner reading for ${name}`);
    heard.value = get(name).heard || '';
    heard.addEventListener('input', () => {
      const r = get(name);
      r.heard = heard.value;
      save(name, r);
    });

    card.append(head, renderDiagram(instrument, 'outline', f, name), words, note, statusRow, heard);
    paint(card, get(name));
    cards.append(card);
  }
}

/** The outline with every hole open and lettered: I M R P fingers, T thumbs, s subholes. */
function holeMap() {
  const state = Object.fromEntries(instrument.holes.map(h => [h.id, 'open']));
  const svg = renderDiagram(instrument, 'outline', { state, note: '' }, 'Hole map');
  svg.classList.add('hole-map-svg');
  const pos = instrument.layouts.outline.holes;
  for (const h of instrument.holes) {
    const p = pos[h.id];
    if (!p) continue;
    const word = h.label.split(' ')[1];
    const letter = h.kind === 'sub' ? 's' : word[0].toUpperCase();
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    const small = p.r < 6;
    t.setAttribute('x', small ? p.x + p.r + 3.5 : p.x);
    t.setAttribute('y', small ? p.y + 2.5 : p.y + 2.6);
    t.setAttribute('text-anchor', small ? 'start' : 'middle');
    t.setAttribute('class', 'map-label');
    t.textContent = letter;
    svg.append(t);
  }
  return svg;
}

/** Plain-English fingering, phrased from whichever side is shorter. */
function inWords(f) {
  // Main holes (top + thumbs) are described first; subholes only when used.
  const main = instrument.holes.filter(h => h.kind !== 'sub');
  const subs = instrument.holes.filter(h => h.kind === 'sub');
  const pick = (hs, s) => hs.filter(h => f.state[h.id] === s).map(h => h.label);
  const closed = pick(main, 'closed');
  const half = pick(main, 'half');
  const open = pick(main, 'open');

  const parts = [];
  if (!closed.length && !half.length) parts.push('Lift every finger: all holes open.');
  else if (!open.length && !half.length) parts.push('Cover all ten main holes, including both thumbs.');
  else if (!open.length) parts.push(`Cover all the main holes, but only half-cover the ${list(half)}.`);
  else if (open.length <= closed.length) parts.push(`Cover all the main holes except the ${list(open)}.`);
  else parts.push(`Cover only the ${list(closed)}.`);
  if (half.length && open.length) parts.push(`Half-cover the ${list(half)}.`);

  const side = label => label.split(' ')[0];
  const subClosed = pick(subs, 'closed').map(side);
  const subHalf = pick(subs, 'half').map(side);
  if (subClosed.length) {
    parts.push(`Then slide your ${list(subClosed)} middle finger${subClosed.length > 1 ? 's' : ''} forward so ${subClosed.length > 1 ? 'each also seals its' : 'it also seals its'} subhole.`);
  }
  if (subHalf.length) {
    parts.push(`Slide your ${list(subHalf)} middle finger only partway, so its subhole is half covered.`);
  }
  return parts.join(' ');
}

function list(items) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

function get(name) {
  return { ...(results[name] || {}) };
}

function save(name, r) {
  results[name] = r;
  localStorage.setItem(storeKey, JSON.stringify(results));
  updateProgress();
}

function paint(card, r) {
  card.querySelectorAll('[data-status]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.status === r.status)));
  card.dataset.status = r.status || '';
}

function updateProgress() {
  const all = notes();
  const done = all.filter(n => results[n.name]?.status).length;
  $('progress').textContent = `${done} of ${all.length} checked`;
}

async function copyResults() {
  const label = Object.fromEntries(STATUSES.map(s => [s.id, s.label.toLowerCase()]));
  const lines = [`OCarena fingering check: ${instrument.name}`];
  const unchecked = [];
  for (const { name } of notes()) {
    const r = results[name] || {};
    if (!r.status && !r.heard) { unchecked.push(name); continue; }
    lines.push(`${name}: ${r.status ? label[r.status] : 'no verdict'}${r.heard ? ` (tuner: ${r.heard})` : ''}`);
  }
  if (unchecked.length) lines.push(`Not checked: ${unchecked.join(' ')}`);
  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    toast('Results copied. Paste them into the chat.');
  } catch {
    prompt('Copy these results:', text);
  }
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2500);
}

init();
