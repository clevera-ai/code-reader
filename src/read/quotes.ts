/** Whether lines that a model copied are really in what it was shown. What it only believes to have seen proves nothing. */

/** Shorter than this, a line is found nearly everywhere: `});`. */
const SHORTEST_QUOTE = 3;

/** Spaces and escapes are what a copy gets wrong without meaning anything else. */
const plain = (text: string): string => text.replace(/[\s\\]+/g, "");

/** Marks that a copy puts around the line. */
const withoutMarks = (line: string): string => line.replace(/^["'`]+|["'`]+[,;]?$/g, "");

/** A copy may put together what stands on neighbouring lines, such as a button and the condition around it. */
const MOST_PIECES = 3;
const SHORTEST_PIECE = 5;
const NEAR = 400;
const MOST_PLACES = 20;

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
    return isLongEnough && lines.every((line) => this.#hasLine(line) || this.#hasUnmarked(line));
  }

  #hasUnmarked(line: string): boolean {
    const inside = withoutMarks(line);
    return inside.length >= SHORTEST_QUOTE && inside !== line && this.#hasLine(inside);
  }

  #hasLine(line: string): boolean {
    return this.#text.includes(line) || this.#hasPieces(line);
  }

  /** Every piece of the line is there letter for letter, all of them close together. */
  #hasPieces(line: string): boolean {
    const longest = piecesOf(line, this.#text)?.sort((one, two) => two.length - one.length)[0];
    if (longest === undefined) return false;
    let at = this.#text.indexOf(longest);
    for (let place = 0; at >= 0 && place < MOST_PLACES; place++) {
      const near = this.#text.slice(Math.max(0, at - NEAR), at + longest.length + NEAR);
      if (piecesOf(line, near)) return true;
      at = this.#text.indexOf(longest, at + 1);
    }
    return false;
  }
}

/** Cuts a line into the fewest pieces that are in the text; null when they would be too many or too short. */
function piecesOf(line: string, text: string): string[] | null {
  const pieces: string[] = [];
  for (let start = 0; start < line.length; start += pieces.at(-1)!.length) {
    let end = line.length;
    while (end - start >= SHORTEST_PIECE && !text.includes(line.slice(start, end))) end--;
    if (end - start < SHORTEST_PIECE || pieces.length === MOST_PIECES) return null;
    pieces.push(line.slice(start, end));
  }
  return pieces;
}
