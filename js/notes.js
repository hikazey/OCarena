// Pitch helpers shared by the parser and instrument loader.

const PITCH_CLASS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const NOTE_RE = /^([A-Ga-g])([#b]?)(-?\d)$/;

/** "C#5" / "Bb5" / "e5" -> MIDI number, or null if not a valid note name. */
export function noteToMidi(name) {
  const m = NOTE_RE.exec(name);
  if (!m) return null;
  const pc = PITCH_CLASS[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 12 * (Number(m[3]) + 1) + pc;
}

/** MIDI number -> sharp spelling, e.g. 61 -> "C#4". */
export function midiToName(midi) {
  return SHARP_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

/** Normalise the letter case of a typed note: "c#5" -> "C#5", "bb5" -> "Bb5". */
export function prettyNote(name) {
  const m = NOTE_RE.exec(name);
  return m ? m[1].toUpperCase() + m[2] + m[3] : name;
}
