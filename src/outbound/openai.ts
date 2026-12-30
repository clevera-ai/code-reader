/**
 * The only place where source code leaves the run: it goes to OpenAI, to the model that reads it. A second, stronger model
 * plans the reading and checks the facts, and never gets code. Requests are sent with storage turned off, the models have no
 * tools, and every text goes through `hideSecrets` once more right before it is sent.
 */
import { hideSecrets } from "../protect/secrets.ts";
import { fits } from "../read/answers.ts";
import { ModelError } from "./model-error.ts";
import { Pace, persist, type AccountLimits, type Try } from "./pace.ts";
import { costOf, mostCost, type ModelAccess, type Price, type Question } from "./question.ts";

interface Model {
  id: string;
  price: Price;
  /** Can it be asked for at half the price, for answers that may take longer? OpenAI calls that "flex". */
  hasHalfPrice: boolean;
}

/** Reads the code. Most of the work is its, so it is a cheap one. */
export const READER: Model = {
  id: "gpt-6-luna",
  price: { input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 },
  hasHalfPrice: true,
};
/** Plans the reading and checks the facts, with few and short questions. */
export const CHECKER: Model = {
  id: "gpt-6.2-sol",
  price: { input: 2, cached: 0.1, cacheWrite: 2.5, output: 10 },
  hasHalfPrice: false,
};

const ADDRESS = "https://api.openai.com/v1/responses";
const MOST_OUTPUT_TOKENS = 32_000;
const LONGEST_ANSWER_MS = 7 * 60_000;
const LONGEST_HALF_PRICE_ANSWER_MS = 15 * 60_000;
/** After OpenAI had no room for a question at half the price, or lost its answer. */
const FULL_PRICE_FOR_MS = 2 * 60_000;

/**
 * The second model as the rest of the reader sees it. Its questions (`read/plan.ts`, `read/check-facts.ts`) hold names and sizes
 * of files, or facts that passed the safety check. There is no place in them for code.
 */
export interface Checker {
  ask<Answer>(question: Omit<Question, "shared" | "code">): Promise<Answer>;
}

interface ResponseBody {
  status?: string;
  /** "flex" when it was answered at half the price. */
  service_tier?: string;
  output?: { type: string; content?: { type: string; text?: string }[] }[];
  usage?: {
    input_tokens: number;
    output_tokens: number;
    input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  };
  incomplete_details?: { reason?: string };
  error?: { code?: string; type?: string; message?: string };
}

export class OpenAI {
  /** Secrets that only this last look found. */
  secretsHidden = 0;
  used = false;
  readonly #model: Model;
  readonly #access: ModelAccess;
  readonly #pace = new Pace();
  /** Infinity: this account can't have it at all. */
  #fullPriceUntil = 0;
  /** The shared files come with many questions; they are cleaned once. */
  #cleanShared = { from: "", to: "" };

  constructor(model: Model, access: ModelAccess) {
    this.#model = model;
    this.#access = access;
  }

  async ask<Answer>(question: Question): Promise<Answer> {
    const clean = this.#withoutSecrets(question);
    const everything = [clean.rules, clean.shared, clean.code, clean.ask].join("");
    const { budget, limits } = this.#access;
    let effort = question.effort;

    return persist<Answer>(
      this.#pace,
      Math.max(MOST_OUTPUT_TOKENS, Math.ceil(everything.length / 4)),
      () => limits.mayCall(),
      async () => {
        const most = mostCost(everything, MOST_OUTPUT_TOKENS, this.#model.price);
        const settle = await budget.reserve(most);
        let cost = 0;
        try {
          // Decided at every try: one that found no room is asked again at the full price, right away.
          const atHalfPrice =
            this.#model.hasHalfPrice && limits.hasTime && Date.now() >= this.#fullPriceUntil;
          const { response, body, isCostUnknown } = await this.#send(clean, effort, atHalfPrice);
          cost = isCostUnknown ? most : this.#costOf(body, question.name);
          if (atHalfPrice && this.#hadNoRoom(response, body)) return { failed: true, isNoFault: true };
          const outcome = this.#understand<Answer>(question, response, body);
          if (body?.incomplete_details?.reason === "max_output_tokens") {
            // It ran out of room while thinking. Once more with less of that; a third try would go the same way.
            if (effort === "low") throw new ModelError("no answer");
            effort = "low";
          }
          return outcome;
        } finally {
          settle(cost);
        }
      },
    );
  }

  #withoutSecrets(question: Question): Question & { shared: string; code: string } {
    const clean = (text: string): string => {
      const result = hideSecrets(text);
      this.secretsHidden += result.hidden;
      return result.text;
    };
    const shared = question.shared ?? "";
    if (shared !== this.#cleanShared.from) this.#cleanShared = { from: shared, to: clean(shared) };
    return {
      ...question,
      shared: this.#cleanShared.to,
      code: clean(question.code ?? ""),
      ask: clean(question.ask),
    };
  }

  /** `response` is null when the network failed. `isCostUnknown`: the answer was lost, but OpenAI may bill it. */
  async #send(
    question: Question & { shared: string; code: string },
    effort: string,
    atHalfPrice: boolean,
  ): Promise<{ response: Response | null; body: ResponseBody | null; isCostUnknown: boolean }> {
    // OpenAI reuses its work on a text only up to a marker like this one.
    const reusable = (text: string) => ({
      type: "input_text",
      text,
      prompt_cache_breakpoint: { mode: "explicit" },
    });
    const content: object[] = [question.shared, question.code].filter((text) => text !== "").map(reusable);
    content.push({ type: "input_text", text: question.ask });
    const request = {
      model: this.#model.id,
      store: false,
      instructions: question.rules,
      max_output_tokens: MOST_OUTPUT_TOKENS,
      reasoning: { effort },
      prompt_cache_key: "code-reader",
      // Only up to the markers. Otherwise OpenAI also keeps the question itself, at a higher price, and nobody asks it twice.
      prompt_cache_options: { mode: "explicit" },
      service_tier: atHalfPrice ? "flex" : "default",
      input: [{ role: "user", content }],
      text: { format: { type: "json_schema", name: question.name, strict: true, schema: question.answer } },
    };
    let response: Response | null = null;
    try {
      response = await fetch(ADDRESS, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.#access.keys.openai}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
        redirect: "error",
        signal: AbortSignal.timeout(atHalfPrice ? LONGEST_HALF_PRICE_ANSWER_MS : LONGEST_ANSWER_MS),
      });
      return { response, body: (await response.json()) as ResponseBody, isCostUnknown: false };
    } catch (error) {
      // No connection, no answer in time, or an answer that isn't JSON: `#understand` has it tried again.
      const isTooLate = error instanceof Error && error.name === "TimeoutError";
      return { response, body: null, isCostUnknown: isTooLate || response?.ok === true };
    }
  }

  /** The next questions are then asked at the full price for a while; each kind of refusal is free. */
  #hadNoRoom(response: Response | null, body: ResponseBody | null): boolean {
    // No answer in time. It counts as a failure like any other, only the next try is a quick one.
    if (!response) this.#fullPriceUntil = Date.now() + FULL_PRICE_FOR_MS;
    if (response?.status === 429 && body?.error?.code === "flex_unavailable") {
      this.#fullPriceUntil = Date.now() + FULL_PRICE_FOR_MS;
      return true;
    }
    // This account or project may not use it, or OpenAI has ended it.
    if (response?.status === 400 && /service_tier|flex/i.test(JSON.stringify(body?.error ?? ""))) {
      this.#fullPriceUntil = Infinity;
      return true;
    }
    return false;
  }

  #understand<Answer>(question: Question, response: Response | null, body: ResponseBody | null): Try<Answer> {
    if (!response) return { failed: true };
    this.#pace.heard(accountLimits(response.headers));
    if (response.status === 429) {
      // The account has no money left. Waiting doesn't help, so this is not a limit to slow down for.
      if (body?.error?.type === "insufficient_quota") throw new ModelError("refused");
      if (body?.error?.message?.startsWith("Request too large")) throw new ModelError("too large");
      return { limited: true, seconds: pauseAskedFor(response.headers) };
    }
    // A pass that just ended is renewed while we wait; the customer's own key would stay wrong.
    if (response.status === 401 && !this.#access.keys.areOwn) return { failed: true, seconds: 20 };
    if ([401, 403, 404].includes(response.status)) throw new ModelError("refused");
    if (response.status === 400) throw new ModelError("no answer");
    if (!response.ok || body?.status !== "completed") return { failed: true };
    const answer = parse(textOf(body));
    return fits(question.answer, answer) ? { answer: answer as Answer } : { failed: true };
  }

  #costOf(body: ResponseBody | null, name: string): number {
    if (!body?.usage) return 0;
    const cached = body.usage.input_tokens_details?.cached_tokens ?? 0;
    const cacheWrite = body.usage.input_tokens_details?.cache_write_tokens ?? 0;
    const output = body.usage.output_tokens;
    const fullPrice = costOf(
      { input: body.usage.input_tokens - cached - cacheWrite, cached, cacheWrite, output },
      this.#model.price,
    );
    const isHalfPrice = body.service_tier === "flex";
    const cost = isHalfPrice ? fullPrice / 2 : fullPrice;
    this.used = true;
    this.#access.log({
      model: this.#model.id,
      name,
      input: body.usage.input_tokens,
      cached,
      output,
      half_price: isHalfPrice ? 1 : 0,
      usd: cost,
    });
    return cost;
  }
}

function textOf(body: ResponseBody): string {
  const parts = (body.output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? []);
  return parts.map((part) => (part.type === "output_text" ? (part.text ?? "") : "")).join("");
}

/** Undefined when it isn't JSON; that fits no schema, so the question is asked again. */
export function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function accountLimits(headers: Headers): AccountLimits | null {
  const tokensPerMinute = Number(headers.get("x-ratelimit-limit-tokens"));
  const tokensLeft = Number(headers.get("x-ratelimit-remaining-tokens"));
  return tokensPerMinute > 0 && Number.isFinite(tokensLeft) ? { tokensPerMinute, tokensLeft } : null;
}

export function pauseAskedFor(headers: Headers): number | null {
  const milliseconds = Number(headers.get("retry-after-ms"));
  if (milliseconds > 0) return milliseconds / 1000;
  const seconds = Number(headers.get("retry-after"));
  return seconds > 0 ? seconds : null;
}
