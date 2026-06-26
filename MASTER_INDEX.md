# Master Index

This repo is a small TypeScript music engine meant to be dropped into Vite games
and browser projects. The package exposes pure pattern utilities plus a WebAudio
runtime that can schedule generated synth voices or loaded samples. The default
integration path is structured step data, so a game/editor can expose menus,
toggles, sliders, and presets instead of a text music language.

## Mental Model

- **Beat**: the engine's timing unit. At 120 BPM, one beat is 0.5 seconds.
- **Cycle**: the repeating musical window. The default is four beats.
- **Pattern**: a pure object that answers "which events happen between beat A and
  beat B?"
- **PatternEvent**: a timestamped value with `startBeat`, `durationBeats`, and
  the musical payload.
- **StepSlot**: a UI-friendly slot that can be empty or hold one sound/note with
  menu-driven options like repeats, gain, pan, and length.
- **MusicValue**: the payload the WebAudio engine understands today:
  `SoundValue` for drums/samples and `NoteValue` for pitched synth notes.

## Public API

Import from `music-engine`:

```ts
import {
  MusicEngine,
  createNotePattern,
  createSoundPattern,
  stack,
} from "music-engine";
```

The common game integration path is:

```ts
const engine = new MusicEngine({ bpm: 132 });

engine.setPattern(
  stack(
    createSoundPattern([
      { name: "kick", gain: 0.9 },
      null,
      { name: "snare", gain: 0.7 },
      null,
      { name: "kick", gain: 0.9 },
      null,
      { name: "snare", gain: 0.7 },
      { name: "hat", repeats: 2, gain: 0.35 },
    ]),
    createNotePattern([
      { pitch: "c2", waveform: "sawtooth" },
      null,
      { pitch: "eb2", waveform: "sawtooth" },
      null,
      { pitch: "g2", waveform: "sawtooth" },
      null,
      { pitch: "bb2", waveform: "sawtooth" },
      null,
    ]),
  ),
);

await engine.start();
```

Core exports:

- `Pattern`: composable pattern wrapper with `query`, `map`, `filter`, `with`,
  `fast`, `slow`, and `every`.
- `cyclePattern`: helper for building patterns that repeat once per cycle.
- `stack`: combines multiple patterns into one scheduled stream.
- `stepSequence`: turns UI/editor step data into a `Pattern<T>`.
- `createSoundPattern`: maps structured step slots to sample/drum events.
- `createNotePattern`: maps structured step slots to pitched synth events.
- `sequence`, `sound`, `note`: optional mini-notation helpers for compact code.
- `MusicEngine`: browser WebAudio transport, scheduler, sample loader, and
  built-in prototype voices.

## Source Map

- `src/index.ts`: package entrypoint and public exports.
- `src/pattern.ts`: pure beat/cycle pattern model and transforms.
- `src/steps.ts`: structured step-slot pattern builder for UI-friendly editors.
- `src/notation.ts`: mini-notation parser and beat layout renderer.
- `src/music.ts`: convenience constructors for sound and note events.
- `src/note.ts`: note-name to frequency conversion.
- `src/web-audio-engine.ts`: WebAudio transport, lookahead scheduler, samples,
  and built-in generated voices.
- `src/version.ts`: canonical four-part engine version export.
- `src/main.ts`: Vite playground wiring that uses the package entrypoint.
- `src/styles.css`: playground UI styling.
- `index.html`: playground document.
- `vite.lib.config.ts`: library bundle build.
- `tsconfig*.json`: TypeScript checks and declaration output.
- `VERSIONING.md`: `v.A.B.C.D` versioning policy.
- `CHANGELOG.md`: versioned change history.

## Structured Steps

Structured steps are the default abstraction for games and editors:

```ts
createSoundPattern([
  { name: "kick" },
  null,
  { name: "snare" },
  { name: "hat", repeats: 2 },
]);
```

Rules:

- `null`, `false`, and `undefined` are empty steps.
- `repeats` subdivides one step into repeated triggers.
- `durationSteps` lets a note/sound sustain beyond the current slot.
- `gain`, `pan`, `waveform`, and sample names are plain object fields suitable
  for menus and sliders.

## Mini-Notation

Mini-notation is still available as an advanced shortcut, but it is no longer
the default UI model.

Patterns fill one cycle:

```ts
sound("kick hat snare hat")
sound("kick [hat hat] snare hat")
sound("kick ~ snare ~")
sound("hat*8")
```

Rules:

- whitespace separates steps
- `~` and `-` are rests
- `[ ... ]` subdivides the current step
- `*n` repeats an atom or group inside its slot

The parser intentionally separates syntax from timing. It first builds a tiny
AST, then the renderer lays that AST into beat positions for each cycle.

## Scheduler Notes

`MusicEngine` never relies on `setInterval` for sample-accurate timing. The
interval only wakes the scheduler. Actual notes are scheduled against
`AudioContext.currentTime` inside a short lookahead window.

The engine stores an `anchorBeat` and `anchorTime` pair. That pair defines the
conversion between musical beats and WebAudio seconds. When BPM changes during
playback, the engine resets the anchor at the current beat so the playhead does
not jump.

## Extension Points

- Add game sounds with `await engine.loadSample("coin", "/audio/coin.wav")`.
- Add new pattern transforms in `src/pattern.ts` when they are pure beat/value
  operations.
- Add new fallback/generated voices in `MusicEngine.playSound` when they are
  WebAudio rendering concerns.
- Keep non-audio gameplay reactions outside the engine by subscribing with
  `engine.onSchedule(...)`.

## Commands

```bash
npm install
npm run dev
npm run typecheck
npm run build
```
