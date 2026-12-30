/**
 * What another repository of the product has to do with a fact. A plugin reads what its core collected, a screen shows what a
 * server decided: the condition stands there, and nothing in this code says so. Our code finds the names both use and tells
 * the model, which may then ask for the lines. A fact proven by such lines is looked at again when they change.
 */
import { IMPORTS, LONGEST_LINE, placesElsewhere, placesHere } from "../select/find-lines.ts";
import type { Evidence, OtherRepository, Snapshot } from "../types.ts";
import { diffOf } from "../update/diffs.ts";
import type { Proof } from "./answers.ts";
import { ShownText } from "./quotes.ts";
import type { Reading } from "./reading.ts";

/** `max_seats`, `max-seats`, `getSeats`, `Max_Seats`, `MaxSeats`: a name of several words. */
const NAME = /[A-Za-z][A-Za-z0-9]*(?:[_-][A-Za-z0-9]+)+|[A-Za-z][a-z0-9]+(?:[A-Z][a-z0-9]+)+/g;
/** A name in more files than this belongs to how the other code is built. */
const MOST_FILES = 4;
const MOST_NAMES = 10;

/**
 * Names in these files that another repository gives a value or a body and this one doesn't, as they are written there: the
 * rarest first. What both only use, such as the names of a framework, is none.
 */
export function namesShared(paths: string[], snapshot: Snapshot): string[] {
  if (!snapshot.others?.length) return [];
  const here = namesGiven(snapshot);
  const files = snapshot.others.map((other) => namesGiven(other.snapshot));
  const own = new Set(
    paths
      .flatMap((path) => snapshot.files.get(path)?.text.split("\n") ?? [])
      .flatMap(namesIn)
      .map(wordsOf),
  );
  const found = files.flatMap((theirs) =>
    [...own].flatMap((words) =>
      [...(theirs.get(words) ?? [])]
        .filter(([name, count]) => count <= MOST_FILES && !here.get(words)?.has(name))
        .map(([name, count]) => ({ name, count })),
    ),
  );
  found.sort((one, two) => one.count - two.count || two.name.length - one.name.length);
  return [...new Set(found.map(({ name }) => name))].slice(0, MOST_NAMES);
}

const namesIn = (line: string): string[] =>
  line.length > LONGEST_LINE || IMPORTS.test(line) ? [] : (line.match(NAME) ?? []);

/** `max-seats`, `max_seats` and `maxSeats` are one name: each language and each file has its own way to write it. */
const wordsOf = (name: string): string => name.replace(/[_-]/g, "").toLowerCase();

const given = new WeakMap<Snapshot, Map<string, Map<string, number>>>();

/** The words of a name → each way it is written → the number of files that give it a value or a body. */
function namesGiven(snapshot: Snapshot): Map<string, Map<string, number>> {
  const known = given.get(snapshot);
  if (known) return known;
  const names = new Map<string, Map<string, number>>();
  for (const { text } of snapshot.files.values()) {
    const inFile = new Set(
      text.split("\n").flatMap((line) => namesIn(line).filter((name) => gives(line, name))),
    );
    for (const name of inFile) {
      const spellings = names.get(wordsOf(name)) ?? new Map<string, number>();
      spellings.set(name, (spellings.get(name) ?? 0) + 1);
      names.set(wordsOf(name), spellings);
    }
  }
  given.set(snapshot, names);
  return names;
}

/** `function maxSeats(`, `maxSeats = 5`, `'max_seats' => 5`, `data['max_seats'] = 5` */
function gives(line: string, name: string): boolean {
  const at = line.indexOf(name);
  return (
    /\b(?:function|func|fun|fn|def|class|interface|trait|enum)\s+&?$/.test(line.slice(0, at)) ||
    /^["'`]?\]?\s*(?::(?!:)|[+.-]?=(?!=))/.test(line.slice(at + name.length))
  );
}

/** For whoever proves a fact from these files. */
export function aboutOthers(paths: string[], snapshot: Snapshot): string {
  const names = namesShared(paths, snapshot);
  if (names.length === 0) return "";
  const repositories = snapshot.others!.map(({ name }) => name).join(" and ");
  return `Another repository of this product (${repositories}) works with these names from its files too: ${names.join(", ")}. If what the fact says is decided, collected or limited there, look the name up before you judge.`;
}

/**
 * The names whose lines in another repository prove this fact. Only names that this code has too: the notes can be opened by
 * everyone who can read this repository, and that may be more people than can read the other one.
 */
export function restsOn(proof: Proof, files: string[], names: string[], snapshot: Snapshot): string[] {
  if (!snapshot.others?.length) return [];
  const quotes = [proof.decided_by, proof.met_at, ...proof.needs.map(({ line }) => line)];
  const here = wordsHere(snapshot);
  const lines = names.flatMap((name) => placesHere(name, snapshot, () => false).map((place) => place.lines));
  const texts = files.flatMap((path) => snapshot.files.get(path)?.text ?? []);
  // A line that both have, such as the head of a function, is from here.
  const own = new ShownText([...texts, ...lines]);
  return names.filter((name) => {
    if (!here.has(wordsOf(name))) return false;
    const theirs = new ShownText(placesElsewhere(name, snapshot).map(({ lines }) => lines));
    return quotes.some((quote) => quote.trim() !== "" && !own.has(quote) && theirs.has(quote));
  });
}

const written = new WeakMap<Snapshot, Set<string>>();

/** All names in this code. */
function wordsHere(snapshot: Snapshot): Set<string> {
  const known = written.get(snapshot);
  if (known) return known;
  const words = new Set<string>();
  for (const { text } of snapshot.files.values()) {
    for (const name of text.match(NAME) ?? []) words.add(wordsOf(name));
  }
  written.set(snapshot, words);
  return words;
}

/** Marks the facts that rest on lines of another repository which are different now, with what changed in them. */
export function findChangesElsewhere(reading: Reading, older: OtherRepository[]): void {
  if (older.length === 0) return;
  const before: Snapshot = { ...reading.snapshot, others: older };
  const names = new Set(older.map(({ name }) => name));
  const others = (reading.snapshot.others ?? []).filter(({ name }) => names.has(name));
  const now: Snapshot = { ...reading.snapshot, others };
  const changes = new Map<string, string[]>();
  for (const [id, { elsewhere = [] }] of reading.homes) {
    const found = elsewhere.flatMap((name) => {
      if (!changes.has(name)) changes.set(name, changesNaming(name, before, now));
      return changes.get(name)!;
    });
    if (found.length > 0)
      reading.lookAgain.set(id, [...new Set([...(reading.lookAgain.get(id) ?? []), ...found])]);
  }
}

function changesNaming(name: string, before: Snapshot, now: Snapshot): string[] {
  const linesIn = (snapshot: Snapshot) =>
    new Map(placesElsewhere(name, snapshot).map(({ path, lines }) => [path, lines]));
  const old = linesIn(before);
  const current = linesIn(now);
  return [...new Set([...old.keys(), ...current.keys()])].flatMap((path) => {
    const was = old.get(path) ?? "";
    const is = current.get(path) ?? "";
    return was === is ? [] : [diffOf(path, `${was}\n`, `${is}\n`)];
  });
}

export const elsewhereOf = (...places: (Pick<Evidence, "elsewhere"> | undefined)[]): string[] => [
  ...new Set(places.flatMap((place) => place?.elsewhere ?? [])),
];
