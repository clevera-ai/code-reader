/**
 * Finds what an update has to read. The notes hold a hash of every file as it was, so this works without the old commit.
 * When the old code could be had too, changes that are only formatting are left out, and the rest is known line by line.
 */
import { wholeFile, wholeFiles } from "../fetch/large-files.ts";
import { shortHash } from "../select/hash.ts";
import { realPath } from "../select/languages.ts";
import { wordingFor } from "../select/wording.ts";
import type { NotedUnit, Snapshot, SourceFile, Unit, Wording } from "../types.ts";
import { compareCutFile } from "./cut-files.ts";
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
  /** For files held in parts, then or now: old part → the parts that hold its text now. */
  readonly #cutFiles = new Map<string, string[]>();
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
    const isKnown = (path: string) => {
      const sources = this.#sourcesOf(path);
      return sources.length > 0 && sources.every((source) => wasRead.has(source));
    };
    const isUnread = (path: string) => this.#sourcesOf(path).length > 0 && !isKnown(path);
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

  /** Where the text of an old file is now, whether it is still there or not. */
  whereIs(oldPath: string): string[] {
    return this.#cutFiles.get(oldPath) ?? [this.#moved.get(oldPath) ?? oldPath];
  }

  /** The old files that the text of this one comes from; none for a new file. */
  #sourcesOf(path: string): string[] {
    const parts = [...this.#cutFiles].filter(([, now]) => now.includes(path)).map(([old]) => old);
    if (parts.length > 0) return parts;
    return this.#oldVersion(path).map((old) => old.path);
  }

  /** The parts of a file as it was. */
  #oldVersion(path: string): SourceFile[] {
    const first = realPath(path);
    return wholeFile(this.#oldPaths.get(first) ?? first, this.#old.files);
  }

  #allDiffs(): Map<string, string> {
    const diffs = new Map<string, string>();
    for (const parts of wholeFiles(this.#now.files)) {
      const [now] = parts as [SourceFile];
      const oldParts = this.#oldVersion(now.path);
      const [old] = oldParts;
      if (!old) continue;
      if (parts.length > 1 || oldParts.length > 1) {
        const changes = compareCutFile(oldParts, parts);
        for (const [path, diff] of changes.diffs) diffs.set(path, diff);
        for (const [path, places] of changes.nowIn) this.#cutFiles.set(path, places);
      } else if (old.hash !== now.hash && !isOnlyFormatting(old, now)) {
        diffs.set(now.path, diffOf(now.path, old.text, now.text));
      }
    }
    // A file that is still there but isn't read any more was not deleted.
    const notRead = new Set(this.#now.leftOut.map(({ path }) => path));
    for (const [path, old] of this.#old.files) {
      if (this.#now.files.has(path) || this.#moved.has(path) || this.#cutFiles.has(path)) continue;
      if (notRead.has(realPath(path))) continue;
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
