/**
 * A changed line that refuses or skips something is seldom the end: another part of the app calls the same functions and lets
 * the customer go on, or shows them something. So the names next to a changed line that only a few files use are looked up
 * before anyone says what the change does.
 */
import type { Snapshot } from "../types.ts";

const MOST_NAMES = 4;
/** With more, a name is a common tool and leads nowhere. */
const MOST_FILES_USING_IT = 8;
const NAME_IN_CODE = /[\p{L}_$][\p{L}\p{N}_$]*/gu;

/** The rarest first. `diffs`: with the lines around each change. */
export function namesNear(
  diffs: string[],
  { files }: Snapshot,
  isShown: (path: string) => boolean,
): string[] {
  const lines = diffs.flatMap((diff) => diff.split("\n").filter((line) => !/^(?:---|\+\+\+|@@)/.test(line)));
  const words = lines.join("\n").match(NAME_IN_CODE) ?? [];
  const names = [...new Set(words)].filter((word) => /\p{Ll}\p{Lu}|[^_]_[^_]/u.test(word));
  const users = names.map((name) => {
    const using = [...files.values()].filter(({ path, text }) => !isShown(path) && text.includes(name));
    return { name, count: using.length };
  });
  return users
    .filter(({ count }) => count > 0 && count <= MOST_FILES_USING_IT)
    .sort((one, two) => one.count - two.count)
    .slice(0, MOST_NAMES)
    .map(({ name }) => name);
}
