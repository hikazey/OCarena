// Turns a parsed song into beat positions for playback. All positions are in
// quarter notes from the start of the song. No audio or DOM in here.

export function buildTimeline(song) {
  const [count, unit] = song.meta.time;
  const step = 4 / unit;          // one metronome click
  const barLength = count * step;
  const measures = song.lines.flatMap(l => l.measures);

  const events = [];
  const clicks = [];
  const bars = [];
  let start = 0;

  measures.forEach((measure, i) => {
    // A short first bar is a pickup: it lands on the end of the bar, not beat 1.
    const isPickup = i === 0 && measures.length > 1 && measure.beats < barLength;
    const lead = isPickup ? barLength - measure.beats : 0;
    bars.push({ bar: measure.bar, start });

    let at = 0;
    for (const e of measure.events) {
      events.push({
        type: e.type, midi: e.midi, beats: e.beats, bar: measure.bar,
        start: start + at, posInBar: lead + at,
      });
      at += e.beats;
    }
    for (let p = Math.ceil(lead / step) * step; p < lead + measure.beats; p += step) {
      clicks.push({ beat: start + p - lead, accent: p % barLength === 0 });
    }
    start += measure.beats;
  });

  return { events, clicks, bars, step, barLength, total: start };
}

/** Index of the event sounding at a beat (clamped to the song). */
export function eventIndexAt(timeline, beat) {
  const { events } = timeline;
  let lo = 0;
  let hi = events.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (events[mid].start <= beat) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/**
 * Clicks that lead into an event: one full bar, plus the part of the event's
 * own bar that comes before it, so the count lines up with the barlines.
 */
export function countInClicks(timeline, event) {
  const { step, barLength } = timeline;
  const lead = barLength + event.posInBar;
  const clicks = [];
  for (let p = 0; p < lead; p += step) {
    clicks.push({ beat: event.start - lead + p, accent: p % barLength === 0 });
  }
  return { lead, clicks };
}
