/**
 * A fact's text: tidying what a model wrote, and telling whether two texts say the same. Clevera compares facts in the same
 * way: everything but the prose must be equal before a change can count as "only worded differently".
 */
import { randomBytes } from "node:crypto";
import type { Fact } from "../types.ts";

const LONGEST_WHY = 200;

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

export const tidyWhy = (why: string): string => shorten(why, LONGEST_WHY);

const inOneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

function texts(items: string[]): string[] {
  return [...new Set(items.map(inOneLine))].filter((line) => line !== "");
}

/**
 * Only the fields of a fact, each text in one line. Nothing is cut off: what is too long is written again (`faults.ts`). Null
 * when there is no sentence in it.
 */
export function tidyFact(written: Fact): Fact | null {
  const statement = inOneLine(written.statement);
  if (statement === "") return null;
  return {
    kind: written.kind,
    area: inOneLine(written.area),
    screen: inOneLine(written.screen),
    route: inOneLine(written.route),
    statement,
    // Steps may repeat ("Select Save"), so they are not made unique.
    steps: written.steps.map(inOneLine).filter((step) => step !== ""),
    labels: texts(written.labels),
    values: written.values.map(({ name, value }) => ({ name: inOneLine(name), value: inOneLine(value) })),
    roles: texts(written.roles),
    plans: texts(written.plans),
    needs: texts(written.needs),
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
    fact.needs.toSorted(),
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
