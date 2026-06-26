import "./styles.css";
import {
  MusicEngine,
  createNotePattern,
  createSoundPattern,
  stack,
  type MusicValue,
  type Pattern,
  type ScheduledMusicEvent,
} from "./index";

const STEP_COUNT = 8;
const CYCLE_BEATS = 4;

type DrumSound = "kick" | "snare" | "hat" | "click";
type RepeatCount = 1 | 2 | 3 | 4;
type StepLength = 0.5 | 1 | 2;

interface DrumStep {
  active: boolean;
  name: DrumSound;
  repeats: RepeatCount;
  durationSteps: StepLength;
  gain: number;
  pan: number;
}

interface DrumTrack {
  id: string;
  label: string;
  steps: DrumStep[];
}

interface MelodyStep {
  active: boolean;
  pitch: string;
  waveform: OscillatorType;
  repeats: RepeatCount;
  durationSteps: StepLength;
  gain: number;
  pan: number;
}

type Selection =
  | { kind: "drum"; trackIndex: number; stepIndex: number }
  | { kind: "melody"; stepIndex: number };

const SOUND_OPTIONS: Array<{ label: string; value: DrumSound }> = [
  { label: "Kick", value: "kick" },
  { label: "Snare", value: "snare" },
  { label: "Hat", value: "hat" },
  { label: "Click", value: "click" },
];

const NOTE_OPTIONS = [
  "c2",
  "d2",
  "eb2",
  "f2",
  "g2",
  "ab2",
  "bb2",
  "c3",
  "d3",
  "eb3",
];

const WAVEFORM_OPTIONS: OscillatorType[] = [
  "sine",
  "triangle",
  "sawtooth",
  "square",
];

const engine = new MusicEngine({ bpm: 132 });
const flashes: ScheduledMusicEvent[] = [];
let selected: Selection = { kind: "drum", trackIndex: 0, stepIndex: 0 };

const drumTracks: DrumTrack[] = [
  createDrumTrack("kick", "Kick", "kick", [0, 4], 0.92),
  createDrumTrack("snare", "Snare", "snare", [2, 6], 0.68),
  createDrumTrack("hat", "Hat", "hat", [1, 3, 5, 7], 0.34),
];

const melodySteps: MelodyStep[] = [
  createMelodyStep(true, "c2"),
  createMelodyStep(false, "d2"),
  createMelodyStep(true, "eb2"),
  createMelodyStep(false, "f2"),
  createMelodyStep(true, "g2"),
  createMelodyStep(false, "ab2"),
  createMelodyStep(true, "bb2"),
  createMelodyStep(false, "c3"),
];

const playButton = mustGet<HTMLButtonElement>("play-button");
const stopButton = mustGet<HTMLButtonElement>("stop-button");
const bpmInput = mustGet<HTMLInputElement>("bpm-input");
const bpmValue = mustGet<HTMLElement>("bpm-value");
const masterInput = mustGet<HTMLInputElement>("master-input");
const masterValue = mustGet<HTMLElement>("master-value");
const drumStepNumbers = mustGet<HTMLElement>("drum-step-numbers");
const melodyStepNumbers = mustGet<HTMLElement>("melody-step-numbers");
const drumRack = mustGet<HTMLElement>("drum-rack");
const melodyRack = mustGet<HTMLElement>("melody-rack");
const selectedTitle = mustGet<HTMLElement>("selected-title");
const selectedActive = mustGet<HTMLInputElement>("selected-active");
const soundField = mustGet<HTMLElement>("sound-field");
const noteField = mustGet<HTMLElement>("note-field");
const waveformField = mustGet<HTMLElement>("waveform-field");
const soundSelect = mustGet<HTMLSelectElement>("sound-select");
const noteSelect = mustGet<HTMLSelectElement>("note-select");
const waveformSelect = mustGet<HTMLSelectElement>("waveform-select");
const repeatSelect = mustGet<HTMLSelectElement>("repeat-select");
const lengthSelect = mustGet<HTMLSelectElement>("length-select");
const gainInput = mustGet<HTMLInputElement>("gain-input");
const gainValue = mustGet<HTMLElement>("gain-value");
const panInput = mustGet<HTMLInputElement>("pan-input");
const panValue = mustGet<HTMLElement>("pan-value");
const cycleReadout = mustGet<HTMLElement>("cycle-readout");
const playhead = mustGet<HTMLElement>("playhead");
const eventLayer = mustGet<HTMLElement>("event-layer");
const eventLog = mustGet<HTMLOListElement>("event-log");

fillSelect(soundSelect, SOUND_OPTIONS);
fillSelect(
  noteSelect,
  NOTE_OPTIONS.map((noteName) => ({ label: noteName.toUpperCase(), value: noteName })),
);
fillSelect(
  waveformSelect,
  WAVEFORM_OPTIONS.map((waveform) => ({ label: labelize(waveform), value: waveform })),
);
renderStepNumbers(drumStepNumbers);
renderStepNumbers(melodyStepNumbers);
renderAll();
syncEngine();

engine.onSchedule((scheduled) => {
  flashes.push(scheduled);
  renderLog(scheduled);
});

playButton.addEventListener("click", async () => {
  syncEngine();
  await engine.start();
  document.body.dataset.playing = "true";
});

stopButton.addEventListener("click", () => {
  engine.stop();
  document.body.dataset.playing = "false";
  eventLayer.replaceChildren();
  flashes.length = 0;
});

bpmInput.addEventListener("input", () => {
  const bpm = Number(bpmInput.value);
  bpmValue.textContent = String(bpm);
  engine.setBpm(bpm);
});

masterInput.addEventListener("input", () => {
  const gain = Number(masterInput.value);
  masterValue.textContent = formatPercent(gain);
  engine.setMasterGain(gain);
});

selectedActive.addEventListener("change", () => {
  getSelectedStep().active = selectedActive.checked;
  renderAll();
  syncEngine();
});

soundSelect.addEventListener("change", () => {
  const step = getSelectedStep();

  if ("name" in step) {
    step.name = soundSelect.value as DrumSound;
    renderAll();
    syncEngine();
  }
});

noteSelect.addEventListener("change", () => {
  const step = getSelectedStep();

  if ("pitch" in step) {
    step.pitch = noteSelect.value;
    renderAll();
    syncEngine();
  }
});

waveformSelect.addEventListener("change", () => {
  const step = getSelectedStep();

  if ("waveform" in step) {
    step.waveform = waveformSelect.value as OscillatorType;
    renderAll();
    syncEngine();
  }
});

repeatSelect.addEventListener("change", () => {
  getSelectedStep().repeats = Number(repeatSelect.value) as RepeatCount;
  renderAll();
  syncEngine();
});

lengthSelect.addEventListener("change", () => {
  getSelectedStep().durationSteps = Number(lengthSelect.value) as StepLength;
  renderAll();
  syncEngine();
});

gainInput.addEventListener("input", () => {
  const gain = Number(gainInput.value);
  getSelectedStep().gain = gain;
  gainValue.textContent = formatPercent(gain);
  renderAll();
  syncEngine();
});

panInput.addEventListener("input", () => {
  const pan = Number(panInput.value);
  getSelectedStep().pan = pan;
  panValue.textContent = formatPan(pan);
  renderAll();
  syncEngine();
});

requestAnimationFrame(renderMeter);

function buildPattern(): Pattern<MusicValue> {
  const patterns: Array<Pattern<MusicValue>> = [
    ...drumTracks.map((track) =>
      createSoundPattern(
        track.steps.map((step) =>
          step.active
            ? {
                name: step.name,
                repeats: step.repeats,
                durationSteps: step.durationSteps,
                gain: step.gain,
                pan: step.pan,
              }
            : null,
        ),
        { stepsPerCycle: STEP_COUNT, id: track.id },
      ) as Pattern<MusicValue>,
    ),
    createNotePattern(
      melodySteps.map((step) =>
        step.active
          ? {
              pitch: step.pitch,
              waveform: step.waveform,
              repeats: step.repeats,
              durationSteps: step.durationSteps,
              gain: step.gain,
              pan: step.pan,
            }
          : null,
      ),
      { stepsPerCycle: STEP_COUNT, id: "bassline" },
    ) as Pattern<MusicValue>,
  ];

  return stack(...patterns);
}

function syncEngine(): void {
  engine.setPattern(buildPattern());
}

function renderAll(): void {
  renderDrumRack();
  renderMelodyRack();
  renderEditor();
}

function renderDrumRack(): void {
  drumRack.replaceChildren(
    ...drumTracks.map((track, trackIndex) => {
      const row = document.createElement("div");
      row.className = "track-row";

      const label = document.createElement("div");
      label.className = "track-label";
      label.innerHTML = `<strong>${track.label}</strong><span>${labelForSound(track.steps[0].name)}</span>`;

      const grid = document.createElement("div");
      grid.className = "step-grid";

      track.steps.forEach((step, stepIndex) => {
        const button = createStepButton({
          active: step.active,
          selected: isSelected({ kind: "drum", trackIndex, stepIndex }),
          text: step.active ? labelForSound(step.name) : "",
          detail: step.repeats > 1 ? `x${step.repeats}` : "",
        });

        button.addEventListener("click", () => {
          selected = { kind: "drum", trackIndex, stepIndex };
          step.active = !step.active;
          renderAll();
          syncEngine();
        });

        grid.append(button);
      });

      row.append(label, grid);
      return row;
    }),
  );
}

function renderMelodyRack(): void {
  const row = document.createElement("div");
  row.className = "track-row melody-row";

  const label = document.createElement("div");
  label.className = "track-label";
  label.innerHTML = "<strong>Bass</strong><span>Notes</span>";

  const grid = document.createElement("div");
  grid.className = "step-grid";

  melodySteps.forEach((step, stepIndex) => {
    const button = createStepButton({
      active: step.active,
      selected: isSelected({ kind: "melody", stepIndex }),
      text: step.active ? step.pitch.toUpperCase() : "",
      detail: step.active ? melodyDetail(step) : "",
    });

    button.addEventListener("click", () => {
      selected = { kind: "melody", stepIndex };
      step.active = !step.active;
      renderAll();
      syncEngine();
    });

    grid.append(button);
  });

  row.append(label, grid);
  melodyRack.replaceChildren(row);
}

function renderEditor(): void {
  const step = getSelectedStep();
  const selectedLabel =
    selected.kind === "drum"
      ? `${drumTracks[selected.trackIndex].label} ${selected.stepIndex + 1}`
      : `Bass ${selected.stepIndex + 1}`;

  selectedTitle.textContent = selectedLabel;
  selectedActive.checked = step.active;
  repeatSelect.value = String(step.repeats);
  lengthSelect.value = String(step.durationSteps);
  gainInput.value = String(step.gain);
  gainValue.textContent = formatPercent(step.gain);
  panInput.value = String(step.pan);
  panValue.textContent = formatPan(step.pan);

  if ("name" in step) {
    soundField.hidden = false;
    noteField.hidden = true;
    waveformField.hidden = true;
    soundSelect.value = step.name;
    return;
  }

  soundField.hidden = true;
  noteField.hidden = false;
  waveformField.hidden = false;
  noteSelect.value = step.pitch;
  waveformSelect.value = step.waveform;
}

function renderStepNumbers(container: HTMLElement): void {
  container.replaceChildren(
    ...Array.from({ length: STEP_COUNT }, (_, index) => {
      const item = document.createElement("span");
      item.textContent = String(index + 1);
      return item;
    }),
  );
}

function createStepButton(options: {
  active: boolean;
  selected: boolean;
  text: string;
  detail: string;
}): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "step-button";
  button.dataset.active = String(options.active);
  button.dataset.selected = String(options.selected);
  button.innerHTML = `<strong>${options.text}</strong><span>${options.detail}</span>`;

  return button;
}

function renderMeter(): void {
  const cyclePosition = (engine.currentBeat % CYCLE_BEATS) / CYCLE_BEATS;
  cycleReadout.textContent = cyclePosition.toFixed(2);
  playhead.style.transform = `translateX(${cyclePosition * 100}%)`;
  renderFlashes();
  requestAnimationFrame(renderMeter);
}

function renderFlashes(): void {
  const nowBeat = engine.currentBeat;

  while (flashes.length > 0 && flashes[0].event.startBeat < nowBeat - 1.5) {
    flashes.shift();
  }

  eventLayer.replaceChildren(
    ...flashes.map(({ event }) => {
      const marker = document.createElement("span");
      const beatInCycle = event.startBeat % CYCLE_BEATS;
      const value = event.value;

      marker.className = `event-marker ${value.type}`;
      marker.style.left = `${(beatInCycle / CYCLE_BEATS) * 100}%`;
      marker.style.width = `${Math.max(2, (event.durationBeats / CYCLE_BEATS) * 100)}%`;
      marker.textContent = value.type === "sound" ? labelForSound(value.name) : String(value.pitch);

      return marker;
    }),
  );
}

function renderLog(scheduled: ScheduledMusicEvent): void {
  const item = document.createElement("li");
  const value = scheduled.event.value;
  item.textContent =
    value.type === "sound" ? labelForSound(value.name) : String(value.pitch).toUpperCase();
  item.className = value.type;
  eventLog.prepend(item);

  while (eventLog.children.length > 12) {
    eventLog.lastElementChild?.remove();
  }
}

function createDrumTrack(
  id: string,
  label: string,
  name: DrumSound,
  activeSteps: number[],
  gain: number,
): DrumTrack {
  return {
    id,
    label,
    steps: Array.from({ length: STEP_COUNT }, (_, index) => ({
      active: activeSteps.includes(index),
      name,
      repeats: 1,
      durationSteps: 0.5,
      gain,
      pan: 0,
    })),
  };
}

function createMelodyStep(active: boolean, pitch: string): MelodyStep {
  return {
    active,
    pitch,
    waveform: "sawtooth",
    repeats: 1,
    durationSteps: 1,
    gain: 0.28,
    pan: 0,
  };
}

function getSelectedStep(): DrumStep | MelodyStep {
  if (selected.kind === "drum") {
    return drumTracks[selected.trackIndex].steps[selected.stepIndex];
  }

  return melodySteps[selected.stepIndex];
}

function isSelected(candidate: Selection): boolean {
  if (candidate.kind !== selected.kind) {
    return false;
  }

  if (candidate.kind === "drum" && selected.kind === "drum") {
    return (
      candidate.trackIndex === selected.trackIndex &&
      candidate.stepIndex === selected.stepIndex
    );
  }

  return candidate.kind === "melody" && candidate.stepIndex === selected.stepIndex;
}

function fillSelect(
  select: HTMLSelectElement,
  options: Array<{ label: string; value: string }>,
): void {
  select.replaceChildren(
    ...options.map((option) => {
      const element = document.createElement("option");
      element.value = option.value;
      element.textContent = option.label;
      return element;
    }),
  );
}

function labelForSound(soundName: string): string {
  return SOUND_OPTIONS.find((option) => option.value === soundName)?.label ?? soundName;
}

function labelize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function melodyDetail(step: MelodyStep): string {
  if (step.repeats > 1) {
    return `x${step.repeats}`;
  }

  const labels: Record<OscillatorType, string> = {
    sine: "Sine",
    square: "Square",
    sawtooth: "Saw",
    triangle: "Tri",
    custom: "Custom",
  };

  return labels[step.waveform];
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function formatPan(value: number): string {
  if (Math.abs(value) < 0.01) {
    return "C";
  }

  return value < 0 ? `L${Math.round(Math.abs(value) * 100)}` : `R${Math.round(value * 100)}`;
}

function mustGet<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);

  if (!element) {
    throw new Error(`Missing element #${id}.`);
  }

  return element as T;
}
