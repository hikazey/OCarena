// Shifting a song up or down in semitones, and finding the shift that suits
// an instrument best.

const MAX_SHIFT = 36;
const HEADER = /^[ \t]*transpose[ \t]*:.*(?:\n|$)/gim;

/** Notes the instrument has no fingering for. */
export function countUnplayable(midis, instrument) {
  return midis.filter(m => !instrument.fingering(m)).length;
}

/**
 * The best shift for these (written) notes: as few unplayable notes as
 * possible, then the fewest sharps, then the smallest move.
 */
export function bestShift(midis, instrument) {
  let best = { shift: 0, score: [Infinity, Infinity, Infinity] };
  for (let shift = -MAX_SHIFT; shift <= MAX_SHIFT; shift++) {
    const moved = midis.map(m => m + shift);
    const sharps = moved.filter(m => instrument.fingering(m)?.name.includes('#')).length;
    const score = [countUnplayable(moved, instrument), sharps, Math.abs(shift)];
    if (isLess(score, best.score)) best = { shift, score };
  }
  return best.shift;
}

function isLess(a, b) {
  const i = a.findIndex((v, k) => v !== b[k]);
  return i >= 0 && a[i] < b[i];
}

/** Returns the song text with its `transpose:` header set (or removed, for 0). */
export function setTranspose(text, shift) {
  const n = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, shift));
  const lines = text.replace(/\r\n?/g, '\n').replace(HEADER, '').split('\n');
  if (n) {
    // After the last header line at the top of the song.
    let at = 0;
    lines.forEach((l, i) => { if (/^\s*[a-zA-Z]+\s*:/.test(l)) at = i + 1; });
    lines.splice(at, 0, `transpose: ${n}`);
  }
  return lines.join('\n');
}
