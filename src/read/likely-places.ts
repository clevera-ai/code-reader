/**
 * Where in the code a fact probably comes from, when that isn't known: after a move with changes, or when there are no notes.
 * It compares the fact's words with the words of every unit. This only decides where to ask; the model that reads the code
 * there decides whether the fact is really in it.
 */
import type { Fact } from "../types.ts";
import { wordsOf, wordsOfFact } from "./likeness.ts";
import { currentText, type Reading } from "./reading.ts";

const PLACES_PER_FACT = 3;
/** At least this share of the fact's words, rare ones counting more, must be there. */
const LEAST_SCORE = 0.3;
const PAUSE_EVERY = 40;
/** So many of the places that share words are searched for the exact texts. */
const PLACES_TO_SEARCH = 40;
/** What a fact quotes from the screen, in the quotation marks of any language. */
const QUOTED = /["“”„«»「」]([^"“”„«»「」]+)["“”„«»「」]/g;

interface Place {
  /** A unit id, or for skipped files the path in the plan. */
  id: string;
  isSkipped: boolean;
  files: string[];
}

export interface Guesses {
  units: Map<string, string[]>;
  /** Facts that look most like files the plan leaves out: fact id → path in the plan. */
  skipped: Map<string, string>;
}

export async function likelyPlaces(reading: Reading, ids: string[]): Promise<Guesses> {
  const guesses: Guesses = { units: new Map(), skipped: new Map() };
  if (ids.length === 0) return guesses;
  const facts = ids.map((id) => ({ id, fact: currentText(reading, id)!, words: new Set<string>() }));
  for (const each of facts) each.words = wordsOfFact(each.fact);
  const wanted = new Set(facts.flatMap(({ words }) => [...words]));

  const places = placesOf(reading);
  const found = await wordsFoundIn(reading, places, wanted);
  const rarity = rarityOf(found);
  const factsByWord = new Map<string, number[]>();
  for (const [index, { words }] of facts.entries()) {
    for (const word of words) factsByWord.set(word, [...(factsByWord.get(word) ?? []), index]);
  }
  const scores = facts.map(() => [] as { place: Place; score: number }[]);
  for (const [index, place] of places.entries()) {
    const sums = new Map<number, number>();
    for (const word of found[index]) {
      for (const fact of factsByWord.get(word) ?? []) {
        sums.set(fact, (sums.get(fact) ?? 0) + (rarity.get(word) ?? 0));
      }
    }
    for (const [fact, sum] of sums) scores[fact].push({ place, score: sum });
  }
  for (const [index, { id, fact, words }] of facts.entries()) {
    const best = bestPlaces(reading, fact, scores[index], sumOf(words, rarity));
    const units = best.filter(({ place }) => !place.isSkipped).map(({ place }) => place.id);
    guesses.units.set(id, units);
    if (best[0]?.place.isSkipped) guesses.skipped.set(id, best[0].place.id);
  }
  return guesses;
}

function placesOf(reading: Reading): Place[] {
  const places: Place[] = [...reading.units.values()].map(({ id, files }) => ({
    id,
    files,
    isSkipped: false,
  }));
  const paths = [...reading.snapshot.files.keys()];
  for (const { path } of reading.plan.skip) {
    const folder = path.endsWith("/") ? path : `${path}/`;
    const files = paths.filter((file) => file === path || file.startsWith(folder));
    if (files.length > 0) places.push({ id: path, files, isSkipped: true });
  }
  return places;
}

async function wordsFoundIn(reading: Reading, places: Place[], wanted: Set<string>): Promise<Set<string>[]> {
  const found: Set<string>[] = [];
  for (const [index, place] of places.entries()) {
    const here = new Set<string>();
    for (const path of place.files) {
      const text = reading.snapshot.files.get(path)?.text ?? "";
      for (const word of wordsOf(`${path}\n${text}`)) if (wanted.has(word)) here.add(word);
    }
    found.push(here);
    // Lets the timer that reports to Clevera run.
    if (index % PAUSE_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  return found;
}

function rarityOf(found: Set<string>[]): Map<string, number> {
  const count = new Map<string, number>();
  for (const words of found) for (const word of words) count.set(word, (count.get(word) ?? 0) + 1);
  return new Map([...count].map(([word, places]) => [word, Math.log(1 + found.length / places)]));
}

const sumOf = (words: Set<string>, rarity: Map<string, number>): number =>
  // A word that is nowhere in the code says nothing about where the fact is.
  [...words].reduce((sum, word) => sum + (rarity.get(word) ?? 0), 0);

/** The places with the best scores; words on screen that are there letter for letter count extra. */
function bestPlaces(
  reading: Reading,
  fact: Fact,
  scores: { place: Place; score: number }[],
  most: number,
): { place: Place; score: number }[] {
  const byScore = (one: { score: number }, two: { score: number }) => two.score - one.score;
  const candidates = scores.sort(byScore).slice(0, PLACES_TO_SEARCH);
  const quoted = [fact.statement, ...fact.steps].flatMap((text) =>
    [...text.matchAll(QUOTED)].map(([, words]) => words),
  );
  const phrases = [...quoted, ...fact.labels, ...fact.values.map(({ value }) => value)].filter(
    (text) => text.length > 3,
  );
  const rated = candidates.map(({ place, score }) => {
    const texts = place.files.map((path) => reading.snapshot.files.get(path)?.text ?? "");
    const there = phrases.filter((phrase) => texts.some((text) => text.includes(phrase))).length;
    const extra = phrases.length === 0 ? 0 : there / phrases.length;
    return { place, score: score / Math.max(most, 1e-9) + extra };
  });
  return rated
    .filter(({ score }) => score >= LEAST_SCORE)
    .sort(byScore)
    .slice(0, PLACES_PER_FACT);
}
