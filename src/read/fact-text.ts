/**
 * A fact's text: tidying what a model wrote, and telling whether two texts say the same. Clevera compares facts in the same
 * way: everything but the prose must be equal before a change can count as "only worded differently".
 */
import { randomBytes } from "node:crypto";
import type { Fact } from "../types.ts";

/** Clevera's limits for each field. */
const MOST = {
  area: 80,
  screen: 80,
  route: 160,
  statement: 400,
  step: 240,
  steps: 12,
  label: 120,
  labels: 20,
  values: 20,
  valueName: 60,
  value: 120,
  names: 10,
  name: 80,
  why: 200,
};

/** Random, so that nothing about the code can be guessed from it and nothing in the code can change it. */
export const newFactId = (): string => `fct_${randomBytes(6).toString("hex")}`;

/** One line, no longer than `most`: it ends after a sentence when one ends late enough, else after a word. */
export function shorten(text: string, most: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= most) return line;
  const start = line.slice(0, most - 1);
  const sentenceEnd = start.lastIndexOf(". ");
  if (sentenceEnd > most / 2) return start.slice(0, sentenceEnd + 1);
  const wordEnd = start.lastIndexOf(" ");
  return `${start.slice(0, wordEnd > 0 ? wordEnd : start.length)}…`;
}

export const tidyWhy = (why: string): string => shorten(why, MOST.why);

function texts(items: string[], count: number, most: number): string[] {
  const lines = items.map((item) => shorten(item, most)).filter((line) => line !== "");
  return [...new Set(lines)].slice(0, count);
}

/** Only the fields of a fact, each within its limit. Null when there is no sentence in it. */
export function tidyFact(written: Fact): Fact | null {
  const statement = shorten(written.statement, MOST.statement);
  if (statement === "") return null;
  return {
    kind: written.kind,
    area: shorten(written.area, MOST.area),
    screen: shorten(written.screen, MOST.screen),
    route: shorten(written.route, MOST.route),
    statement,
    // Steps may repeat ("Select Save"), so they are not made unique.
    steps: written.steps
      .map((step) => shorten(step, MOST.step))
      .filter((step) => step !== "")
      .slice(0, MOST.steps),
    labels: texts(written.labels, MOST.labels, MOST.label),
    values: written.values
      .slice(0, MOST.values)
      .map(({ name, value }) => ({ name: shorten(name, MOST.valueName), value: shorten(value, MOST.value) })),
    roles: texts(written.roles, MOST.names, MOST.name),
    plans: texts(written.plans, MOST.names, MOST.name),
    available: written.available,
    gate: written.gate,
  };
}

const numbersIn = (fact: Fact): string[] =>
  [fact.statement, ...fact.steps].join("\n").match(/\p{Nd}+/gu) ?? [];

/** Everything about a fact that can be compared without judgement. Order means nothing. */
function comparable(fact: Fact): string {
  return JSON.stringify([
    [fact.kind, fact.area, fact.screen, fact.route, fact.gate, fact.available],
    fact.labels.toSorted(),
    fact.roles.toSorted(),
    fact.plans.toSorted(),
    fact.values.map(({ name, value }) => JSON.stringify([name, value])).toSorted(),
    fact.steps.length,
    numbersIn(fact).toSorted(),
  ]);
}

export function isSameText(one: Fact, other: Fact): boolean {
  const prose = (fact: Fact) => [fact.statement, ...fact.steps].join("\n");
  return comparable(one) === comparable(other) && prose(one) === prose(other);
}

/**
 * The same but for what no reader of the fact sees: where it is filed, and what a feature that is there depends on. A screen
 * with a new name makes no fact about it wrong; steps that name it do change.
 */
export function isSameToReaders(one: Fact, other: Fact): boolean {
  const { area, screen, route, gate } = one;
  return isSameText(one, { ...other, area, screen, route, gate });
}

/**
 * The known fact with only its prose replaced, for a change of wording. Null when the new prose brings other numbers or
 * steps: that is a change of meaning, whatever the model called it.
 */
export function reworded(known: Fact, now: Fact): Fact | null {
  const result = { ...known, statement: now.statement, steps: now.steps };
  return comparable(result) === comparable(known) ? result : null;
}
