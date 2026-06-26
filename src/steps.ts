import { cyclePattern, type Pattern, type PatternEvent } from "./pattern";

export interface StepSequenceOptions {
  /**
   * Number of equal slots in one cycle. Eight is a friendly default for game
   * loops: enough resolution for movement/audio cues without turning the UI
   * into a spreadsheet.
   */
  stepsPerCycle?: number;
  id?: string;
}

export interface StepTrigger<T> {
  value: T;
  repeats?: number;
  durationSteps?: number;
}

export type StepSlot<T> = T | StepTrigger<T> | null | false | undefined;

export function stepSequence<T>(
  slots: StepSlot<T>[],
  options: StepSequenceOptions = {},
): Pattern<T> {
  const stepsPerCycle = options.stepsPerCycle ?? slots.length;
  const sequenceId = options.id ?? hashSlots(slots);

  if (!Number.isInteger(stepsPerCycle) || stepsPerCycle <= 0) {
    throw new Error("stepsPerCycle must be a positive integer.");
  }

  return cyclePattern((cycle, cycleStartBeat, cycleBeats) => {
    const stepBeats = cycleBeats / stepsPerCycle;
    const events: PatternEvent<T>[] = [];

    slots.slice(0, stepsPerCycle).forEach((slot, stepIndex) => {
      const trigger = normalizeSlot(slot);

      if (!trigger) {
        return;
      }

      const repeats = normalizePositiveInteger(trigger.repeats ?? 1, "repeats");
      const durationSteps = normalizePositiveNumber(
        trigger.durationSteps ?? 1,
        "durationSteps",
      );
      const repeatBeats = stepBeats / repeats;

      // Repeats subdivide only this step. A UI can expose this as a "density"
      // menu without making the user learn `hat*4`-style mini-notation.
      for (let repeatIndex = 0; repeatIndex < repeats; repeatIndex += 1) {
        events.push({
          id: `steps:${sequenceId}:${cycle}:${stepIndex}:${repeatIndex}`,
          cycle,
          startBeat: cycleStartBeat + stepIndex * stepBeats + repeatIndex * repeatBeats,
          durationBeats: Math.min(stepBeats * durationSteps, repeatBeats),
          value: trigger.value,
        });
      }
    });

    return events;
  });
}

function normalizeSlot<T>(slot: StepSlot<T>): StepTrigger<T> | null {
  if (slot === null || slot === false || slot === undefined) {
    return null;
  }

  if (isStepTrigger(slot)) {
    return slot;
  }

  return { value: slot };
}

function isStepTrigger<T>(slot: T | StepTrigger<T>): slot is StepTrigger<T> {
  return (
    typeof slot === "object" &&
    slot !== null &&
    "value" in slot
  );
}

function normalizePositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return value;
}

function normalizePositiveNumber(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive finite number.`);
  }

  return value;
}

function hashSlots<T>(slots: StepSlot<T>[]): string {
  let hash = 5381;
  const serialized = JSON.stringify(slots);

  for (let index = 0; index < serialized.length; index += 1) {
    hash = (hash * 33) ^ serialized.charCodeAt(index);
  }

  return (hash >>> 0).toString(36);
}
