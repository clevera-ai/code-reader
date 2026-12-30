/**
 * The line that decides a fact often reads a setting by its name in the code, such as `gift_width`, and the form that offers it
 * is described somewhere else. What it is called on screen, and what must be chosen for it to show, stand only there.
 */
import { allFiles } from "../select/find-lines.ts";
import type { Snapshot, SourceFile } from "../types.ts";
import type { Proof } from "./answers.ts";
import { indentOf } from "../select/blocks.ts";
import { besideInEntry } from "./hidden-conditions.ts";

/** A name of several words, as code writes them: `gift_width`, `gift-width`, `giftWidth`. */
const NAME = /[A-Za-z][a-z0-9]*(?:[_-][A-Za-z0-9]+)+|[a-z]+(?:[A-Z][a-z0-9]+)+/g;
const TITLE = /^\s*["']?(?:label|title)["']?\s*(?::|=>)[^"'`]*(["'`])((?:(?!\1)[^\\])+)\1/i;
/** The name, and the start of its entry on the same line or the next. */
const LINES_TO_TITLE = 6;
/** A name that is described in more places stands for something different in each. */
const MOST_PLACES = 2;
const MOST_TOLD = 2;

/** Settings behind the deciding line that show only with something else, which the proof says nothing about. */
export function behindSettings(proof: Proof, snapshot: Snapshot): string[] {
  const names = new Set(`${proof.decided_by}\n${proof.met_at}`.match(NAME) ?? []);
  const said = JSON.stringify([proof.decided_by, proof.met_at, proof.needs]);
  const told: string[] = [];
  for (const name of names) {
    const places = allFiles(snapshot).flatMap((file) => describedIn(file, name));
    if (places.length === 0 || places.length > MOST_PLACES) continue;
    for (const { path, title, conditions } of places) {
      const open = conditions.filter(
        (condition) => !(condition.match(NAME) ?? [condition]).some((each) => said.includes(each)),
      );
      if (open.length === 0) continue;
      told.push(
        `\`${name}\` is the setting ${JSON.stringify(title)} (${path}), which is there only with \`${open.join(" | ")}\`. Name it as it is on screen, and give what it depends on in "needs".`,
      );
    }
  }
  return told.slice(0, MOST_TOLD);
}

function describedIn(
  { path, text, ...rest }: SourceFile,
  name: string,
): { path: string; title: string; conditions: string[] }[] {
  if (!text.includes(name)) return [];
  const lines = text.split("\n");
  // `'gift_width' => [` or `add( 'gift_width',` has the entry inside it; `'id' => 'gift_width',` is a line of the entry.
  const opens = new RegExp(`(?:^|\\()\\s*["']?${name}["']?\\s*(?:,|=>|:)\\s*(?:$|[[{(]|array)`);
  const isIn = new RegExp(`^\\s*["']?(?:id|name|key|field|slug)["']?\\s*(?::|=>)\\s*["']${name}["']`);
  return lines.flatMap((line, index) => {
    const isOpener = opens.test(line);
    if (!isOpener && !isIn.test(line)) return [];
    const indent = indentOf(line);
    const isEntry = (each: string) => (isOpener ? indentOf(each) > indent : indentOf(each) === indent);
    const at = lines
      .slice(index + 1, index + 1 + LINES_TO_TITLE)
      .findIndex((each) => TITLE.test(each) && isEntry(each));
    if (at < 0) return [];
    const titleAt = index + 1 + at;
    if (lines.slice(index + 1, titleAt).some((each) => each.trim() !== "" && indentOf(each) < indent))
      return [];
    const { conditions } = besideInEntry({ path, text, ...rest }, titleAt);
    return [{ path, title: TITLE.exec(lines[titleAt])![2], conditions }];
  });
}
