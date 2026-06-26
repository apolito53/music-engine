const NOTE_OFFSETS: Record<string, number> = {
  c: 0,
  "c#": 1,
  db: 1,
  d: 2,
  "d#": 3,
  eb: 3,
  e: 4,
  f: 5,
  "f#": 6,
  gb: 6,
  g: 7,
  "g#": 8,
  ab: 8,
  a: 9,
  "a#": 10,
  bb: 10,
  b: 11,
};

export function noteToFrequency(note: string | number): number {
  if (typeof note === "number") {
    return note;
  }

  const numeric = Number(note);

  if (Number.isFinite(numeric)) {
    return numeric;
  }

  const match = /^([a-gA-G])([#b]?)(-?[0-9]+)$/.exec(note.trim());

  if (!match) {
    throw new Error(`Invalid note "${note}". Use a pitch like c4, eb3, or 440.`);
  }

  const pitchClass = `${match[1].toLowerCase()}${match[2].toLowerCase()}`;
  const semitone = NOTE_OFFSETS[pitchClass];
  const octave = Number(match[3]);

  if (semitone === undefined || !Number.isFinite(octave)) {
    throw new Error(`Invalid note "${note}".`);
  }

  // MIDI note 69 is A4 at 440Hz. Each semitone is one twelfth of an octave, so
  // the frequency multiplier is 2 raised to semitones-from-A4 divided by 12.
  const midi = (octave + 1) * 12 + semitone;
  return 440 * 2 ** ((midi - 69) / 12);
}
