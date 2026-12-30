/** Where functions begin and end in code of any language, by how far their lines are indented. */
const STARTS_FUNCTION =
  /\bfunction\b|\bfn\b|\bdef\b|\bfunc\b|\bfun\b|=>\s*\{\s*$|^\s*(?:(?:public|private|protected|static|async|override|final)\s+)*[\w$]+\s*\([^;]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{\s*$/;
/** Where a class or a module begins its work. */
const STARTS_FILE = /\b(?:__construct|constructor|__init__|initialize)\s*\(/;

export const indentOf = (line: string): number => line.length - line.trimStart().length;
export const hasWords = (line: string): boolean => /[\p{L}\p{N}]/u.test(line);

/** The line where the function begins that this line is in. */
export function startOfFunction(lines: string[], at: number): number | null {
  let indent = indentOf(lines[at]);
  for (let above = at - 1; above >= 0; above--) {
    if (!hasWords(lines[above]) || indentOf(lines[above]) >= indent) continue;
    indent = indentOf(lines[above]);
    if (STARTS_FUNCTION.test(lines[above])) return above;
  }
  return null;
}

/** The first line after what is indented below this one. */
export function endOfBlock(lines: string[], start: number): number {
  const indent = indentOf(lines[start]);
  const end = lines.findIndex((line, index) => index > start && hasWords(line) && indentOf(line) <= indent);
  return end < 0 ? lines.length : end;
}

/** Where the first class or module of a file begins its work; null when none says so. */
export function startOfWork(lines: string[]): number | null {
  const at = lines.findIndex((line) => STARTS_FILE.test(line) && STARTS_FUNCTION.test(line));
  return at < 0 ? null : at;
}
