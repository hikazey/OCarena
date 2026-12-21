// Lays out a parsed song: one cell per note, a fingering diagram under each name.

import { renderDiagram } from './diagram.js';
import { durationGlyph } from './duration-glyph.js';

export function renderSong(container, song, instrument, layoutId) {
  container.replaceChildren();

  for (const line of song.lines) {
    const lineEl = div('line');
    for (const measure of line.measures) {
      const measureEl = div('measure');
      measureEl.dataset.bar = measure.bar;
      for (const event of measure.events) measureEl.append(renderEvent(event, instrument, layoutId));
      lineEl.append(measureEl);
    }
    container.append(lineEl);
  }

  if (!song.lines.length) {
    const empty = div('empty');
    empty.textContent = 'No notes yet. Press Edit to write a song.';
    container.append(empty);
  }
}

function renderEvent(event, instrument, layoutId) {
  const cell = div(`event ${event.type}`);
  const name = div('name');
  const dur = div('dur');

  if (event.type === 'rest') {
    name.textContent = 'rest';
    const mark = div('rest-mark');
    mark.append(durationGlyph(event.durToken, true));
    cell.append(name, mark, dur);
    return cell;
  }

  name.textContent = event.name;
  if (event.tied) {
    cell.classList.add('tied');
    name.append(Object.assign(document.createElement('span'), { className: 'hold', textContent: ' hold' }));
  }
  dur.append(durationGlyph(event.durToken, false));

  const fingering = instrument.fingering(event.midi);
  let figure;
  if (fingering) {
    figure = renderDiagram(instrument, layoutId, fingering, event.name);
  } else {
    cell.classList.add('out-of-range');
    figure = div('missing');
    const { low, high } = instrument.range;
    const why = event.midi < low ? 'too low' : event.midi > high ? 'too high' : 'no fingering';
    figure.innerHTML = `<span class="q">?</span><span class="why">${why}</span>`;
    figure.title = why === 'no fingering'
      ? `No fingering for ${event.name} on this ocarina`
      : `${event.name} is outside this ocarina's range`;
  }
  cell.append(name, figure, dur);
  return cell;
}

function div(className) {
  const d = document.createElement('div');
  d.className = className;
  return d;
}
