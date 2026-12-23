/**
 * One change often goes through several files: a component loses the name it gave a button, and the screens that use it give
 * the new one. Whoever judges a fact by one file's difference must see the others that belong to it.
 */
import { groupsOf } from "../read/together.ts";

/** About 7,000 tokens. A pull request mostly fits in whole. */
const MOST_CHARACTERS = 30_000;
const SHORTEST_NAME = 5;

/** The differences of these files, and of the others that belong to the same change, as far as there is room. */
export function withRelated(paths: string[], own: string[], diffs: ReadonlyMap<string, string>): string[] {
  if (own.length === 0) return [];
  const others = [...diffs].filter(([path]) => !paths.includes(path));
  const size = [...own, ...others.map(([, diff]) => diff)].reduce((sum, diff) => sum + diff.length, 0);
  const names = paths.map(nameOf).filter((name) => name.length >= SHORTEST_NAME);
  const ownText = lettersOf(own.join("\n"));
  const isRelated = ([path, diff]: [string, string]) => {
    const text = lettersOf(diff);
    const name = nameOf(path);
    return (
      names.some((each) => text.includes(each)) || (name.length >= SHORTEST_NAME && ownText.includes(name))
    );
  };
  const related = size <= MOST_CHARACTERS ? others : others.filter(isRelated);
  const [fitting = []] = groupsOf(
    related.map(([, diff]) => diff).filter((diff) => diff.length <= MOST_CHARACTERS),
    (diff) => diff.length,
    MOST_CHARACTERS,
  );
  return [...own, ...fitting];
}

/** `components/settings_menu.tsx` is what other files call `SettingsMenu`. */
const nameOf = (path: string): string => lettersOf(path.split("/").at(-1)!.replace(/\..*$/, ""));

const lettersOf = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
