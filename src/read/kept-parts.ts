/**
 * A person approved every part of a known fact. When a change corrects one, a reader likes to write the whole fact anew, and a
 * condition that is still right gets lost on the way. So our own code lists what the new text leaves out, and each of those parts
 * needs the changed line that made it false; without one it has to come back.
 */
import type { Fact } from "../types.ts";
import { isChangedLine } from "../update/diffs.ts";
import type { Proof } from "./answers.ts";
import { wordsOf } from "./likeness.ts";

/** A part is still there when most of its words are, in any order. */
const MOST_OF = 0.6;
/** "cancel" and "cancelling" are one word here. */
const SAME_BEGINNING = 5;
type Value = Fact["values"][number];
const LISTS = ["steps", "values", "roles", "plans", "needs"] as const;

/** The parts of the old text that the new one doesn't have any more, word for word as they were. */
export function partsLeftOut(old: Fact, now: Fact): string[] {
  const words = wordsOf(JSON.stringify([now.statement, now.labels, ...LISTS.map((list) => now[list])]));
  const beginnings = new Set([...words].map(beginningOf));
  const clauses = old.statement.split(/[,;:()–—]\s*|[.!?]\s+/).map((clause) => clause.replace(/[.!?]$/, ""));
  const entries = LISTS.flatMap((list) =>
    old[list].map((entry) => (typeof entry === "string" ? entry : valueText(entry))),
  );
  const changed = old.values.filter((value) => hasOtherValue(value, now)).map(valueText);
  const missing = [...clauses, ...entries].filter((part) => shareIn(beginnings, part) < MOST_OF);
  return [...new Set([...missing, ...changed])];
}

/** Values are often worded alike, so "Disc: resets to 1" is held against what the new text says of the disc and nothing else. */
function hasOtherValue({ name, value }: Value, now: Fact): boolean {
  const same = now.values.filter((other) => other.name === name);
  if (same.length === 0) return false;
  const beginnings = new Set([...wordsOf(same.map((other) => other.value).join(" "))].map(beginningOf));
  return shareIn(beginnings, value) < MOST_OF;
}

/**
 * Those of them that no changed line made false. A number needs nobody to say so when the change took it
 * out of the code, or when the same value now has one that the change brought.
 */
export function partsLostWithoutReason(old: Fact, now: Fact, { gone }: Proof, diffs: string[]): string[] {
  const outdated = numbersMoved(diffs, "-", "+");
  const brought = numbersMoved(diffs, "+", "-");
  const isReplaced = ({ name, value }: Value) =>
    now.values.some(
      (other) => other.name === name && numbersIn(other.value).some((each) => brought.has(each)),
    ) && numbersIn(value).length > 0;
  const replaced = new Set(old.values.filter(isReplaced).map(valueText));
  const founded = gone.filter(({ line }) => isChangedLine(line, diffs));
  const named = founded.map(({ what }) => new Set([...wordsOf(what)].map(beginningOf)));
  return partsLeftOut(old, now).filter((part) => {
    const isOutdated = replaced.has(part) || numbersIn(part).some((number) => outdated.has(number));
    return !isOutdated && !named.some((words) => shareIn(words, part) >= MOST_OF);
  });
}

/**
 * A role, a plan, a condition or a value that was left out without a reason needs no writer to come back: it is an entry of its
 * own. So a correction that is right isn't thrown away because "Business plan" went missing on the way.
 */
export function withEntriesBack(old: Fact, now: Fact, proof: Proof, diffs: string[]): Fact {
  const lost = new Set(partsLostWithoutReason(old, now, proof, diffs));
  const allOf = (list: "roles" | "plans" | "needs") => [
    ...now[list],
    ...old[list].filter((entry) => lost.has(entry)),
  ];
  const values = old.values.filter((value) => lost.has(valueText(value)));
  const names = new Set(values.map(({ name }) => name));
  return {
    ...now,
    roles: allOf("roles"),
    plans: allOf("plans"),
    needs: allOf("needs"),
    values: [...now.values.filter(({ name }) => !names.has(name)), ...values],
  };
}

/** Numbers on lines with one sign, and on none with the other. */
function numbersMoved(diffs: string[], from: "-" | "+", to: "-" | "+"): Set<string> {
  const lines = diffs.flatMap((diff) => diff.split("\n"));
  const numbersOn = (sign: string) =>
    new Set(lines.filter((line) => line.startsWith(sign)).flatMap(numbersIn));
  const others = numbersOn(to);
  return new Set([...numbersOn(from)].filter((number) => !others.has(number)));
}

const valueText = ({ name, value }: Value): string => `${name}: ${value}`;

const numbersIn = (value: unknown): string[] => JSON.stringify(value).match(/\p{Nd}+/gu) ?? [];

/** Numbers that this text has and none of the facts, or the other way round: those are limits that would get lost. */
export function numbersThatDiffer(text: Fact, facts: Fact[]): { made: string[]; lost: string[] } {
  const [mine, theirs] = [new Set(numbersIn(text)), new Set(facts.flatMap(numbersIn))];
  const stated = facts.flatMap(({ statement, values, needs }) => numbersIn([statement, values, needs]));
  return {
    made: [...mine].filter((number) => !theirs.has(number)),
    lost: stated.filter((number) => !mine.has(number)),
  };
}

/** May this fact go, because the other one says all of it? A limit, a period or a price that only this one has keeps it. */
export const saysAllOf = (text: Fact, fact: Fact): boolean =>
  numbersThatDiffer(text, [fact]).lost.length === 0;

const beginningOf = (word: string): string => word.slice(0, SAME_BEGINNING);

function shareIn(beginnings: Set<string>, part: string): number {
  const words = [...wordsOf(part)];
  if (words.length === 0) return 1;
  return words.filter((word) => beginnings.has(beginningOf(word))).length / words.length;
}
