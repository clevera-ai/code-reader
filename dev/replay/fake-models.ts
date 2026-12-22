/**
 * Stands in for both AI providers. It sees only what the reader sends, so it can only be right when the reader sent the
 * right files and facts. It also does what real ones do: words things differently every time, is slow, fails, answers
 * nonsense, and turns calls away when there are too many.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { anchorOf, sentenceOf, sentencesIn, statementFor } from "./truth.ts";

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

interface Shown {
  ref: string;
  fact: Record<string, unknown> & { statement: string };
}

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
      case "match":
        return { matches: matchesIn(ask) };
      case "effects":
        return { facts: touchedBy(ask) };
      case "areas":
        return { place: [] };
      default:
        return { drop: [], fix: [], add: [] };
    }
  }

  #compare(texts: string[], ask: string): unknown {
    const text = filesIn(texts.slice(0, -1)).join("\n");
    const code = sentencesIn(text, this.oneIn);
    const change = blocksIn(ask, "change").join("\n");
    const known = factsIn(ask).map(({ ref, fact }) => {
      const sentence = sentenceOf(fact.statement) ?? "";
      const now =
        renamedBy(change, sentence) ?? (isThere(text, sentence) ? sentence : code.get(anchorOf(sentence)));
      if (now === undefined) return { ref, verdict: "absent", why: "This text is no longer shown.", now: [] };
      const changed = { ...fact, statement: statementFor(now, this.#random), files: [] };
      if (now !== sentence)
        return { ref, verdict: "meaning", why: "The text is another one now.", now: [changed] };
      if (this.#random() < 0.2) return { ref, verdict: "wording", why: "Said more clearly.", now: [changed] };
      return { ref, verdict: "same", why: "", now: [] };
    });
    const wantsNew = ask.includes('Then write under "facts"');
    const seen = [...factsIn(ask).map(({ fact }) => fact.statement), ...blocksIn(ask, "facts")].join("\n");
    const already = new Set([...seen.matchAll(/"([A-Z][^"\\]+)\\?"/g)].map(([, text]) => anchorOf(text)));
    return { known, facts: wantsNew ? this.#newFacts(texts, already) : [] };
  }

  #newFacts(texts: string[], already: Set<string>): unknown[] {
    const own = texts.slice(0, -1).findLast((text) => text.startsWith("Read the")) ?? "";
    const code = own.startsWith("Read these files") ? [own] : texts.slice(0, -1);
    const facts: unknown[] = [];
    for (const [anchor, sentence] of sentencesIn(filesIn(code).join("\n"), this.oneIn)) {
      if (already.has(anchor)) continue;
      facts.push({
        kind: "message",
        area: "App",
        screen: "",
        route: "",
        statement: statementFor(sentence, this.#random),
        steps: [],
        labels: [],
        values: [],
        roles: [],
        plans: [],
        available: true,
        gate: "none",
        files: ["made/up/path.ts"],
      });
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

/** The texts between the reader's markers of this name. */
function blocksIn(text: string, name: string): string[] {
  const pattern = new RegExp(`<${name} ([0-9a-f]+)>\\n([\\s\\S]*?)\\n</${name} \\1>`, "g");
  return [...text.matchAll(pattern)].map(([, , inside]) => inside);
}

/** The whole sentence between quotes or tags, as `sentencesIn` finds it. */
function isThere(text: string, sentence: string): boolean {
  if (sentence === "") return false;
  for (let at = text.indexOf(sentence); at >= 0; at = text.indexOf(sentence, at + 1)) {
    const after = text.slice(at + sentence.length, at + sentence.length + 2);
    if (/["'>]/.test(text[at - 1] ?? "") && /^[.!?]?["'<]/.test(after)) return true;
  }
  return false;
}

const filesIn = (texts: string[]): string[] => texts.flatMap((text) => blocksIn(text, "file"));

function factsIn(text: string): Shown[] {
  const lines = blocksIn(text, "facts").flatMap((block) => block.split("\n"));
  return lines.flatMap((line) => {
    const [, ref, json] = /^(f\d+): (\{.*\})$/.exec(line) ?? [];
    return ref ? [{ ref, fact: JSON.parse(json) }] : [];
  });
}

function matchesIn(ask: string): unknown[] {
  const matches: unknown[] = [];
  let fresh = { ref: "", sentence: "" };
  for (const line of blocksIn(ask, "facts").join("\n").split("\n")) {
    const [, isNew, ref, json] = /^(New )?(n[\d.]+): (\{.*\})$/.exec(line) ?? [];
    if (!ref) continue;
    const sentence = sentenceOf(JSON.parse(json).statement) ?? "";
    if (isNew) fresh = { ref, sentence };
    else if (fresh.ref !== "" && anchorOf(sentence) === anchorOf(fresh.sentence)) {
      const verdict = sentence === fresh.sentence ? "same" : "meaning";
      matches.push({ ref: fresh.ref, same_as: ref, verdict, why: "The text is another one now." });
      fresh = { ref: "", sentence: "" };
    }
  }
  return matches;
}

/** A menu item in quotes that a change gives another name: `-  "Clients menu"`, `+  "Customers menu"`. */
function renames(change: string): [string, string][] {
  const removed = [...change.matchAll(/^-.*"([A-Z][a-z]+ menu)"/gm)].map(([, name]) => name);
  const added = [...change.matchAll(/^\+.*"([A-Z][a-z]+ menu)"/gm)].map(([, name]) => name);
  return removed.length === 1 && added.length === 1 ? [[removed[0], added[0]]] : [];
}

function touchedBy(ask: string): string[] {
  const names = renames(blocksIn(ask, "change").join("\n")).map(([before]) => before);
  return factsIn(ask).flatMap(({ ref, fact }) =>
    names.some((name) => fact.statement.includes(name)) ? [ref] : [],
  );
}

function renamedBy(change: string, sentence: string): string | undefined {
  const rename = renames(change).find(([before]) => sentence.includes(before));
  return rename && sentence.replace(rename[0], rename[1]);
}

export type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
  body: string,
) => Promise<void> | void;
