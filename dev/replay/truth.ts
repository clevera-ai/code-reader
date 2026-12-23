/**
 * The made-up product facts of a replay. A real model reads code; this takes some of the sentences that stand between quotes
 * or tags in a file, and says that a customer sees them. That is enough to know, for every commit, exactly which facts are
 * right: so a lost, doubled or stale fact can be found without judgement.
 */
import type { Snapshot } from "../../src/types.ts";

/** "Two or more words" between quotes, or between > and <. */
const SENTENCE = /["'>]([A-Z][a-z]+(?: [A-Za-z0-9]+){2,8})[.!?]?["'<]/g;

/** What stays the same when only a number in the sentence changes: this is what makes it "the same fact". */
export const anchorOf = (sentence: string): string => sentence.replace(/\d+/g, "#");

function isChosen(anchor: string, oneIn: number): boolean {
  let hash = 7;
  for (const character of anchor) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_003;
  return hash % oneIn === 0;
}

/** Anchor → sentence. `oneIn`: takes only every n-th, so that a large repository has a reasonable number. */
export function sentencesIn(text: string, oneIn: number): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, sentence] of text.matchAll(SENTENCE)) {
    const anchor = anchorOf(sentence);
    if (isChosen(anchor, oneIn) && !found.has(anchor)) found.set(anchor, sentence);
  }
  return found;
}

/** All versions of each sentence in a commit: two files may state different numbers. */
export function truthOf(snapshot: Snapshot, oneIn: number): Map<string, Set<string>> {
  const truth = new Map<string, Set<string>>();
  for (const { text } of snapshot.files.values()) {
    for (const [anchor, sentence] of sentencesIn(text, oneIn)) {
      truth.set(anchor, (truth.get(anchor) ?? new Set()).add(sentence));
    }
  }
  return truth;
}

export const WORDINGS = [
  (sentence: string) => `People see "${sentence}" on this screen.`,
  (sentence: string) => `This screen shows people "${sentence}".`,
  (sentence: string) => `The screen says "${sentence}" to people.`,
];

export function statementFor(sentence: string, random: () => number): string {
  return WORDINGS[Math.floor(random() * WORDINGS.length)](sentence);
}

/** The sentence a fact is about; undefined for a fact this file didn't make. */
export function sentenceOf(statement: string): string | undefined {
  return /"([^"]+)"/.exec(statement)?.[1];
}

export function factAbout(statement: string, path: string) {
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
    needs: [],
    available: true,
    gate: "none",
    files: [path],
  };
}

/** The control that finishes every task of a replay. */
export const CONTROL = "Save";

export function taskAbout<Written extends { statement: string }>(fact: Written) {
  const steps = ["Open the screen.", `Click ${CONTROL}.`];
  return { does: sentenceOf(fact.statement)!, controls: [CONTROL], fact: { ...fact, kind: "task", steps } };
}
