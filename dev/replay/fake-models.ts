/**
 * Stands in for both AI providers. It sees only what the reader sends, so it can only be right when the reader sent the
 * right files and facts. It also does what real ones do: words things differently every time, is slow, fails, answers
 * nonsense, and turns calls away when there are too many. And it has their habits: it calls a fact changed only because it
 * would word it differently, and offers facts about code that nobody touched when it is asked what a change brought.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  blocksIn,
  isThere,
  pathOf,
  lineWith,
  changedLineWith,
  knownIn,
  filesIn,
  factsIn,
  matchesIn,
  renames,
  touchedBy,
  renamedBy,
} from "./questions.ts";
import { anchorOf, sentenceOf, sentencesIn, statementFor } from "./truth.ts";

/** How often it gives in to a habit. */
const HABIT = 0.2;

export interface Faults {
  /** Share of calls that end in a server error. */
  fails: number;
  /** Share of answers that are not what was asked for. */
  nonsense: number;
  /** Milliseconds of this computer's time an answer takes. */
  slowMs: number;
  /** Of the reader's own (faster) minutes; 0 for no limit. */
  tokensPerMinute: number;
  checkerIsDown: boolean;
  /** What the first provider says an answer took, thinking included; 0 for the length of the answer. */
  outputTokens: number;
}

export const NO_FAULTS: Faults = {
  fails: 0,
  nonsense: 0,
  slowMs: 0,
  tokensPerMinute: 0,
  checkerIsDown: false,
  outputTokens: 0,
};

export class FakeModels {
  faults: Faults = NO_FAULTS;
  oneIn = 4;
  calls = 0;
  limited = 0;
  inputTokens = 0;
  byName = new Map<string, number>();
  /** Everything that reached a provider that must never see code. */
  checkerSawCode = 0;
  onCall: (calls: number) => void = () => undefined;
  #bucket = { tokens: 0, at: 0 };
  readonly #random: () => number;
  readonly #speed: number;

  constructor(random: () => number, speed: number) {
    this.#random = random;
    this.#speed = speed;
  }

  async openai(body: string, response: ServerResponse): Promise<void> {
    const request = JSON.parse(body);
    const texts: string[] = request.input[0].content.map((part: { text: string }) => part.text);
    const tokens = Math.ceil(body.length / 4);
    if (this.#isOverLimit(Math.max(tokens, request.max_output_tokens), response)) return;
    this.#count(request.text.format.name, tokens);
    if (this.faults.slowMs > 0) await pause(this.faults.slowMs * (0.5 + this.#random()));
    if (this.#random() < this.faults.fails) return send(response, 503, { error: { code: "server_error" } });
    let text = JSON.stringify(this.#answer(request.text.format.name, texts));
    if (this.#random() < this.faults.nonsense) text = this.#nonsense(text);
    send(response, 200, {
      status: "completed",
      usage: { input_tokens: tokens, output_tokens: this.faults.outputTokens || Math.ceil(text.length / 4) },
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    });
  }

  anthropic(body: string, response: ServerResponse): void {
    if (this.faults.checkerIsDown) {
      return send(response, 500, { type: "error", error: { type: "api_error", message: "down" } });
    }
    const request = JSON.parse(body);
    const text: string = request.messages[0].content;
    if (/<file [0-9a-f]+>/.test(text)) this.checkerSawCode++;
    const isPlan = "look_inside" in request.output_config.format.schema.properties;
    this.#count(isPlan ? "plan" : "check", Math.ceil(body.length / 4));
    const answer = isPlan ? this.#plan(text) : this.#check(text);
    sendStream(response, JSON.stringify(answer));
  }

  #count(name: string, tokens: number): void {
    this.calls++;
    this.inputTokens += tokens;
    this.byName.set(name, (this.byName.get(name) ?? 0) + 1);
    this.onCall(this.calls);
  }

  /** A bucket that fills all the time, as the providers describe theirs. */
  #isOverLimit(tokens: number, response: ServerResponse): boolean {
    const limit = this.faults.tokensPerMinute;
    if (limit === 0) return false;
    const now = Date.now();
    if (tokens > limit) {
      const error = { code: "rate_limit_exceeded", message: "Request too large for this account" };
      send(response, 429, { error });
      return true;
    }
    const minutes = ((now - this.#bucket.at) * this.#speed) / 60_000;
    this.#bucket = { tokens: Math.min(limit, this.#bucket.tokens + minutes * limit), at: now };
    response.setHeader("x-ratelimit-limit-tokens", limit);
    const isOver = tokens > this.#bucket.tokens;
    if (!isOver) this.#bucket.tokens -= tokens;
    response.setHeader("x-ratelimit-remaining-tokens", Math.floor(this.#bucket.tokens));
    if (!isOver) return false;
    this.limited++;
    send(response, 429, { error: { code: "rate_limit_exceeded", type: "tokens" } });
    return true;
  }

  #answer(name: string, texts: string[]): unknown {
    const ask = texts[texts.length - 1];
    switch (name) {
      case "write":
        return { facts: this.#newFacts(texts, new Set()) };
      case "compare":
        return this.#compare(texts, ask);
      case "added":
        return this.#added(texts, ask);
      case "added_review":
        return { drop: [], fix: [] };
      case "weigh":
        return { keep_old: [] };
      case "join":
        return { covered: [], join: [] };
      case "match":
        return { matches: matchesIn(ask, () => this.#random() < HABIT) };
      case "effects":
        return { facts: touchedBy(ask) };
      case "areas":
        return { place: [] };
      default:
        return { drop: [], fix: [], add: [] };
    }
  }

  #compare(texts: string[], ask: string): unknown {
    const files = filesIn(texts.slice(0, -1));
    const text = files.join("\n");
    const code = sentencesIn(text, this.oneIn);
    const change = blocksIn(ask, "change").join("\n");
    const known = factsIn(ask).map(({ ref, fact }) => {
      const sentence = sentenceOf(fact.statement) ?? "";
      const now =
        renamedBy(change, sentence) ?? (isThere(text, sentence) ? sentence : code.get(anchorOf(sentence)));
      const verdict = (name: string, why: string, line: string, facts: unknown[]) => ({
        ref,
        verdict: name,
        why,
        changed_line: line,
        now: facts,
      });
      if (now === undefined) return verdict("absent", "This text is no longer shown.", "", []);
      const file = files.find((each) => each.includes(now));
      const statement = statementFor(now, this.#random);
      const changed = { ...fact, statement, files: file ? [pathOf(file)] : [] };
      if (now !== sentence) {
        const line = changedLineWith(change, [now, sentence, ...renames(change).flat()]);
        return verdict("meaning", "The text is another one now.", line, [changed]);
      }
      const untouched = lineWith(text, sentence);
      if (this.#random() < HABIT && change !== "" && !change.includes(sentence)) {
        return verdict("meaning", "Before says less; after says more.", untouched, [changed]);
      }
      if (this.#random() < HABIT) return verdict("wording", "Said more clearly.", "", [changed]);
      return verdict("same", "", "", []);
    });
    const wantsNew = ask.includes('Then write under "facts"');
    return { known, facts: wantsNew ? this.#newFacts(texts, knownIn(ask)) : [] };
  }

  /** What the added lines say, and, as a habit, something about code that was there all along. */
  #added(texts: string[], ask: string): unknown {
    const lines = blocksIn(ask, "change")
      .join("\n")
      .split("\n")
      .filter((line) => line.startsWith("+"));
    const added = sentencesIn(lines.join("\n"), this.oneIn);
    const facts: unknown[] = [];
    for (const fact of this.#newFacts(texts, knownIn(ask))) {
      const sentence = sentenceOf(fact.statement)!;
      const line = lines.find((each) => each.includes(sentence));
      const isNews = line !== undefined && added.has(anchorOf(sentence));
      const untouched = lineWith(filesIn(texts).join("\n"), sentence);
      if (isNews || this.#random() < HABIT) facts.push({ changed_line: isNews ? line : untouched, fact });
    }
    return { facts };
  }

  #newFacts(texts: string[], already: Set<string>): { statement: string }[] {
    const own = texts.slice(0, -1).findLast((text) => text.startsWith("Read the")) ?? "";
    const code = own.startsWith("Read these files") ? [own] : texts.slice(0, -1);
    const seen = new Set(already);
    const facts: { statement: string }[] = [];
    for (const file of filesIn(code)) {
      for (const [anchor, sentence] of sentencesIn(file, this.oneIn)) {
        if (seen.has(anchor)) continue;
        seen.add(anchor);
        facts.push(factAbout(statementFor(sentence, this.#random), pathOf(file)));
      }
    }
    return facts;
  }

  #plan(text: string): unknown {
    const used = [...text.matchAll(/^- (\S+): used by \d+, (\d+) tokens$/gm)];
    const shared = used.filter(([, , tokens]) => Number(tokens) < 3000).slice(0, 2);
    return { product: "An app.", shared: shared.map(([, path]) => path), skip: [], look_inside: [] };
  }

  /** Questions about a few facts, so that the way back to the reader is used too. */
  #check(text: string): unknown {
    const asked = factsIn(text).filter(() => this.#random() < 0.02);
    return { drop: [], ask: asked.slice(0, 3).map(({ ref }) => ({ ref, question: "Is it so?" })), tasks: [] };
  }

  #nonsense(right: string): string {
    const kinds = [
      () => "I'm sorry, I can't help with that.",
      () => right.slice(0, right.length / 2),
      () => "{}",
      () => JSON.stringify({ known: [{ ref: "f1", verdict: "maybe", why: 1, now: [] }], facts: null }),
      // The right shape, but about facts that don't exist, and silent about those that do.
      () =>
        right.startsWith('{"known"')
          ? JSON.stringify({ known: [{ ref: "f999", verdict: "absent", why: "", now: [] }], facts: [] })
          : "[]",
    ];
    return kinds[Math.floor(this.#random() * kinds.length)]();
  }
}

function factAbout(statement: string, path: string) {
  return {
    kind: "message",
    area: "App",
    screen: "",
    route: "",
    statement,
    steps: [],
    labels: [],
    values: [],
    roles: [],
    plans: [],
    available: true,
    gate: "none",
    files: [path],
  };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function sendStream(response: ServerResponse, text: string): void {
  const usage = { input_tokens: 1000, output_tokens: 200 };
  const message = { id: "m", type: "message", role: "assistant", model: "fake", content: [], usage };
  const events = [
    { type: "message_start", message: { ...message, stop_reason: null, stop_sequence: null } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage },
    { type: "message_stop" },
  ];
  response.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of events) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  response.end();
}

export type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
  body: string,
) => Promise<void> | void;
