/** Whether lines that a model copied are really in what it was shown. What it only believes to have seen proves nothing. */

/** Shorter than this, a line is found nearly everywhere: `});`. */
const SHORTEST_QUOTE = 3;

/** Spaces and escapes are what a copy gets wrong without meaning anything else. */
const plain = (text: string): string => text.replace(/[\s\\]+/g, "");

export class ShownText {
  readonly #text: string;

  constructor(texts: string[]) {
    this.#text = plain(texts.join("\n"));
  }

  /** A quote of several lines may leave some out in between. */
  has(quote: string): boolean {
    const lines = quote
      .split("\n")
      .map(plain)
      .filter((line) => line !== "");
    const isLongEnough = lines.join("").length >= SHORTEST_QUOTE;
    return isLongEnough && lines.every((line) => this.#text.includes(line));
  }
}
