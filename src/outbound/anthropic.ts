/**
 * The second model plans the reading and checks the facts. It never gets source code: the questions it is asked
 * (`read/plan.ts`, `read/check-facts.ts`) hold names and sizes of files, or facts as the first model wrote them.
 */
import Anthropic from "@anthropic-ai/sdk";
import { hideSecrets } from "../protect/secrets.ts";
import { fits } from "../read/answers.ts";
import { ModelError } from "./model-error.ts";
import { parse, pauseAskedFor } from "./openai.ts";
import { Pace, persist, type Try } from "./pace.ts";
import { costOf, mostCost, mostTokens, type ModelAccess, type Price, type Question } from "./question.ts";

const ADDRESS = "https://api.anthropic.com";
/** Opus 5.5 can be used without the provider keeping any data. Newer models keep it for 30 days. */
export const CHECKER_MODEL = "claude-opus-5-5";

const PRICE: Price = { input: 4, cached: 0.2, cacheWrite: 5, output: 20 };
const MOST_OUTPUT_TOKENS = 24_000;
const LONGEST_ANSWER_MS = 10 * 60_000;

export class Checker {
  used = false;
  readonly #access: ModelAccess;
  readonly #pace = new Pace();

  constructor(access: ModelAccess) {
    this.#access = access;
  }

  async ask<Answer>(question: Omit<Question, "shared" | "code">): Promise<Answer> {
    const ask = hideSecrets(question.ask).text;
    const { budget, limits } = this.#access;
    return persist<Answer>(
      this.#pace,
      mostTokens(question.rules + ask) + MOST_OUTPUT_TOKENS,
      () => limits.mayCall(),
      async () => {
        const most = mostCost(question.rules + ask, MOST_OUTPUT_TOKENS, PRICE);
        const settle = await budget.reserve(most);
        let cost = 0;
        try {
          const message = await this.#send(question, ask);
          cost = this.#costOf(message, question.name);
          const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
          const answer = message.stop_reason === "end_turn" ? parse(text) : undefined;
          return fits(question.answer, answer) ? { answer: answer as Answer } : { failed: true };
        } catch (error) {
          if (isAnswerLost(error)) cost = most;
          return this.#understand(error);
        } finally {
          settle(cost);
        }
      },
    );
  }

  #send(question: Omit<Question, "shared" | "code">, ask: string): Promise<Anthropic.Message> {
    const { keys } = this.#access;
    const client = new Anthropic({
      baseURL: ADDRESS,
      apiKey: keys.areOwn ? keys.anthropic : null,
      authToken: keys.areOwn ? null : keys.anthropic,
      // `persist` does the trying again, for both models alike.
      maxRetries: 0,
    });
    const request = {
      model: CHECKER_MODEL,
      max_tokens: MOST_OUTPUT_TOKENS,
      system: question.rules,
      output_config: {
        effort: question.effort,
        format: {
          type: "json_schema" as const,
          schema: question.answer as unknown as Record<string, unknown>,
        },
      },
      messages: [{ role: "user" as const, content: ask }],
    };
    // The library's own time limit ends when an answer begins; this one also ends an answer that never finishes.
    const signal = AbortSignal.timeout(LONGEST_ANSWER_MS);
    return client.messages.stream(request, { signal }).finalMessage();
  }

  #understand(error: unknown): Try<never> {
    // A connection that broke off, and an answer the provider's own library can't read.
    if (!(error instanceof Anthropic.APIError)) {
      if (error instanceof Anthropic.AnthropicError) return { failed: true };
      throw error;
    }
    const status = error.status ?? 0;
    // 529: the provider is busy, whatever our account's limits are.
    if (status === 429 || status === 529) {
      return { limited: true, seconds: error.headers ? pauseAskedFor(error.headers) : null };
    }
    if (status === 401 && !this.#access.keys.areOwn) return { failed: true, seconds: 20 };
    // 400 is also Anthropic's answer when an account has no credit left.
    if (status >= 400 && status < 500 && status !== 408 && status !== 409) throw new ModelError("refused");
    return { failed: true };
  }

  #costOf(message: Anthropic.Message, name: string): number {
    const usage = {
      input: message.usage.input_tokens,
      cached: message.usage.cache_read_input_tokens ?? 0,
      cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
      output: message.usage.output_tokens,
    };
    const cost = costOf(usage, PRICE);
    this.used = true;
    this.#access.log({ model: CHECKER_MODEL, name, input: usage.input, output: usage.output, usd: cost });
    return cost;
  }
}

/** The answer took too long or broke off on the way. Its cost is not known, but Anthropic may bill it. */
function isAnswerLost(error: unknown): boolean {
  if (error instanceof Anthropic.APIUserAbortError) return true;
  return error instanceof Anthropic.AnthropicError && !(error instanceof Anthropic.APIError);
}
