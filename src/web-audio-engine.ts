import { noteToFrequency } from "./note";
import { silence, type Pattern, type PatternEvent } from "./pattern";
import type { BaseVoice, MusicValue, NoteValue, SoundValue } from "./music";

type AudioContextConstructor = new (
  contextOptions?: AudioContextOptions,
) => AudioContext;

export interface MusicEngineOptions {
  bpm?: number;
  cycleBeats?: number;
  lookAheadSeconds?: number;
  scheduleIntervalMs?: number;
  audioContext?: AudioContext;
  output?: AudioNode;
  masterGain?: number;
}

export interface ScheduledMusicEvent {
  event: PatternEvent<MusicValue>;
  audioTime: number;
}

export type ScheduleListener = (scheduled: ScheduledMusicEvent) => void;

/**
 * Browser runtime for Pattern<MusicValue>.
 *
 * The engine uses setInterval only as a wake-up signal. Actual sound starts are
 * scheduled against AudioContext.currentTime, which is the clock WebAudio uses
 * for stable playback.
 */
export class MusicEngine {
  private bpm: number;
  private readonly cycleBeats: number;
  private readonly lookAheadSeconds: number;
  private readonly scheduleIntervalMs: number;
  private readonly output?: AudioNode;
  private audioContext?: AudioContext;
  private master?: GainNode;
  private timerId?: number;
  // These anchors define the conversion between musical beat time and WebAudio
  // seconds. Resetting them during seek/BPM changes keeps playback continuous.
  private anchorBeat = 0;
  private anchorTime = 0;
  private running = false;
  private pattern: Pattern<MusicValue> = silence();
  private readonly samples = new Map<string, AudioBuffer>();
  // Lookahead windows overlap by design. This map prevents the same musical
  // event from being scheduled more than once as the polling window advances.
  private readonly scheduled = new Map<string, number>();
  private readonly listeners = new Set<ScheduleListener>();
  private noiseBuffer?: AudioBuffer;
  private masterGain: number;

  constructor(options: MusicEngineOptions = {}) {
    this.bpm = options.bpm ?? 120;
    this.cycleBeats = options.cycleBeats ?? 4;
    this.lookAheadSeconds = options.lookAheadSeconds ?? 0.12;
    this.scheduleIntervalMs = options.scheduleIntervalMs ?? 25;
    this.audioContext = options.audioContext;
    this.output = options.output;
    this.masterGain = options.masterGain ?? 0.85;

    if (this.audioContext) {
      this.connectMaster();
    }
  }

  get isPlaying(): boolean {
    return this.running;
  }

  get currentBpm(): number {
    return this.bpm;
  }

  get currentBeat(): number {
    if (!this.audioContext || !this.running) {
      return this.anchorBeat;
    }

    return this.beatAtTime(this.audioContext.currentTime);
  }

  setPattern(pattern: Pattern<MusicValue>): void {
    this.pattern = pattern;
    this.scheduled.clear();
  }

  setBpm(bpm: number): void {
    if (bpm <= 0 || !Number.isFinite(bpm)) {
      throw new Error("BPM must be a positive finite number.");
    }

    if (this.audioContext && this.running) {
      // Preserve the audible playhead position before changing the conversion
      // ratio from beats to seconds.
      this.anchorBeat = this.currentBeat;
      this.anchorTime = this.audioContext.currentTime;
      this.scheduled.clear();
    }

    this.bpm = bpm;
  }

  setMasterGain(gain: number): void {
    this.masterGain = Math.max(0, gain);

    if (this.master && this.audioContext) {
      this.master.gain.setTargetAtTime(
        this.masterGain,
        this.audioContext.currentTime,
        0.01,
      );
    }
  }

  seek(beat: number): void {
    if (!Number.isFinite(beat) || beat < 0) {
      throw new Error("Seek beat must be a non-negative finite value.");
    }

    const context = this.ensureContext();
    this.anchorBeat = beat;
    this.anchorTime = context.currentTime;
    this.scheduled.clear();
  }

  async start(pattern?: Pattern<MusicValue>): Promise<void> {
    if (pattern) {
      this.setPattern(pattern);
    }

    const context = this.ensureContext();

    // Browsers usually require audio to resume in response to a user gesture.
    // Keeping this inside `start` makes the engine safe to construct early.
    if (context.state === "suspended") {
      await context.resume();
    }

    if (this.running) {
      return;
    }

    this.anchorTime = context.currentTime;
    this.running = true;
    this.tick();
    this.timerId = window.setInterval(() => this.tick(), this.scheduleIntervalMs);
  }

  pause(): void {
    if (!this.running || !this.audioContext) {
      return;
    }

    this.anchorBeat = this.currentBeat;
    this.running = false;
    this.clearTimer();
    this.scheduled.clear();
  }

  stop(): void {
    this.running = false;
    this.anchorBeat = 0;
    this.clearTimer();
    this.scheduled.clear();
  }

  onSchedule(listener: ScheduleListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  setSample(name: string, buffer: AudioBuffer): void {
    this.samples.set(name, buffer);
  }

  async loadSample(name: string, url: string): Promise<AudioBuffer> {
    const context = this.ensureContext();
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Failed to load sample "${name}" from ${url}.`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await context.decodeAudioData(arrayBuffer);
    this.setSample(name, audioBuffer);

    return audioBuffer;
  }

  private tick(): void {
    if (!this.running || !this.audioContext) {
      return;
    }

    const now = this.audioContext.currentTime;
    // Query a little behind "now" to tolerate timer jitter, and ahead far
    // enough for WebAudio to schedule precise starts before the note is due.
    const windowStartBeat = Math.max(0, this.beatAtTime(now - 0.01));
    const windowEndBeat = this.beatAtTime(now + this.lookAheadSeconds);

    this.pruneScheduled(windowStartBeat);

    const events = this.pattern.query(windowStartBeat, windowEndBeat, {
      cycleBeats: this.cycleBeats,
    });

    for (const event of events) {
      // Beat values can contain floating-point subdivisions, so normalize the
      // key precision to avoid tiny math differences defeating dedupe.
      const key = `${event.id}:${event.startBeat.toFixed(5)}`;

      if (this.scheduled.has(key)) {
        continue;
      }

      const audioTime = this.timeAtBeat(event.startBeat);

      if (audioTime < now - 0.02) {
        continue;
      }

      this.scheduled.set(key, event.startBeat + event.durationBeats);
      this.scheduleEvent(event, audioTime);
      this.notify({ event, audioTime });
    }
  }

  private scheduleEvent(event: PatternEvent<MusicValue>, audioTime: number): void {
    const value = event.value;
    const durationBeats = value.durationBeats ?? event.durationBeats;
    const durationSeconds = Math.max(0.03, this.beatsToSeconds(durationBeats));

    if (value.type === "sound") {
      this.playSound(value, audioTime, durationSeconds);
      return;
    }

    this.playNote(value, audioTime, durationSeconds);
  }

  private playSound(
    value: SoundValue,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const sample = this.samples.get(value.name);

    if (sample) {
      this.playSample(value, sample, audioTime, durationSeconds);
      return;
    }

    // Missing samples fall back to generated voices. This keeps prototyping fast
    // and lets game code wire assets gradually without silent patterns.
    const name = value.name.toLowerCase();

    // Prefer readable public names. The short aliases keep older mini-notation
    // snippets working without leaking those names into the default UI/API.
    if (name === "kick" || name === "bd") {
      this.playKick(value, audioTime, durationSeconds);
      return;
    }

    if (name === "snare" || name === "sd") {
      this.playSnare(value, audioTime, durationSeconds);
      return;
    }

    if (name === "hat" || name === "hh" || name === "ch") {
      this.playHat(value, audioTime, durationSeconds);
      return;
    }

    this.playClick(value, audioTime, Math.min(durationSeconds, 0.12));
  }

  private playSample(
    value: SoundValue,
    sample: AudioBuffer,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const context = this.ensureContext();
    const source = context.createBufferSource();
    const bus = this.createVoiceBus(value);

    source.buffer = sample;
    source.playbackRate.value = value.playbackRate ?? 1;
    applyPercussiveEnvelope(bus, audioTime, durationSeconds, gainFor(value));
    source.connect(bus);
    source.start(audioTime);
    source.stop(audioTime + durationSeconds + 0.05);
  }

  private playKick(
    value: SoundValue,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const context = this.ensureContext();
    const oscillator = context.createOscillator();
    const bus = this.createVoiceBus(value);
    const duration = Math.min(durationSeconds, 0.45);

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(145, audioTime);
    oscillator.frequency.exponentialRampToValueAtTime(42, audioTime + duration);
    applyPercussiveEnvelope(bus, audioTime, duration, gainFor(value, 0.95));
    oscillator.connect(bus);
    oscillator.start(audioTime);
    oscillator.stop(audioTime + duration + 0.02);
  }

  private playSnare(
    value: SoundValue,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const context = this.ensureContext();
    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const body = context.createOscillator();
    const bus = this.createVoiceBus(value);
    const duration = Math.min(durationSeconds, 0.22);

    noise.buffer = this.getNoiseBuffer();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1700, audioTime);
    filter.Q.value = 0.8;
    body.type = "triangle";
    body.frequency.setValueAtTime(185, audioTime);
    applyPercussiveEnvelope(bus, audioTime, duration, gainFor(value, 0.65));
    noise.connect(filter);
    filter.connect(bus);
    body.connect(bus);
    noise.start(audioTime);
    body.start(audioTime);
    noise.stop(audioTime + duration);
    body.stop(audioTime + duration);
  }

  private playHat(
    value: SoundValue,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const context = this.ensureContext();
    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const bus = this.createVoiceBus(value);
    const duration = Math.min(durationSeconds, 0.09);

    noise.buffer = this.getNoiseBuffer();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(6500, audioTime);
    applyPercussiveEnvelope(bus, audioTime, duration, gainFor(value, 0.38));
    noise.connect(filter);
    filter.connect(bus);
    noise.start(audioTime);
    noise.stop(audioTime + duration);
  }

  private playClick(
    value: SoundValue,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const context = this.ensureContext();
    const oscillator = context.createOscillator();
    const bus = this.createVoiceBus(value);

    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(740, audioTime);
    applyPercussiveEnvelope(bus, audioTime, durationSeconds, gainFor(value, 0.35));
    oscillator.connect(bus);
    oscillator.start(audioTime);
    oscillator.stop(audioTime + durationSeconds);
  }

  private playNote(
    value: NoteValue,
    audioTime: number,
    durationSeconds: number,
  ): void {
    const context = this.ensureContext();
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const bus = this.createVoiceBus(value);
    const gain = gainFor(value, 0.32);
    const releaseStart = Math.max(audioTime + 0.02, audioTime + durationSeconds - 0.08);

    oscillator.type = value.waveform ?? "sine";
    oscillator.frequency.setValueAtTime(noteToFrequency(value.pitch), audioTime);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1800, audioTime);
    filter.Q.value = 0.7;
    bus.gain.cancelScheduledValues(audioTime);
    bus.gain.setValueAtTime(0.0001, audioTime);
    bus.gain.linearRampToValueAtTime(gain, audioTime + 0.012);
    bus.gain.setValueAtTime(gain * 0.72, releaseStart);
    bus.gain.exponentialRampToValueAtTime(0.0001, audioTime + durationSeconds);
    oscillator.connect(filter);
    filter.connect(bus);
    oscillator.start(audioTime);
    oscillator.stop(audioTime + durationSeconds + 0.02);
  }

  private createVoiceBus(value: BaseVoice): GainNode {
    const context = this.ensureContext();
    const bus = context.createGain();
    const pan = value.pan ?? 0;

    // The bus always returns the gain node so callers can apply envelopes before
    // optional panning and master routing.
    if (pan !== 0 && "createStereoPanner" in context) {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      bus.connect(panner);
      panner.connect(this.ensureMaster());
      return bus;
    }

    bus.connect(this.ensureMaster());
    return bus;
  }

  private ensureContext(): AudioContext {
    if (this.audioContext) {
      return this.audioContext;
    }

    const root = globalThis as typeof globalThis & {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
    const AudioContextClass = root.AudioContext ?? root.webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error("WebAudio is not available in this environment.");
    }

    this.audioContext = new AudioContextClass();
    this.connectMaster();

    return this.audioContext;
  }

  private connectMaster(): void {
    if (!this.audioContext || this.master) {
      return;
    }

    this.master = this.audioContext.createGain();
    this.master.gain.value = this.masterGain;
    this.master.connect(this.output ?? this.audioContext.destination);
  }

  private ensureMaster(): GainNode {
    this.ensureContext();
    this.connectMaster();

    if (!this.master) {
      throw new Error("Unable to create master output.");
    }

    return this.master;
  }

  private getNoiseBuffer(): AudioBuffer {
    const context = this.ensureContext();

    if (this.noiseBuffer) {
      return this.noiseBuffer;
    }

    // One reusable white-noise buffer is enough for hats/snares; each trigger
    // gets a fresh BufferSource pointed at this shared data.
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);

    for (let index = 0; index < data.length; index += 1) {
      data[index] = Math.random() * 2 - 1;
    }

    this.noiseBuffer = buffer;
    return buffer;
  }

  private beatAtTime(time: number): number {
    return this.anchorBeat + (time - this.anchorTime) / this.beatsToSeconds(1);
  }

  private timeAtBeat(beat: number): number {
    if (!this.audioContext) {
      return 0;
    }

    return this.anchorTime + this.beatsToSeconds(beat - this.anchorBeat);
  }

  private beatsToSeconds(beats: number): number {
    return (60 / this.bpm) * beats;
  }

  private pruneScheduled(currentBeat: number): void {
    for (const [key, endBeat] of this.scheduled) {
      if (endBeat < currentBeat - this.cycleBeats) {
        this.scheduled.delete(key);
      }
    }
  }

  private clearTimer(): void {
    if (this.timerId !== undefined) {
      window.clearInterval(this.timerId);
      this.timerId = undefined;
    }
  }

  private notify(scheduled: ScheduledMusicEvent): void {
    for (const listener of this.listeners) {
      listener(scheduled);
    }
  }
}

function gainFor(value: BaseVoice, fallback = 0.75): number {
  return Math.max(0.0001, value.gain ?? fallback);
}

function applyPercussiveEnvelope(
  bus: GainNode,
  audioTime: number,
  durationSeconds: number,
  gain: number,
): void {
  bus.gain.cancelScheduledValues(audioTime);
  bus.gain.setValueAtTime(0.0001, audioTime);
  bus.gain.exponentialRampToValueAtTime(gain, audioTime + 0.005);
  bus.gain.exponentialRampToValueAtTime(
    0.0001,
    audioTime + Math.max(0.02, durationSeconds),
  );
}
