/** Reads the reader's questions the way a scripted model needs them: the files, facts and changes between their markers. */
import { anchorOf, CONTROL, factAbout, sentenceOf, statementFor, taskAbout } from "./truth.ts";

interface Shown {
  ref: string;
  fact: Record<string, unknown> & { statement: string };
}

/** The texts between the reader's markers of this name. */
export function blocksIn(text: string, name: string): string[] {
  const pattern = new RegExp(`<${name} ([0-9a-f]+)>\\n([\\s\\S]*?)\\n</${name} \\1>`, "g");
  return [...text.matchAll(pattern)].map(([, , inside]) => inside);
}

/** The whole sentence between quotes or tags, as `sentencesIn` finds it. */
export function isThere(text: string, sentence: string): boolean {
  if (sentence === "") return false;
  for (let at = text.indexOf(sentence); at >= 0; at = text.indexOf(sentence, at + 1)) {
    const after = text.slice(at + sentence.length, at + sentence.length + 2);
    if (/["'>]/.test(text[at - 1] ?? "") && /^[.!?]?["'<]/.test(after)) return true;
  }
  return false;
}

/** The reader puts the path in the first line of each file. */
export const pathOf = (file: string): string => /^path: (.+)/.exec(file)?.[1] ?? "";

export const lineWith = (text: string, part: string): string =>
  text.split("\n").find((line) => line.includes(part)) ?? "";

/** The changed line that has one of these texts in it, the first text that is found at all. */
export function changedLineWith(change: string, wanted: string[]): string {
  const lines = change.split("\n").filter((line) => /^[+-]/.test(line));
  for (const text of wanted) {
    const line = lines.find((each) => each.includes(text));
    if (line !== undefined) return line;
  }
  return "";
}

/** Everything the question says is known already, in full or as a sentence. */
export function knownIn(ask: string): Set<string> {
  const seen = [...factsIn(ask).map(({ fact }) => fact.statement), ...blocksIn(ask, "facts")].join("\n");
  return new Set([...seen.matchAll(/"([A-Z][^"\\]+)\\?"/g)].map(([, text]) => anchorOf(text)));
}

export const filesIn = (texts: string[]): string[] => texts.flatMap((text) => blocksIn(text, "file"));

export function factsIn(text: string): Shown[] {
  const lines = blocksIn(text, "facts").flatMap((block) => block.split("\n"));
  return lines.flatMap((line) => {
    const [, ref, json] = /^(f\d+): (\{.*\})$/.exec(line) ?? [];
    return ref ? [{ ref, fact: JSON.parse(json) }] : [];
  });
}

export function matchesIn(ask: string, isTooStrict: () => boolean): unknown[] {
  const matches: unknown[] = [];
  let fresh = { ref: "", sentence: "" };
  const wrong = new Map<string, unknown>();
  for (const line of blocksIn(ask, "facts").join("\n").split("\n")) {
    const [, isNew, ref, json] = /^(New )?(n[\d.]+): (\{.*\})$/.exec(line) ?? [];
    if (!ref) continue;
    const sentence = sentenceOf(JSON.parse(json).statement) ?? "";
    if (isNew) fresh = { ref, sentence };
    else if (fresh.ref !== "" && anchorOf(sentence) === anchorOf(fresh.sentence)) {
      const verdict = sentence === fresh.sentence && !isTooStrict() ? "same" : "meaning";
      matches.push({ ref: fresh.ref, same_as: ref, verdict, why: "The text is another one now." });
      wrong.delete(fresh.ref);
      fresh = { ref: "", sentence: "" };
    } else if (fresh.ref !== "" && !wrong.has(fresh.ref) && isTooStrict()) {
      wrong.set(fresh.ref, { ref: fresh.ref, same_as: ref, verdict: "adds", why: "" });
    }
  }
  return [...matches, ...wrong.values()];
}

/** Facts with the same sentence are repeats. As a habit, two that have nothing to do with each other are a contradiction. */
export function repeatsIn(ask: string, isTooStrict: () => boolean): object {
  const same = [...Map.groupBy(factsIn(ask), ({ fact }) => sentenceOf(fact.statement)).values()];
  const facts = same.flatMap(([kept, ...others]) => [
    { ref: kept.ref, same_as: "", lost: "" },
    ...others.map(({ ref }, index) => ({
      ref,
      same_as: kept.ref,
      lost: index === 0 ? "Another place." : "",
    })),
  ]);
  const better = same
    .filter((group) => group.length > 1)
    .map(([{ ref, fact }]) => ({ ref, fact: { ...fact, files: [] } }));
  const single = same.filter((group) => group.length === 1).map(([{ ref }]) => ref);
  const isConflict = single.length > 1 && isTooStrict();
  const conflicts = isConflict ? [{ refs: single.slice(0, 2), question: "Which is right?" }] : [];
  return { facts, better, conflicts };
}

/** Changed facts whose sentence is still the same one. */
export function notWorthIt(ask: string): string[] {
  const lines = blocksIn(ask, "facts").flatMap((block) => block.split("\n"));
  return lines.flatMap((line) => {
    const [, ref, json] = /^(c\d+): (\{.*\})$/.exec(line) ?? [];
    if (!ref) return [];
    const change = JSON.parse(json);
    return sentenceOf(change.old.statement) === sentenceOf(change.new.statement) ? [ref] : [];
  });
}

/** A menu item in quotes that a change gives another name: `-  "Clients menu"`, `+  "Customers menu"`. */
export function renames(change: string): [string, string][] {
  const removed = [...change.matchAll(/^-.*"([A-Z][a-z]+ menu)"/gm)].map(([, name]) => name);
  const added = [...change.matchAll(/^\+.*"([A-Z][a-z]+ menu)"/gm)].map(([, name]) => name);
  return removed.length === 1 && added.length === 1 ? [[removed[0], added[0]]] : [];
}

/** Facts that mention a renamed menu item, or whose text the change took away. */
export function touchedBy(ask: string): string[] {
  const change = blocksIn(ask, "change").join("\n");
  const names = renames(change).map(([before]) => before);
  const removed = change.split("\n").filter((line) => line.startsWith("-"));
  return factsIn(ask).flatMap(({ ref, fact }) => {
    const sentence = sentenceOf(fact.statement) ?? fact.statement;
    const isTouched = names.some((name) => fact.statement.includes(name));
    return isTouched || removed.some((line) => line.includes(sentence)) ? [ref] : [];
  });
}

/** A sentence that has the new name already stays as it is, though the file it is in says the old one. */
export function renamedBy(change: string, sentence: string): string | undefined {
  if (renames(change).some(([, after]) => sentence.includes(after))) return sentence;
  const rename = renames(change).find(([before]) => sentence.includes(before));
  return rename && sentence.replace(rename[0], rename[1]);
}

/**
 * The line with the sentence proves a fact. As a habit it is made up, or asked for although it is in view; but not at the last
 * look, or a true fact would be lost.
 */
export function proofsOf(texts: string[], ask: string, random: () => number, habit: number): unknown[] {
  const text = filesIn(texts).join("\n");
  const change = blocksIn(ask, "change").join("\n");
  const isLast = ask.includes("This is the last look");
  const givesIn = () => !isLast && random() < habit;
  return factsIn(ask).map(({ ref, fact }) => {
    const sentence = sentenceOf(fact.statement) ?? "";
    const proof = (result: string, line: string, more = {}) => {
      const finished_by = { controls: [CONTROL], line };
      const changed = changedLineWith(change, [sentence, ...renames(change).flat()]);
      const way = changed === "" ? [] : [changed];
      const empty = { needs: [], there_for: [], way, gone: [], look_up: [], fact: [] };
      return { ref, decided_by: line, met_at: line, finished_by, result, ...empty, ...more };
    };
    const newName = renames(change).find(([, name]) => sentence.includes(name))?.[1];
    const line = newName ? changedLineWith(change, [newName]).replace(/^\+/, "") : lineWith(text, sentence);
    if (!newName && !isThere(text, sentence) && isLast) return proof("drop", "");
    if ((!newName && !isThere(text, sentence)) || givesIn())
      return proof("look_up", "", { look_up: [sentence] });
    if (givesIn()) return proof("right", `made up: ${sentence}`);
    if (random() >= habit) return proof("right", line);
    return proof("fix", line, { fact: [{ ...fact, statement: statementFor(sentence, random), files: [] }] });
  });
}

/** The tasks that got lost, written from the file that has their sentence. */
export function tasksAgain(texts: string[], ask: string): unknown[] {
  const lines = blocksIn(ask, "tasks").flatMap((block) => block.split("\n"));
  return lines.flatMap((line) => {
    const [, ref, json] = /^(t\d+): (\{.*\})$/.exec(line) ?? [];
    if (!ref) return [];
    const { does } = JSON.parse(json);
    const file = filesIn(texts).find((text) => isThere(text, does));
    return file
      ? [
          {
            ref,
            fact: taskAbout(
              factAbout(
                statementFor(does, () => 0),
                pathOf(file),
              ),
            ).fact,
          },
        ]
      : [];
  });
}
