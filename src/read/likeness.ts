/**
 * Finds texts that may be about the same thing, without a model: they share words, and rare words count for more. This only
 * picks candidates. Whether two facts really say the same is always decided by a model that sees both.
 */
import type { Fact } from "../types.ts";

/** Words of at least two characters, numbers, and single characters of languages written without spaces. */
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}]{2,}|\p{N}/gu;
/** Where a name in code has a word inside: `maxTeamSize` → `max Team Size`. */
const WORD_INSIDE_NAME = /(\p{Ll})(?=\p{Lu})/gu;

export function wordsOf(text: string): Set<string> {
  const words = text.replace(WORD_INSIDE_NAME, "$1 ").toLowerCase().match(WORD) ?? [];
  return new Set(words);
}

export function wordsOfFact(fact: Fact): Set<string> {
  const values = fact.values.flatMap(({ name, value }) => [name, value]);
  return wordsOf([fact.screen, fact.statement, ...fact.steps, ...fact.labels, ...values].join(" "));
}

const MOST_PLACES = 300;

export interface Like<Item> {
  item: Item;
  /** 0 to 1. */
  score: number;
}

/** A collection that can be asked "what in here is like this?". */
export class LikenessIndex<Item> {
  readonly #items: { item: Item; words: Set<string>; weight: number }[] = [];
  readonly #byWord = new Map<string, number[]>();
  readonly #total: number;

  constructor(items: Item[], wordsOfItem: (item: Item) => Set<string>) {
    this.#total = items.length;
    for (const item of items) {
      const words = wordsOfItem(item);
      for (const word of words) {
        const places = this.#byWord.get(word);
        if (places) places.push(this.#items.length);
        else this.#byWord.set(word, [this.#items.length]);
      }
      this.#items.push({ item, words, weight: 0 });
    }
    for (const entry of this.#items) entry.weight = this.#weightOf(entry.words);
  }

  /**
   * The best `count` that reach `least`, best first. "both": the two have about the same words. "item": the words of the
   * item are in `words`, however many others there are.
   */
  like(words: Set<string>, count: number, least: number, measure: "both" | "item" = "both"): Like<Item>[] {
    const shared = new Map<number, number>();
    for (const word of words) {
      const places = this.#byWord.get(word);
      const weight = places ? this.#rarity(places.length) : 0;
      if (!places || weight === 0) continue;
      for (const place of places) shared.set(place, (shared.get(place) ?? 0) + weight);
    }
    const own = this.#weightOf(words);
    const found: Like<Item>[] = [];
    for (const [place, weight] of shared) {
      const { item, weight: other } = this.#items[place];
      const possible = measure === "both" ? Math.sqrt(own * other) : other;
      const score = weight / Math.max(1e-9, possible);
      if (score >= least) found.push({ item, score });
    }
    return found.sort((one, two) => two.score - one.score).slice(0, count);
  }

  #weightOf(words: Set<string>): number {
    let weight = 0;
    for (const word of words) weight += this.#rarity(this.#byWord.get(word)?.length ?? 1);
    return weight;
  }

  /** A word that is nearly everywhere tells nothing, and in a large collection it would only cost time. */
  #rarity(places: number): number {
    if (places > Math.max(MOST_PLACES, this.#total / 20)) return 0;
    return Math.log(1 + this.#total / places) + 0.1;
  }
}
