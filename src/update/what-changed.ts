/**
 * Finds what an update has to read. The notes hold a hash of every file as it was, so this works without the old commit.
 * When the old code could be had too, changes that are only formatting are left out, and the rest is known line by line.
 */
import { shortHash } from "../select/hash.ts";
import { wordingFor } from "../select/wording.ts";
import type { NotedUnit, Snapshot, SourceFile, Unit, Wording } from "../types.ts";
import { diffOf, isOnlyFormatting } from "./diffs.ts";

/** The name under which changed on-screen text is kept beside the changed files. */
export const SCREEN_TEXT = "(text on screen)";

/** The units of this commit, with what is in them now. All wait to be read until something says they were. */
export function noteUnits(units: Unit[], snapshot: Snapshot): NotedUnit[] {
  return units.map((unit) => ({
    ...unit,
    hashes: Object.fromEntries(unit.files.map((path) => [path, snapshot.files.get(path)?.hash ?? ""])),
    wording: shortHash(wordingFor(unit, snapshot)),
    state: "waiting",
  }));
}

/** The same contents, whatever the files are called now. */
export function hasSameContent(one: NotedUnit, other: NotedUnit): boolean {
  const contents = (unit: NotedUnit) => JSON.stringify(Object.values(unit.hashes).toSorted());
  return one.wording === other.wording && contents(one) === contents(other);
}

/** What changed in one file, as a diff. A file that is new to the reading has all its lines in it as added ones. */
export interface FileChange {
  path: string;
  diff: string;
}

/** Two commits of the same code, over moves. */
export class OldCode {
  readonly #old: Snapshot;
  readonly #now: Snapshot;
  /** Old path → new path. */
  readonly #moved: Map<string, string>;
  readonly #oldPaths: Map<string, string>;
  /** Path → diff, for every file that reads differently now or was deleted, and for the text on screen. */
  readonly diffs: Map<string, string>;

  constructor(old: Snapshot, now: Snapshot, moved: Map<string, string>) {
    this.#old = old;
    this.#now = now;
    this.#moved = moved;
    this.#oldPaths = new Map([...moved].map(([from, to]) => [to, from]));
    this.diffs = this.#allDiffs();
  }

  /**
   * What changed in the files of a unit since they were read. Null when they were there before and nobody read them: then
   * the unit is read as a whole. `wasRead`: the files that were read, by their old paths; `before`: the unit's old files.
   */
  changesIn(files: string[], before: string[], wasRead: Set<string>): FileChange[] | null {
    const isKnown = (path: string) => wasRead.has(this.#oldPathOf(path)) && this.#oldFile(path) !== undefined;
    const isUnread = (path: string) => this.#oldFile(path) !== undefined && !isKnown(path);
    if (before.length === 0 && files.some(isUnread) && !files.some(isKnown)) return null;
    const deleted = before.filter((path) => !this.#now.files.has(this.#moved.get(path) ?? path));
    const changes: FileChange[] = [];
    for (const path of [...files, ...deleted]) {
      const isAdded = files.includes(path) && !isKnown(path);
      const diff = isAdded ? diffOf(path, "", this.#now.files.get(path)?.text ?? "") : this.diffs.get(path);
      if (diff !== undefined) changes.push({ path, diff });
    }
    return changes;
  }

  #oldPathOf(path: string): string {
    return this.#oldPaths.get(path) ?? path;
  }

  #oldFile(path: string): SourceFile | undefined {
    return this.#old.files.get(this.#oldPathOf(path));
  }

  #allDiffs(): Map<string, string> {
    const diffs = new Map<string, string>();
    for (const [path, now] of this.#now.files) {
      const old = this.#oldFile(path);
      if (!old || old.hash === now.hash || isOnlyFormatting(old, now)) continue;
      diffs.set(path, diffOf(path, old.text, now.text));
    }
    // A file that is still there but isn't read any more was not deleted.
    const notRead = new Set(this.#now.leftOut.map(({ path }) => path));
    for (const [path, old] of this.#old.files) {
      if (this.#now.files.has(path) || this.#moved.has(path) || notRead.has(path)) continue;
      diffs.set(path, diffOf(path, old.text, ""));
    }
    const text = changedScreenText(this.#old.wording, this.#now);
    if (text !== "") diffs.set(SCREEN_TEXT, text);
    return diffs;
  }
}

/**
 * A text that was only deleted while the code still asks for it is not one that customers stopped seeing: it had moved into
 * the code before, or its deletion is a mistake.
 */
function changedScreenText(old: Wording[], now: Snapshot): string {
  const named = keysNamedIn(now);
  const lines: string[] = [];
  const oldTexts = new Map(old.map(({ root, texts }) => [root, texts]));
  for (const { root, texts } of now.wording) {
    const before = oldTexts.get(root);
    if (!before) continue;
    for (const [key, text] of before) {
      const after = texts.get(key);
      if (after === text || (after === undefined && named.has(key))) continue;
      lines.push(`-${key} = ${text}`);
      if (after !== undefined) lines.push(`+${key} = ${after}`);
    }
  }
  return lines.join("\n");
}

/** `invites.new.title`, `team:save` */
const LONG_KEY = /[\w-]+(?:[.:][\w-]+)+/g;

function keysNamedIn({ files }: Snapshot): Set<string> {
  return new Set([...files.values()].flatMap(({ text }) => text.match(LONG_KEY) ?? []));
}
