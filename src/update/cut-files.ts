/**
 * Compares two versions of a file that is so large that it is held in parts. An edit moves the places where it is cut, so
 * text goes from one part to the next though nobody touched it. Compared part by part, that text would look deleted in one
 * part and new in another. So the file is compared as a whole, and each part gets the changes that lie in it.
 */
import { FILE_HEADERS_ONLY, formatPatch, type StructuredPatchHunk } from "diff";
import { textOfParts } from "../fetch/large-files.ts";
import type { SourceFile } from "../types.ts";
import { changedLines, hunksOf, isOnlyFormatting } from "./diffs.ts";

export interface CutFileChanges {
  /** Part as it is called now → its diff, for the parts something changed in. */
  diffs: Map<string, string>;
  /** Part as it was called before → the parts that hold its text now. */
  nowIn: Map<string, string[]>;
}

export function compareCutFile(old: SourceFile[], now: SourceFile[]): CutFileChanges {
  const [oldText, nowText] = [textOfParts(old), textOfParts(now)];
  if (oldText === nowText) {
    return { diffs: new Map(), nowIn: new Map(old.map(({ path }) => [path, [path]])) };
  }
  const isSame = isOnlyFormatting({ ...old[0]!, text: oldText }, { ...now[0]!, text: nowText });
  const hunks = isSame ? undefined : hunksOf(oldText, nowText);
  if (hunks) return followLines(old, now, oldText, hunks);
  // Not known line by line: its text may be in any part.
  const everywhere = now.map(({ path }) => path);
  return {
    diffs: isSame ? new Map() : roughDiffs(old, now, oldText, nowText),
    nowIn: new Map(old.map(({ path }) => [path, everywhere])),
  };
}

/** Goes through both versions line by line. Lines are counted from 0. */
function followLines(
  old: SourceFile[],
  now: SourceFile[],
  oldText: string,
  hunks: StructuredPatchHunk[],
): CutFileChanges {
  const oldLines = oldText.split("\n");
  const [oldPartsAt, nowPartsAt] = [partFinder(old), partFinder(now)];
  const kept = new Map<string, Set<string>>(old.map(({ path }) => [path, new Set()]));
  const removed = new Map<string, Set<string>>(old.map(({ path }) => [path, new Set()]));
  const hunksByPart = new Map<string, StructuredPatchHunk[]>();
  const connect = (places: Map<string, Set<string>>, from: string[], to: string[]) => {
    for (const path of from) for (const target of to) places.get(path)!.add(target);
  };

  let [oldLine, nowLine] = [0, 0];
  const passUnchanged = () => {
    // A blank line or a bracket says nothing about where the text went.
    if (/\p{L}/u.test(oldLines[oldLine]!)) connect(kept, oldPartsAt(oldLine), nowPartsAt(nowLine));
    oldLine++;
    nowLine++;
  };
  for (const hunk of hunks) {
    while (oldLine < hunk.oldStart - 1) passUnchanged();
    const inPart = new Map<string, StructuredPatchHunk>();
    const add = (path: string, line: string) => {
      const start = { oldStart: oldLine + 1, newStart: nowLine + 1, oldLines: 0, newLines: 0, lines: [] };
      const own = inPart.get(path) ?? start;
      inPart.set(path, own);
      own.lines.push(line);
      if (!line.startsWith("+")) own.oldLines++;
      if (!line.startsWith("-")) own.newLines++;
    };
    for (const line of hunk.lines) {
      if (line.startsWith("\\")) continue;
      if (line.startsWith("-")) {
        // Between two parts it belongs to both: a fact that rests on either has to hear of it.
        const places = [...new Set([...nowPartsAt(nowLine - 1), ...nowPartsAt(nowLine)])];
        for (const path of places) add(path, line);
        connect(removed, oldPartsAt(oldLine), places);
        oldLine++;
        continue;
      }
      for (const path of nowPartsAt(nowLine)) add(path, line);
      if (line.startsWith("+")) nowLine++;
      else passUnchanged();
    }
    for (const [path, own] of inPart) {
      if (own.lines.every((line) => line.startsWith(" "))) continue;
      hunksByPart.set(path, [...(hunksByPart.get(path) ?? []), own]);
    }
  }
  while (oldLine < oldLines.length) passUnchanged();

  const nowIn = [...kept].map(([path, places]): [string, string[]] => {
    // All of its text is gone: what came in its place is where it was removed.
    return [path, [...(places.size > 0 ? places : removed.get(path)!)]];
  });
  const diffs = [...hunksByPart].map(([path, own]): [string, string] => [path, patchOf(path, own)]);
  return { diffs: new Map(diffs), nowIn: new Map(nowIn) };
}

/** Line number → the parts it is in. Mostly one; a line longer than a part goes through several. */
function partFinder(parts: SourceFile[]): (line: number) => string[] {
  let line = 0;
  const ranges = parts.map(({ path, text }) => {
    const first = line;
    line += text.split("\n").length - 1;
    return { path, first, last: text.endsWith("\n") ? line - 1 : line };
  });
  return (wanted) =>
    ranges.filter(({ first, last }) => first <= wanted && wanted <= last).map(({ path }) => path);
}

function patchOf(path: string, hunks: StructuredPatchHunk[]): string {
  const names = { oldFileName: path, newFileName: path, oldHeader: "", newHeader: "" };
  return formatPatch({ ...names, index: undefined, hunks }, FILE_HEADERS_ONLY);
}

/** When comparing takes too long: the lines that only one version of the whole file has, part by part. */
function roughDiffs(
  old: SourceFile[],
  now: SourceFile[],
  oldText: string,
  nowText: string,
): Map<string, string> {
  const diffs = new Map<string, string>();
  for (const [index, { path, text }] of now.entries()) {
    const isLast = index === now.length - 1;
    const before = textOfParts(old.slice(index, isLast ? undefined : index + 1));
    const { removed } = changedLines(before, nowText);
    const { added } = changedLines(oldText, text);
    if (removed.length + added.length > 0)
      diffs.set(path, [`--- ${path}`, `+++ ${path}`, ...removed, ...added].join("\n"));
  }
  return diffs;
}
