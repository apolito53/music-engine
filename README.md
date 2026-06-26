# music-engine

A tiny TypeScript music engine for Vite games and browser projects.

The core is intentionally small:

- cycle-based patterns that produce beat-timed events
- structured step patterns for menus, toggles, dials, and saved presets
- a compact mini-notation for sequences, rests, groups, and repeats
- a WebAudio scheduler with built-in drum/noise/synth voices
- optional sample loading for game assets

This is not Strudel or Tidal code. It borrows the useful idea of composable cyclic
patterns, but keeps the implementation dependency-light and game-friendly.

For a repo/API map, start with [MASTER_INDEX.md](./MASTER_INDEX.md).
For release/version rules, see [VERSIONING.md](./VERSIONING.md).

## Install

```bash
npm install
```

## Try the playground

```bash
npm run dev
```

## Build

```bash
npm run build
```

## Basic usage

```ts
import {
  MusicEngine,
  createNotePattern,
  createSoundPattern,
  stack,
} from "music-engine";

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

The Vite playground uses this same structured API. The on-screen controls update
step objects directly; there is no pattern-language requirement.

## Mini-notation

Mini-notation still exists as an advanced shortcut for later:

Patterns fill one cycle, which defaults to four beats.

```ts
sound("kick hat snare hat")
sound("kick [hat hat] snare hat")
sound("kick ~ snare ~")
sound("hat*8")
```

- whitespace separates steps
- `~` and `-` are rests
- `[ ... ]` subdivides the current step
- `*n` repeats an atom or group inside its slot

## Loading samples

Built-in voices are useful for prototyping. To use your own assets:

```ts
await engine.loadSample("coin", "/audio/coin.wav");
engine.setPattern(sound("coin ~ coin coin"));
```

Sample names in patterns are matched against loaded buffers first. Missing names
fall back to simple generated voices, so a pattern still plays while assets are
being wired up.
