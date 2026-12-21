// The playback bar: play/pause, switches and speed, plus the note highlight
// and auto-scroll that follow the player.

import { buildTimeline, eventIndexAt } from './timeline.js';
import { Player } from './player.js';

const STORE = 'ocarena.playback';
const DEFAULTS = { speed: 100, volume: 85, countIn: true, metronome: false, tone: true, scroll: true };
const MANUAL_SCROLL_MS = 2500; // leave the page alone this long after the user scrolls

const $ = id => document.getElementById(id);

export function createPlayback(container) {
  const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  const playBtn = $('play');
  const speedInput = $('speed');
  const position = $('position');
  const player = new Player({ onEnd: () => { cursor = 0; update(); } });

  let timeline = null;
  let songKey = null;
  let bpm = 100;
  let cursor = 0;       // event index: playing now, or where Play will start
  let cells = [];
  let rows = [];        // [{ beat, y }] top of each visual row of music
  let highlighted = null;
  let scrollY = 0;
  let manualUntil = 0;
  let raf = 0;

  // ---- Song ----

  /**
   * Draws the song with `draw`, then hooks up to the new cells. If the song text
   * hasn't changed (only the diagram style has), it keeps playing and the music
   * you're looking at stays at the same height on screen.
   */
  function render(song, key, draw) {
    const restore = key === songKey ? holdPlace() : null;
    draw();
    attach(song, key);
    restore?.();
  }

  function holdPlace() {
    const top = window.scrollY;
    if (player.playing && following()) {
      const beat = heardBeat();
      const offset = top - scrollTarget(beat);
      return () => {
        scrollY = Math.max(scrollTarget(beat) + offset, 0);
        window.scrollTo(0, scrollY);
      };
    }
    const index = cells.findIndex(c => c.getBoundingClientRect().bottom > 60); // below the toolbar
    if (index < 0 || top === 0) return () => window.scrollTo(0, top);
    const y = cells[index].getBoundingClientRect().top;
    return () => window.scrollTo(0, window.scrollY + cells[index].getBoundingClientRect().top - y);
  }

  function attach(song, key) {
    if (key !== songKey) {
      timeline = buildTimeline(song);
      bpm = song.meta.bpm;
      songKey = key;
      cursor = 0;
      player.load(timeline, bpm);
    }
    cells = [...container.querySelectorAll('.event')];
    highlighted = null;
    measureRows();
    update();
  }

  function measureRows() {
    rows = [];
    container.querySelectorAll('.measure').forEach((el, i) => {
      const y = el.getBoundingClientRect().top + window.scrollY;
      if (!rows.length || Math.abs(y - rows[rows.length - 1].y) > 1) rows.push({ beat: timeline.bars[i].start, y });
    });
  }

  // ---- Transport ----

  function play(index = cursor) {
    if (!timeline?.events.length) return;
    cursor = index;
    scrollY = window.scrollY;
    manualUntil = 0;
    player.play(index);
    update();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    if (player.playing) cursor = player.pause();
    update();
  }

  function restart() {
    const wasPlaying = player.playing;
    pause();
    cursor = 0;
    if (wasPlaying) play();
    else { update(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }

  function toggle() { player.playing ? pause() : play(); }

  // ---- Following along ----

  function frame() {
    if (!player.playing) return;
    const beat = heardBeat();
    const index = eventIndexAt(timeline, beat);
    if (index !== cursor || !highlighted) { cursor = index; update(); }
    if (following()) follow(beat);
    else scrollY = window.scrollY;
    raf = requestAnimationFrame(frame);
  }

  const following = () => settings.scroll && performance.now() > manualUntil;

  /** The playing position, held on the first note during the count-in. */
  const heardBeat = () => Math.max(player.beat, timeline.events[cursor].start);

  /** Glide with the music, at the song's own pace. */
  function follow(beat) {
    scrollY += (scrollTarget(beat) - scrollY) * 0.08;
    window.scrollTo(0, scrollY);
  }

  /** The scroll position that puts the current row a third of the way down. */
  function scrollTarget(beat) {
    let i = rows.length - 1;
    while (i > 0 && rows[i].beat > beat) i--;
    const here = rows[i];
    const next = rows[i + 1];
    let y = here.y;
    if (next) y += (next.y - here.y) * (beat - here.beat) / (next.beat - here.beat);
    const max = document.documentElement.scrollHeight - window.innerHeight;
    return Math.min(Math.max(y - window.innerHeight / 3, 0), max);
  }

  // ---- Display ----

  function update() {
    const cell = cells[cursor] || null;
    if (cell !== highlighted) {
      highlighted?.classList.remove('current');
      cell?.classList.add('current');
      highlighted = cell;
    }
    const empty = !timeline?.events.length;
    playBtn.disabled = empty;
    playBtn.textContent = player.playing ? 'Pause' : 'Play';
    position.textContent = empty ? '' : `Bar ${timeline.events[cursor].bar} of ${timeline.bars.length}`;
    $('speed-label').textContent = `${settings.speed}% · ${Math.round(bpm * settings.speed / 100)} bpm`;
  }

  function save() { localStorage.setItem(STORE, JSON.stringify(settings)); }

  // ---- Controls ----

  playBtn.addEventListener('click', toggle);
  $('restart').addEventListener('click', restart);

  speedInput.value = settings.speed;
  player.setSpeed(settings.speed / 100);
  speedInput.addEventListener('input', () => {
    settings.speed = Number(speedInput.value);
    player.setSpeed(settings.speed / 100);
    save();
    update();
  });

  const volumeInput = $('volume');
  volumeInput.value = settings.volume;
  player.setVolume(settings.volume / 100);
  volumeInput.addEventListener('input', () => {
    settings.volume = Number(volumeInput.value);
    player.setVolume(settings.volume / 100);
    save();
  });

  document.querySelectorAll('[data-switch]').forEach(btn => {
    const name = btn.dataset.switch;
    const show = () => btn.setAttribute('aria-pressed', String(settings[name]));
    if (name in player.on) player.setSwitch(name, settings[name]);
    show();
    btn.addEventListener('click', () => {
      settings[name] = !settings[name];
      if (name in player.on) player.setSwitch(name, settings[name]);
      save();
      show();
    });
  });

  // Click a note to start there.
  container.addEventListener('click', e => {
    const index = cells.indexOf(e.target.closest('.event'));
    if (index < 0) return;
    if (player.playing) play(index);
    else { cursor = index; update(); }
  });

  // Space plays and pauses, unless a control has keyboard focus.
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.repeat || $('player').hidden) return;
    if (e.target.closest('button, select, textarea, a, input')) return;
    e.preventDefault();
    toggle();
  });
  // Give Space back to the player after a mouse click on the bar.
  $('player').addEventListener('pointerup', () => setTimeout(() => document.activeElement?.blur()));

  const manual = () => { manualUntil = performance.now() + MANUAL_SCROLL_MS; };
  window.addEventListener('wheel', manual, { passive: true });
  window.addEventListener('touchmove', manual, { passive: true });
  window.addEventListener('resize', () => { if (timeline) measureRows(); });

  return { render, pause };
}
