/**
 * Cuts a very large file into parts a model can take. The first part keeps the path of the file; the others are called
 * `path (part 2)` and so on, and are handled as files of their own from then on.
 */
import { tokensOf } from "../select/tokens.ts";

/** About a third of what goes into one question, so that a part still fits beside the files it belongs to. */
export const LARGEST_PART_TOKENS = 25_000;

export function inParts(path: string, text: string): { path: string; text: string }[] {
  // There are never more tokens than characters, so most files are settled without counting.
  if (text.length <= LARGEST_PART_TOKENS || tokensOf(text) <= LARGEST_PART_TOKENS) return [{ path, text }];
  const parts: string[] = [];
  let lines: string[] = [];
  let tokens = 0;
  for (const line of linesOf(text)) {
    const size = tokensOf(line);
    // From three quarters on, a part ends where something new begins: a line without indentation after an empty one.
    const isGoodPlace =
      lines.at(-1)?.trim() === "" && /^\S/.test(line) && tokens > LARGEST_PART_TOKENS * 0.75;
    if (lines.length > 0 && (isGoodPlace || tokens + size > LARGEST_PART_TOKENS)) {
      parts.push(lines.join(""));
      lines = [];
      tokens = 0;
    }
    lines.push(line);
    tokens += size;
  }
  parts.push(lines.join(""));
  return parts.map((part, index) => ({
    path: index === 0 ? path : `${path} (part ${index + 1})`,
    text: part,
  }));
}

/** Lines with their line end. A line longer than a part is cut too. */
function* linesOf(text: string): Generator<string> {
  let start = 0;
  while (start < text.length) {
    const lineEnd = text.indexOf("\n", start);
    const end = Math.min(lineEnd < 0 ? text.length : lineEnd + 1, start + LARGEST_PART_TOKENS);
    yield text.slice(start, end);
    start = end;
  }
}
