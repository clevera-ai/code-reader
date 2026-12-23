/** What a model is asked, and what both models have in common. */
import type { Schema } from "../read/answers.ts";
import type { RunLimits } from "../run-limits.ts";
import type { Keys } from "./keys.ts";
import type { Budget } from "./pace.ts";

export interface Question {
  /** Which kind of question this is; it is also the name of its prompt and of its answer. */
  name: string;
  /** Who the model is and which rules it follows. */
  rules: string;
  /** Files that come with many questions. First, so that the provider can reuse its work on them. */
  shared?: string;
  /** Files of this question. */
  code?: string;
  ask: string;
  answer: Schema;
  effort: "low" | "medium" | "high";
}

export interface ModelAccess {
  keys: Keys;
  budget: Budget;
  limits: RunLimits;
  /** One line a call: counts and cost, never text. */
  log(line: Record<string, string | number>): void;
}

/** Dollars per million tokens. */
export interface Price {
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
}

export interface Usage {
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
}

export function costOf(usage: Usage, price: Price): number {
  const total =
    usage.input * price.input +
    usage.cached * price.cached +
    usage.cacheWrite * price.cacheWrite +
    usage.output * price.output;
  return total / 1_000_000;
}

/** Never less than the real number: code has at least 2.5 characters a token, Chinese and Japanese about one. */
export function mostTokens(text: string): number {
  // Every character outside the Latin, Greek and Cyrillic blocks counts as a token of its own.
  const wide = text.match(/[^\u0000-\u04ff]/g)?.length ?? 0;
  return Math.ceil((text.length - wide) / 2.5) + wide;
}

export function mostCost(text: string, mostOutput: number, price: Price): number {
  return costOf({ input: 0, cached: 0, cacheWrite: mostTokens(text), output: mostOutput }, price);
}
