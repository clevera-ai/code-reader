/**
 * A change in one file can make facts from other files wrong: a menu item that dozens of facts mention gets a new name, a
 * limit is raised in a settings file. This finds those facts. Words pick the candidates, the reader says which of them the
 * change may touch, and those are looked at again next to their own code.
 */
import { EFFECTS, type EffectsAnswer } from "../read/answers.ts";
import { LikenessIndex, wordsOf, wordsOfFact } from "../read/likeness.ts";
import { factLine, fenced, promptFrom, shortNames } from "../read/prompt.ts";
import { askSafely } from "../read/read-units.ts";
import { plainFact, type Reading } from "../read/reading.ts";
import { forEachTogether, groupsOf } from "../read/together.ts";
import type { KnownFact } from "../types.ts";
import { changedText } from "./diffs.ts";

const MOST_PIECE_CHARACTERS = 30_000;
const FACTS_AT_ONCE = 80;
const LIKE_PER_PIECE = 25;
/** The share of a fact's words that must be in the change. */
const LEAST_LIKENESS = 0.3;
/** Enough when the change also removes a number the fact states. */
const LEAST_LIKENESS_WITH_NUMBER = 0.1;
const SHORTEST_LABEL = 3;
const LONGEST_LABEL = 60;
/** Text as it stands in code: between quotes, or between > and <. */
const TEXT_IN_CODE = /["'`>]([^"'`<>\n]{3,80})["'`<]/g;
/** Text on screen as it stands in our own list of it: `team.invite = Invite people`. */
const TEXT_IN_LIST = /^[^=\s]+ = (.{3,80})$/gm;

interface Suspicion {
  /** Diffs, or pieces of long ones. */
  changes: string[];
  facts: KnownFact[];
}

export async function findEffects(reading: Reading): Promise<void> {
  const facts = [...reading.known.values()].filter((fact) => {
    const home = reading.homes.get(fact.id);
    return home && reading.units.get(home.unit)?.state === "read" && !reading.told.has(fact.id);
  });
  if (facts.length === 0 || reading.diffs.size === 0) return;
  const index = new LikenessIndex(facts, wordsOfFact);
  const suspicions: Suspicion[] = [];
  const pieces = [...reading.diffs].flatMap(([path, diff]) => piecesOf(diff).map((text) => ({ path, text })));
  // Files are asked about together, because one often says what was taken away and another what came in its place.
  for (const together of groupsOf(pieces, ({ text }) => text.length, MOST_PIECE_CHARACTERS)) {
    const changes = together.map(({ text }) => text);
    // No need to ask about these: they quote a text that the app doesn't show any more.
    const outdated = factsQuoting(facts, goneFromApp(reading, changes));
    for (const { id } of outdated) remember(reading, id, changes);
    const touched = new Set(
      together.flatMap(({ path, text }) => [
        // Whatever else is said about the part of the app this file belongs to.
        ...facts.filter((fact) => isInUnitWith(reading, fact, path)),
        ...candidates(facts, index, text),
      ]),
    );
    for (const group of groupsOf(
      [...touched].filter((fact) => !outdated.has(fact)),
      () => 1,
      FACTS_AT_ONCE,
    ))
      suspicions.push({ changes, facts: group });
  }
  await forEachTogether(suspicions, async (suspicion) => {
    const isAnswered = await askSafely(reading, () => ask(reading, suspicion));
    // Without an answer every candidate is looked at, now or in the next run.
    if (!isAnswered) for (const { id } of suspicion.facts) remember(reading, id, suspicion.changes);
  });
}

function isInUnitWith(reading: Reading, fact: KnownFact, path: string): boolean {
  const unit = reading.homes.get(fact.id)?.unit ?? "";
  return reading.unitChanges.get(unit)?.some((change) => change.path === path) ?? false;
}

/** A long diff goes in several questions; no line of it is left out. */
export function piecesOf(diff: string): string[] {
  if (diff.length <= MOST_PIECE_CHARACTERS) return [diff];
  const lines = diff.split("\n").flatMap((line) => {
    const count = Math.ceil(line.length / MOST_PIECE_CHARACTERS) || 1;
    return Array.from({ length: count }, (_, part) =>
      line.slice(part * MOST_PIECE_CHARACTERS, (part + 1) * MOST_PIECE_CHARACTERS),
    );
  });
  return groupsOf(lines, (line) => line.length + 1, MOST_PIECE_CHARACTERS).map((group) => group.join("\n"));
}

/** Texts that these changes took away, and that are nowhere in the code or among the texts on screen now. */
function goneFromApp({ snapshot }: Reading, changes: string[]): string[] {
  const texts = new Set(changes.flatMap((change) => textsIn(linesOf(change, "-"))));
  const isLabel = (text: string) => /\p{L}{2,}\s+\p{L}{2,}/u.test(text) && text.length <= LONGEST_LABEL;
  const isShown = (text: string) =>
    [...snapshot.files.values()].some((file) => file.text.includes(text)) ||
    snapshot.wording.some(({ texts: shown }) => [...shown.values()].some((each) => each.includes(text)));
  return [...texts].filter((text) => isLabel(text) && !isShown(text));
}

/** "Live feeds" in a menu may be "Live Feeds" in a fact. */
function factsQuoting(facts: KnownFact[], texts: string[]): Set<KnownFact> {
  const wanted = texts.map((text) => text.toLowerCase());
  return new Set(
    facts.filter(({ statement, steps, screen, labels }) => {
      const said = [statement, screen, ...steps, ...labels].join("\n").toLowerCase();
      return wanted.some((text) => said.includes(text));
    }),
  );
}

const linesOf = (change: string, sign: "-" | "+"): string =>
  changedText(
    change
      .split("\n")
      .filter((line) => line.startsWith(sign))
      .join("\n"),
  );

const textsIn = (code: string): string[] =>
  [...code.matchAll(TEXT_IN_CODE), ...code.matchAll(TEXT_IN_LIST)].map(([, text]) => text);

function candidates(facts: KnownFact[], index: LikenessIndex<KnownFact>, change: string): KnownFact[] {
  const removed = linesOf(change, "-");
  const added = linesOf(change, "+");
  // Lines that were only added make new facts, but no old fact wrong.
  if (removed.trim() === "") return [];
  const isGone = (text: string) => removed.includes(text) && !added.includes(text);
  const goneTexts = [...new Set(textsIn(removed))].filter(isGone);
  const found = new Set<KnownFact>();
  for (const fact of facts) {
    const said = [fact.statement, ...fact.steps].join("\n");
    if (goneTexts.some((text) => said.includes(text))) found.add(fact);
    const names = [fact.area, fact.screen, ...fact.labels].filter((name) => name.length >= SHORTEST_LABEL);
    if (names.some(isGone)) found.add(fact);
  }
  const words = wordsOf(removed);
  const isRemovedNumber = (word: string) =>
    /^\p{N}+$/u.test(word) && words.has(word) && !wordsOf(added).has(word);
  const like = index.like(words, LIKE_PER_PIECE * 4, LEAST_LIKENESS_WITH_NUMBER, "item");
  let count = 0;
  for (const { item, score } of like) {
    if (count === LIKE_PER_PIECE) break;
    if (score < LEAST_LIKENESS && ![...wordsOfFact(item)].some(isRemovedNumber)) continue;
    found.add(item);
    count++;
  }
  return [...found];
}

async function ask(reading: Reading, { changes, facts }: Suspicion): Promise<void> {
  const names = shortNames(facts.map(({ id }) => id));
  const answer = await reading.reader.ask<EffectsAnswer>({
    name: "effects",
    rules: promptFrom("reader"),
    ask: promptFrom("effects", {
      changes: fenced("change", changes.join("\n")),
      facts: fenced("facts", facts.map((fact) => factLine(names.refOf(fact.id), plainFact(fact))).join("\n")),
    }),
    answer: EFFECTS,
    effort: "medium",
  });
  for (const ref of answer.facts) {
    const id = names.idOf(ref);
    if (id !== undefined) remember(reading, id, changes);
  }
}

function remember(reading: Reading, id: string, changes: string[]): void {
  reading.lookAgain.set(id, [...new Set([...(reading.lookAgain.get(id) ?? []), ...changes])]);
}
