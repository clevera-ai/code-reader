/**
 * Conditions that don't stand around a control like those of a page (`evidence-checks.ts`), so that a proof passes over them:
 *
 * - A form is often described as data, one entry for each setting, and what else must be chosen for it to show is another line
 *   of the same entry. So is its help text.
 * - Code gives up early: `if (!isActive) return;` above the line that was quoted, or where the file is started.
 */
import { addTo } from "../select/lists.ts";
import type { Fact, Snapshot, SourceFile } from "../types.ts";

/** `'condition' => [`, `dependsOn: {`, `"show_if": "…"`, `visible: (form) =>` */
const DEPENDS =
  /^\s*["']?(?:conditions?|conditional\w*|dependenc(?:y|ies)|depends?_?on|(?:show|hide|visible|hidden|enabled?|disabled?|display|required)_?(?:if|when|on|unless)|visible|hidden|disabled)["']?\s*(?::|=>)/i;
/** `'description' => `, `help: `, `tooltip=` */
const EXPLAINS = /^\s*["']?(?:description|desc|help|help_?text|hint|tooltip|info|notice)["']?\s*(?::|=>)/i;
/** `'label' => …`, `label: …` */
const ENTRY = /^\s*["']?[\w$-]+["']?\s*(?::|=>)/;
/** `'label' => __( 'Gift message' ),`: the name of a setting. */
const NAMES = /^[^\S\n]*["']?(?:label|title)["']?[^\S\n]*(?::|=>)[^"'`\n]*(["'`])((?:(?!\1)[^\n\\])+)\1/gim;
/** Says nothing: `hidden: false`, `'condition' => []` */
const EMPTY = /(?::|=>)\s*(?:false|null|undefined|""|''|\[\s*\]|\{\s*\}|array\(\s*\))\s*,?\s*$/i;
const GIVES_UP = /^\s*(?:\}?\s*(?:else\s+)?if\b|unless\b|guard\b)/;
const LEAVES = /\b(?:return|exit|die|throw|raise|abort)\b/;
const STARTS_FUNCTION =
  /\bfunction\b|\bfn\b|\bdef\b|\bfunc\b|\bfun\b|=>\s*\{\s*$|^\s*(?:(?:public|private|protected|static|async|override|final)\s+)*[\w$]+\s*\([^;]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{\s*$/;
/** Where a class or a module begins its work. */
const STARTS_FILE = /\b(?:__construct|constructor|__init__|initialize)\s*\(/;

const MOST_LINES_OF_ENTRY = 8;
const MOST_LINES_UP = 60;
const LONGEST_TOLD = 300;
const SHORTEST_LABEL = 4;
/** A shorter name, such as "Price", is in many a sentence that isn't about the setting. */
const SHORTEST_NAME = 8;

const MOST_LABELS = 4;
/** A label that stands in more places than this doesn't tell which one the fact is about. */
const MOST_PLACES = 2;
const MOST_TOLD = 3;

/**
 * What the code around a fact's controls says about them, for whoever has to prove it. Told with the first question, so that
 * it takes no round of its own.
 */
export function aboutControls(fact: Fact, files: string[], snapshot: Snapshot): string {
  const sources = files.flatMap((path) => snapshot.files.get(path) ?? []);
  // Several controls often stand behind the same condition; it is told once, with all their names.
  const conditions = new Map<string, string[]>();
  const help = new Map<string, string[]>();
  const checks = new Map<string, string[]>();
  for (const label of new Set([...fact.labels.slice(0, MOST_LABELS), ...settingsIn(fact, snapshot)])) {
    // A setting is often described in one file and acted on in another, which is where the fact comes from.
    const near = placesOfLabel(label, sources, snapshot);
    const places = near.length > 0 ? near : placesOfLabel(label, snapshot.files.values(), snapshot);
    if (places.length > MOST_PLACES) continue;
    for (const { file, line } of places) {
      const beside = besideInEntry(file, line);
      for (const each of beside.conditions) addTo(conditions, each, label);
      for (const each of beside.help) addTo(help, each, label);
      if (near.length > 0) for (const each of givesUpBefore(file, line)) addTo(checks, each, label);
    }
  }
  const nowhere = labelsNowhere(fact, sources, snapshot);
  return [
    ...inWords(conditions, (names, code) => `${names} is there only with \`${code}\`.`),
    ...inWords(help, (names, code) => `The app's own words about ${names}: \`${code}\`.`),
    ...inWords(checks, (names, code) => `Before the code gets to ${names}, it may give up: \`${code}\`.`),
    ...(nowhere.length === 0
      ? []
      : [
          `The code has the words ${quoted(nowhere)} nowhere: use those that are on the screen, in the steps too.`,
        ]),
  ].join(" ");
}

const quoted = (names: string[]): string =>
  [...new Set(names)].map((name) => JSON.stringify(name)).join(" and ");

const inWords = (told: Map<string, string[]>, say: (names: string, code: string) => string): string[] =>
  [...told].slice(0, MOST_TOLD).map(([code, names]) => say(quoted(names), code));

/** Settings that a fact names in its sentence and not among its labels. */
function settingsIn({ statement, steps }: Fact, snapshot: Snapshot): string[] {
  const said = [statement, ...steps].join("\n");
  const named = [...settingsOf(snapshot)].filter((name) => said.includes(name));
  // "Discount" is in "Discount type" too, and that is the one the sentence is about.
  return named
    .filter((name) => !named.some((other) => other !== name && other.includes(name)))
    .slice(0, MOST_LABELS);
}

const settingNames = new WeakMap<Snapshot, Set<string>>();

/** The names of everything that is described as data. */
function settingsOf(snapshot: Snapshot): Set<string> {
  const known = settingNames.get(snapshot);
  if (known) return known;
  const names = new Set<string>();
  for (const { text } of snapshot.files.values()) {
    for (const [, , written] of text.matchAll(NAMES)) {
      const name = snapshot.wording.map(({ texts }) => texts.get(written)).find(Boolean) ?? written;
      if (name.length >= SHORTEST_NAME) names.add(name);
    }
  }
  settingNames.set(snapshot, names);
  return names;
}

function placesOfLabel(
  label: string,
  sources: Iterable<SourceFile>,
  snapshot: Snapshot,
): { file: SourceFile; line: number }[] {
  const names = [label, ...keysOf(label, snapshot)].flatMap((name) => [
    `"${name}"`,
    `'${name}'`,
    `>${name}<`,
  ]);
  const isNamed = (text: string) => names.some((name) => text.includes(name));
  return [...sources]
    .filter(({ text }) => isNamed(text))
    .flatMap((file) =>
      file.text.split("\n").flatMap((line, index) => (isNamed(line) ? [{ file, line: index }] : [])),
    );
}

/** A text on screen often stands in a file of its own, and the code has its key. */
const keysOf = (label: string, { wording }: Snapshot): string[] =>
  wording.flatMap(({ texts }) => [...texts].flatMap(([key, text]) => (text === label ? [key] : [])));

/** Words that a fact gives as those on the screen, and that nobody wrote anywhere. */
export function labelsNowhere({ labels }: Fact, sources: SourceFile[], snapshot: Snapshot): string[] {
  return labels.filter((label) => {
    // A text with something filled in, or with a quote mark in it, looks different in the code.
    const piece = label
      .replace(/\[[^\]]*\]/g, "…")
      .split(/["'‘’“”&<>[\]{}%$\d…():*]|\.\.\./)
      .sort((one, two) => two.length - one.length)[0]
      .trim();
    if (piece.length < SHORTEST_LABEL) return false;
    const wanted = piece.toLowerCase();
    const has = (text: string) => text.toLowerCase().includes(wanted);
    if (sources.some(({ text }) => has(text))) return false;
    if (snapshot.wording.some(({ texts }) => [...texts.values()].some(has))) return false;
    return ![...snapshot.files.values()].some(({ text }) => has(text));
  });
}

export const indentOf = (line: string): number => line.length - line.trimStart().length;
const hasWords = (line: string): boolean => /[\p{L}\p{N}]/u.test(line);
const told = (lines: string[]): string =>
  lines
    .map((line) => line.trim())
    .join(" ")
    .slice(0, LONGEST_TOLD);

/** What the entry that this line belongs to says about when it shows, and in its own help text. */
export function besideInEntry({ text }: SourceFile, at: number): { conditions: string[]; help: string[] } {
  const lines = text.split("\n");
  const conditions: string[] = [];
  const help: string[] = [];
  if (!ENTRY.test(lines[at])) return { conditions, help };
  const indent = indentOf(lines[at]);
  // The bracket between two entries stands further out than what is in them.
  const isInside = (line: string) => line.trim() === "" || indentOf(line) >= indent;
  let from = at;
  while (from > 0 && at - from < MOST_LINES_UP && isInside(lines[from - 1])) from--;
  for (let index = from; index < lines.length && index - at < MOST_LINES_UP; index++) {
    const line = lines[index];
    if (!isInside(line)) break;
    if (index === at || indentOf(line) !== indent || EMPTY.test(line)) continue;
    if (DEPENDS.test(line)) conditions.push(told(wholeValue(lines, index)));
    else if (EXPLAINS.test(line)) help.push(told(wholeValue(lines, index)));
  }
  return { conditions, help };
}

/** The line and what is indented below it. */
function wholeValue(lines: string[], start: number): string[] {
  const rest = lines.slice(start + 1, start + MOST_LINES_OF_ENTRY);
  const end = rest.findIndex((line) => hasWords(line) && indentOf(line) <= indentOf(lines[start]));
  return [lines[start], ...(end < 0 ? rest : rest.slice(0, end))].filter(hasWords);
}

/** Checks above the line, in its function and where the class or module starts, that end the work before it gets there. */
export function givesUpBefore({ text }: SourceFile, at: number): string[] {
  const lines = text.split("\n");
  const start = startOfFunction(lines, at);
  const found = start === null ? [] : checksIn(lines, start, at);
  const begins = lines.findIndex((line) => STARTS_FILE.test(line) && STARTS_FUNCTION.test(line));
  if (begins >= 0 && begins !== start) found.push(...checksIn(lines, begins, endOfBlock(lines, begins)));
  return [...new Set(found)];
}

function startOfFunction(lines: string[], at: number): number | null {
  let indent = indentOf(lines[at]);
  for (let above = at - 1; above >= 0; above--) {
    if (!hasWords(lines[above]) || indentOf(lines[above]) >= indent) continue;
    indent = indentOf(lines[above]);
    if (STARTS_FUNCTION.test(lines[above])) return above;
  }
  return null;
}

function endOfBlock(lines: string[], start: number): number {
  const indent = indentOf(lines[start]);
  const end = lines.findIndex((line, index) => index > start && hasWords(line) && indentOf(line) <= indent);
  return end < 0 ? lines.length : end;
}

/** Only those that every line below depends on: directly in the function, and with nothing but leaving in them. */
function checksIn(lines: string[], start: number, end: number): string[] {
  const first = lines.slice(start + 1, end).find(hasWords);
  if (first === undefined) return [];
  const indent = indentOf(first);
  return lines.slice(start + 1, end).flatMap((line, step) => {
    if (indentOf(line) !== indent || !GIVES_UP.test(line)) return [];
    const at = start + 1 + step;
    if (LEAVES.test(line.replace(GIVES_UP, ""))) return [told([line])];
    const body = lines.slice(at + 1, end);
    const stop = body.findIndex((each) => each.trim() !== "" && indentOf(each) <= indent);
    const inside = (stop < 0 ? body : body.slice(0, stop)).filter(hasWords);
    // A condition over several lines ends where its body begins; `) {` stands at the same indentation.
    return inside.length > 0 && inside.length <= 2 && LEAVES.test(inside.at(-1)!) ? [told([line])] : [];
  });
}
