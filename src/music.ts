import { sequence } from "./notation";
import { stepSequence, type StepSequenceOptions, type StepSlot } from "./steps";
import type { Pattern } from "./pattern";

export interface BaseVoice {
  gain?: number;
  pan?: number;
  durationBeats?: number;
}

export interface SoundValue extends BaseVoice {
  type: "sound";
  name: string;
  playbackRate?: number;
}

export interface NoteValue extends BaseVoice {
  type: "note";
  pitch: string | number;
  waveform?: OscillatorType;
}

export type MusicValue = SoundValue | NoteValue;

export interface SoundStep extends Omit<Partial<SoundValue>, "type"> {
  name: string;
  repeats?: number;
  durationSteps?: number;
}

export interface NoteStep extends Omit<Partial<NoteValue>, "type"> {
  pitch: string | number;
  repeats?: number;
  durationSteps?: number;
}

export type SoundStepSlot = string | SoundStep | null | false | undefined;
export type NoteStepSlot = string | number | NoteStep | null | false | undefined;

export function sound(source: string): Pattern<SoundValue> {
  return sequence(source, (token) => ({
    type: "sound",
    name: token.value,
  }));
}

export function note(
  source: string,
  options: Omit<Partial<NoteValue>, "type" | "pitch"> = {},
): Pattern<NoteValue> {
  return sequence(source, (token) => ({
    type: "note",
    pitch: token.value,
    ...options,
  }));
}

export function createSoundPattern(
  slots: SoundStepSlot[],
  options: StepSequenceOptions = {},
): Pattern<SoundValue> {
  return stepSequence(
    slots.map((slot) => toSoundStepSlot(slot)),
    options,
  );
}

export function createNotePattern(
  slots: NoteStepSlot[],
  options: StepSequenceOptions = {},
): Pattern<NoteValue> {
  return stepSequence(
    slots.map((slot) => toNoteStepSlot(slot)),
    options,
  );
}

export const soundSteps = createSoundPattern;
export const noteSteps = createNotePattern;

function toSoundStepSlot(slot: SoundStepSlot): StepSlot<SoundValue> {
  if (slot === null || slot === false || slot === undefined) {
    return slot;
  }

  if (typeof slot === "string") {
    return { type: "sound", name: slot };
  }

  const { repeats, durationSteps, ...value } = slot;

  return {
    repeats,
    durationSteps,
    value: {
      type: "sound",
      ...value,
    },
  };
}

function toNoteStepSlot(slot: NoteStepSlot): StepSlot<NoteValue> {
  if (slot === null || slot === false || slot === undefined) {
    return slot;
  }

  if (typeof slot === "string" || typeof slot === "number") {
    return { type: "note", pitch: slot };
  }

  const { repeats, durationSteps, ...value } = slot;

  return {
    repeats,
    durationSteps,
    value: {
      type: "note",
      ...value,
    },
  };
}
