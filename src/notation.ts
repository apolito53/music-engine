import { Pattern, cyclePattern, type PatternEvent } from "./pattern";

interface SequenceNode {
  type: "sequence";
  children: MiniNode[];
  repeat: number;
}

interface AtomNode {
  type: "atom";
  value: string;
  repeat: number;
}

interface RestNode {
  type: "rest";
  repeat: number;
}

type MiniNode = SequenceNode | AtomNode | RestNode;

export interface MiniToken {
  value: string;
  startBeat: number;
  durationBeats: number;
  index: number;
}

// Parsing and timing are intentionally separate. The parser only understands
// syntax; `renderMiniTokens` is the step that turns syntax into beat positions.
export function parseMiniNotation(source: string): SequenceNode {
  const parser = new MiniNotationParser(source);
  return parser.parse();
}

export function tokenizeMiniNotation(
  source: string,
  cycleBeats = 4,
): MiniToken[] {
  const ast = parseMiniNotation(source);
  return renderMiniTokens(ast, 0, cycleBeats);
}

export function sequence<T>(
  source: string,
  mapper: (token: MiniToken) => T,
): Pattern<T> {
  const ast = parseMiniNotation(source);
  // Stable IDs let the scheduler dedupe overlapping lookahead windows without
  // treating every poll of the same event as a new note.
  const sourceHash = hashSource(source);

  return cyclePattern((cycle, cycleStartBeat, cycleBeats) => {
    const tokens = renderMiniTokens(ast, cycleStartBeat, cycleBeats);

    return tokens.map<PatternEvent<T>>((token) => ({
      id: `seq:${sourceHash}:${cycle}:${token.index}`,
      cycle,
      startBeat: token.startBeat,
      durationBeats: token.durationBeats,
      value: mapper(token),
    }));
  });
}

class MiniNotationParser {
  private index = 0;

  constructor(private readonly source: string) {}

  parse(): SequenceNode {
    const sequence = this.readSequence();
    this.skipWhitespace();

    if (!this.isDone()) {
      throw new Error(`Unexpected token "${this.peek()}" at ${this.index}.`);
    }

    return sequence;
  }

  private readSequence(until?: string): SequenceNode {
    const children: MiniNode[] = [];

    while (!this.isDone()) {
      this.skipWhitespace();

      if (this.isDone()) {
        break;
      }

      if (until && this.peek() === until) {
        break;
      }

      if (!until && this.peek() === "]") {
        throw new Error(`Unexpected closing bracket at ${this.index}.`);
      }

      children.push(this.readNode());
    }

    return {
      type: "sequence",
      children,
      repeat: 1,
    };
  }

  private readNode(): MiniNode {
    if (this.peek() === "[") {
      this.index += 1;
      const group = this.readSequence("]");

      if (this.peek() !== "]") {
        throw new Error(`Unclosed group starting before ${this.index}.`);
      }

      this.index += 1;
      // Group repeats are read after the closing bracket: `[hat hat]*2`.
      group.repeat = this.readRepeat();
      return group;
    }

    const raw = this.readAtomToken();
    const { value, repeat } = splitRepeat(raw);

    if (value === "~" || value === "-") {
      return { type: "rest", repeat };
    }

    return { type: "atom", value, repeat };
  }

  private readAtomToken(): string {
    const start = this.index;

    while (!this.isDone()) {
      const char = this.peek();

      if (/\s/.test(char) || char === "[" || char === "]") {
        break;
      }

      this.index += 1;
    }

    const token = this.source.slice(start, this.index);

    if (!token) {
      throw new Error(`Expected pattern token at ${start}.`);
    }

    return token;
  }

  private readRepeat(): number {
    if (this.peek() !== "*") {
      return 1;
    }

    this.index += 1;
    const start = this.index;

    while (!this.isDone() && /[0-9]/.test(this.peek())) {
      this.index += 1;
    }

    const repeat = Number(this.source.slice(start, this.index));

    if (!Number.isInteger(repeat) || repeat < 1) {
      throw new Error(`Expected a positive integer repeat at ${start}.`);
    }

    return repeat;
  }

  private skipWhitespace(): void {
    while (!this.isDone() && /\s/.test(this.peek())) {
      this.index += 1;
    }
  }

  private peek(): string {
    return this.source[this.index] ?? "";
  }

  private isDone(): boolean {
    return this.index >= this.source.length;
  }
}

function splitRepeat(raw: string): { value: string; repeat: number } {
  // Repeats bind to the current atom only. `hat*4` means four hats inside the
  // atom's slot; group repeats are handled by `readRepeat` after `]`.
  const match = /^(.*?)(?:\*([0-9]+))?$/.exec(raw);

  if (!match || !match[1]) {
    throw new Error(`Invalid pattern token "${raw}".`);
  }

  return {
    value: match[1],
    repeat: match[2] ? Number(match[2]) : 1,
  };
}

function renderMiniTokens(
  node: MiniNode,
  startBeat: number,
  durationBeats: number,
): MiniToken[] {
  const tokens: MiniToken[] = [];
  renderNode(node, startBeat, durationBeats, tokens);

  return tokens.map((token, index) => ({
    ...token,
    index,
  }));
}

function renderNode(
  node: MiniNode,
  startBeat: number,
  durationBeats: number,
  tokens: Omit<MiniToken, "index">[],
): void {
  // Repeats subdivide the node's assigned duration. For example, if `hat*4`
  // lives in a one-beat slot, it produces four sixteenth-note hats.
  const repeatDuration = durationBeats / node.repeat;

  for (let repeatIndex = 0; repeatIndex < node.repeat; repeatIndex += 1) {
    const repeatedStart = startBeat + repeatIndex * repeatDuration;
    renderNodeOnce(node, repeatedStart, repeatDuration, tokens);
  }
}

function renderNodeOnce(
  node: MiniNode,
  startBeat: number,
  durationBeats: number,
  tokens: Omit<MiniToken, "index">[],
): void {
  if (node.type === "rest") {
    return;
  }

  if (node.type === "atom") {
    tokens.push({
      value: node.value,
      startBeat,
      durationBeats,
    });
    return;
  }

  if (node.children.length === 0) {
    return;
  }

  // A sequence distributes its children evenly across the slot it was given.
  // Nested groups therefore get smaller timing windows at each level.
  const stepDuration = durationBeats / node.children.length;

  node.children.forEach((child, childIndex) => {
    renderNode(
      child,
      startBeat + childIndex * stepDuration,
      stepDuration,
      tokens,
    );
  });
}

function hashSource(source: string): string {
  let hash = 5381;

  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 33) ^ source.charCodeAt(index);
  }

  return (hash >>> 0).toString(36);
}
