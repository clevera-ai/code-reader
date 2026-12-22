/**
 * Finds what an update has to read. The notes hold a hash of every file as it was, so this works without the old commit.
 * When the old code could be had too, changes that are only formatting are left out, and the rest is known line by line.
 */
import { createHash } from "node:crypto";
import { wordingFor } from "../select/wording.ts";
import type { NotedUnit, Snapshot, Unit, Wording } from "../types.ts";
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

function shortHash(text: string): string {
  return text === "" ? "" : createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** The same contents, whatever the files are called now. */
export function hasSameContent(one: NotedUnit, other: NotedUnit): boolean {
  const contents = (unit: NotedUnit) => JSON.stringify(Object.values(unit.hashes).toSorted());
  return one.wording === other.wording && contents(one) === contents(other);
}

/** Pairs of files of two commits, over moves. */
export class OldCode {
  readonly #old: Snapshot;
  readonly #now: Snapshot;
  readonly #oldPaths: Map<string, string>;

  /** `moved`: old path → new path. */
  constructor(old: Snapshot, now: Snapshot, moved: Map<string, string>) {
    this.#old = old;
    this.#now = now;
    this.#oldPaths = new Map([...moved].map(([from, to]) => [to, from]));
  }

  /**
   * An edited file can bring files along that it uses. When the edit was only layout, nothing new is used, so the unit stays
   * as it was. Files that are new, or are in no other unit, stay in it.
   */
  withoutNeedlessFiles(unit: NotedUnit, before: NotedUnit, isElsewhere: (path: string) => boolean): string[] {
    const oldPathOf = (path: string) => this.#oldPaths.get(path) ?? path;
    const isAdded = (path: string) => !(oldPathOf(path) in before.hashes);
    const isUntouched = unit.files.every((path) => isAdded(path) || this.#isSameBarLayout(path, before));
    if (!isUntouched) return unit.files;
    return unit.files.filter(
      (path) => !isAdded(path) || !this.#old.files.has(oldPathOf(path)) || !isElsewhere(path),
    );
  }

  /** True when the unit holds the same files as before and every change in them is only layout. */
  isOnlyReformatted(unit: NotedUnit, before: NotedUnit): boolean {
    const paths = Object.keys(unit.hashes);
    if (unit.wording !== before.wording || paths.length !== Object.keys(before.hashes).length) return false;
    return paths.every((path) => this.#isSameBarLayout(path, before));
  }

  #isSameBarLayout(path: string, before: NotedUnit): boolean {
    const oldPath = this.#oldPaths.get(path) ?? path;
    const now = this.#now.files.get(path);
    if (now !== undefined && now.hash === before.hashes[oldPath]) return true;
    const old = this.#old.files.get(oldPath);
    return old !== undefined && now !== undefined && oldPath in before.hashes && isOnlyFormatting(old, now);
  }

  /** Path → diff, for every file that is in both commits and reads differently now, and for the text on screen. */
  diffs(): Map<string, string> {
    const diffs = new Map<string, string>();
    for (const [path, now] of this.#now.files) {
      const old = this.#old.files.get(this.#oldPaths.get(path) ?? path);
      if (!old || old.hash === now.hash || isOnlyFormatting(old, now)) continue;
      diffs.set(path, diffOf(path, old.text, now.text));
    }
    const text = changedScreenText(this.#old.wording, this.#now.wording);
    if (text !== "") diffs.set(SCREEN_TEXT, text);
    return diffs;
  }
}

function changedScreenText(old: Wording[], now: Wording[]): string {
  const lines: string[] = [];
  const oldTexts = new Map(old.map(({ root, texts }) => [root, texts]));
  for (const { root, texts } of now) {
    const before = oldTexts.get(root);
    if (!before) continue;
    for (const [key, text] of before) {
      const after = texts.get(key);
      if (after === text) continue;
      lines.push(`-${key} = ${text}`);
      if (after !== undefined) lines.push(`+${key} = ${after}`);
    }
  }
  return lines.join("\n");
}
