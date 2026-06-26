export interface BeatRange {
  startBeat: number;
  endBeat: number;
}

export interface PatternContext {
  cycleBeats: number;
}

export interface PatternEvent<T> {
  id: string;
  cycle: number;
  startBeat: number;
  durationBeats: number;
  value: T;
}

export type PatternSource<T> = (
  range: BeatRange,
  context: PatternContext,
) => PatternEvent<T>[];

export const DEFAULT_PATTERN_CONTEXT: PatternContext = Object.freeze({
  cycleBeats: 4,
});

/**
 * A Pattern is deliberately pure: it does not know about audio, clocks, or
 * playback state. It only answers "which events exist inside this beat range?"
 */
export class Pattern<T> {
  constructor(private readonly source: PatternSource<T>) {}

  query(
    startBeat: number,
    endBeat: number,
    context: PatternContext = DEFAULT_PATTERN_CONTEXT,
  ): PatternEvent<T>[] {
    if (!Number.isFinite(startBeat) || !Number.isFinite(endBeat)) {
      throw new Error("Pattern query bounds must be finite beat values.");
    }

    if (endBeat <= startBeat) {
      return [];
    }

    const normalizedContext = normalizeContext(context);
    const range = { startBeat, endBeat };

    // Pattern sources are allowed to render a little more than requested, which
    // keeps cycle-based helpers simple. `query` owns the final trim and sort.
    return this.source(range, normalizedContext)
      .filter((event) => overlaps(event, range))
      .sort((a, b) => a.startBeat - b.startBeat || a.id.localeCompare(b.id));
  }

  map<U>(
    mapper: (value: T, event: PatternEvent<T>) => U,
  ): Pattern<U> {
    return new Pattern((range, context) =>
      this.query(range.startBeat, range.endBeat, context).map((event) => ({
        ...event,
        value: mapper(event.value, event),
      })),
    );
  }

  filter(predicate: (value: T, event: PatternEvent<T>) => boolean): Pattern<T> {
    return new Pattern((range, context) =>
      this.query(range.startBeat, range.endBeat, context).filter((event) =>
        predicate(event.value, event),
      ),
    );
  }

  with<TObject extends object>(
    this: Pattern<TObject>,
    patch:
      | Partial<TObject>
      | ((value: TObject, event: PatternEvent<TObject>) => Partial<TObject>),
  ): Pattern<TObject> {
    return this.map((value, event) => ({
      ...value,
      ...(typeof patch === "function" ? patch(value, event) : patch),
    }));
  }

  fast(factor: number): Pattern<T> {
    if (factor <= 0 || !Number.isFinite(factor)) {
      throw new Error("Pattern.fast expects a positive finite factor.");
    }

    // Speeding up means querying a wider source range, then compressing the
    // returned event positions back into the caller's beat space.
    return new Pattern((range, context) =>
      this.query(range.startBeat * factor, range.endBeat * factor, context).map(
        (event) => ({
          ...event,
          id: `fast:${factor}:${event.id}`,
          cycle: Math.floor(event.startBeat / factor / context.cycleBeats),
          startBeat: event.startBeat / factor,
          durationBeats: event.durationBeats / factor,
        }),
      ),
    );
  }

  slow(factor: number): Pattern<T> {
    if (factor <= 0 || !Number.isFinite(factor)) {
      throw new Error("Pattern.slow expects a positive finite factor.");
    }

    // Slowing down is the inverse of `fast`: query less source time, then
    // stretch event starts and durations into the caller's beat space.
    return new Pattern((range, context) =>
      this.query(range.startBeat / factor, range.endBeat / factor, context).map(
        (event) => ({
          ...event,
          id: `slow:${factor}:${event.id}`,
          cycle: Math.floor((event.startBeat * factor) / context.cycleBeats),
          startBeat: event.startBeat * factor,
          durationBeats: event.durationBeats * factor,
        }),
      ),
    );
  }

  every(cycleInterval: number, transform: (pattern: Pattern<T>) => Pattern<T>): Pattern<T> {
    const interval = Math.max(1, Math.floor(cycleInterval));
    const transformed = transform(this);

    return new Pattern((range, context) => {
      const result: PatternEvent<T>[] = [];
      // Include a neighboring cycle on each side so transformed patterns that
      // stretch or shift events still get trimmed correctly by `query`.
      const firstCycle = Math.floor(range.startBeat / context.cycleBeats) - 1;
      const lastCycle = Math.floor(range.endBeat / context.cycleBeats) + 1;

      for (let cycle = firstCycle; cycle <= lastCycle; cycle += 1) {
        const cycleStart = cycle * context.cycleBeats;
        const cycleEnd = cycleStart + context.cycleBeats;

        if (cycleEnd <= range.startBeat || cycleStart >= range.endBeat) {
          continue;
        }

        // Use one-indexed musical counting: every(4, ...) affects cycles 4, 8,
        // 12, and so on, which matches how people usually count bars.
        const activePattern = (cycle + 1) % interval === 0 ? transformed : this;
        const events = activePattern.query(
          Math.max(range.startBeat, cycleStart),
          Math.min(range.endBeat, cycleEnd),
          context,
        );

        result.push(
          ...events.map((event) => ({
            ...event,
            id: `every:${interval}:${cycle}:${event.id}`,
          })),
        );
      }

      return result;
    });
  }
}

export function cyclePattern<T>(
  renderCycle: (
    cycle: number,
    cycleStartBeat: number,
    cycleBeats: number,
    context: PatternContext,
  ) => PatternEvent<T>[],
): Pattern<T> {
  return new Pattern((range, context) => {
    // Cycle renderers usually emit one full cycle at a time. We render a small
    // superset and let Pattern.query trim it, which avoids duplicated boundary
    // logic across every pattern constructor.
    const firstCycle = Math.floor(range.startBeat / context.cycleBeats) - 1;
    const lastCycle = Math.floor(range.endBeat / context.cycleBeats) + 1;
    const result: PatternEvent<T>[] = [];

    for (let cycle = firstCycle; cycle <= lastCycle; cycle += 1) {
      result.push(
        ...renderCycle(
          cycle,
          cycle * context.cycleBeats,
          context.cycleBeats,
          context,
        ),
      );
    }

    return result;
  });
}

export function silence<T = never>(): Pattern<T> {
  return new Pattern(() => []);
}

export function stack<A, B>(a: Pattern<A>, b: Pattern<B>): Pattern<A | B>;
export function stack<A, B, C>(
  a: Pattern<A>,
  b: Pattern<B>,
  c: Pattern<C>,
): Pattern<A | B | C>;
export function stack<A, B, C, D>(
  a: Pattern<A>,
  b: Pattern<B>,
  c: Pattern<C>,
  d: Pattern<D>,
): Pattern<A | B | C | D>;
export function stack<T>(...patterns: Pattern<T>[]): Pattern<T>;
export function stack(...patterns: Pattern<unknown>[]): Pattern<unknown> {
  return new Pattern((range, context) =>
    patterns.flatMap((pattern) =>
      pattern.query(range.startBeat, range.endBeat, context),
    ),
  );
}

function normalizeContext(context: PatternContext): PatternContext {
  if (context.cycleBeats <= 0 || !Number.isFinite(context.cycleBeats)) {
    throw new Error("Pattern context cycleBeats must be a positive finite value.");
  }

  return context;
}

function overlaps<T>(event: PatternEvent<T>, range: BeatRange): boolean {
  return (
    event.startBeat < range.endBeat &&
    event.startBeat + event.durationBeats > range.startBeat
  );
}
