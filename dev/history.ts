/**
 * Replays the real history of local clones and shows how stable the units are, without any AI:
 * `node dev/history.ts <folder> [<number of steps>]`.
 *
 * For each step: how many files changed, how many units must be read again, and how many files that were there before ended
 * in other units than before. The last number should be close to zero for years.
 */
import { execFileSync } from "node:child_process";
import { readCommit } from "../src/fetch/snapshot.ts";
import { movedFiles } from "../src/select/moves.ts";
import { makeUnits } from "../src/select/units.ts";
import type { Notes, ReadingPlan, Snapshot, Unit } from "../src/types.ts";
import { localArchive } from "./local-archive.ts";

const EVERYTHING: ReadingPlan = { product: "", shared: [], skip: [], rules: { rules: [], hashes: {} } };
const [folder = ".", stepsWanted = "10"] = process.argv.slice(2);

const git = (...options: string[]) =>
  execFileSync("git", ["-C", folder, ...options], { maxBuffer: 1e9 }).toString();
const commits = git("rev-list", "--first-parent", "--reverse", "HEAD").trim().split("\n");
const stepLength = Math.max(1, Math.floor((commits.length - 1) / Number(stepsWanted)));

let before: Notes | null = null;
for (let index = 0; index < commits.length; index += stepLength) {
  const commit = commits[index]!;
  const snapshot = await readCommit(localArchive(folder), commit);
  const units = makeUnits(snapshot, EVERYTHING, before);
  if (before) report(before, snapshot, units);
  else console.log(`${commit.slice(0, 8)}: ${snapshot.files.size} files in ${units.length} units`);
  before = notesFor(snapshot, units);
}

function report(old: Notes, snapshot: Snapshot, units: Unit[]): void {
  const moves = movedFiles(snapshot, old);
  const idsBefore = idsByFile(old.units);
  const idsNow = idsByFile(units);
  const oldHashes = new Map(old.units.flatMap((unit) => Object.entries(unit.hashes)));
  let changed = 0;
  let elsewhere = 0;
  for (const [path, hash] of oldHashes) {
    const now = snapshot.files.get(moves.get(path) ?? path);
    if (now?.hash !== hash) changed++;
    if (now && !idsBefore.get(path)!.some((id) => idsNow.get(now.path)!.includes(id))) elsewhere++;
  }
  const added = [...snapshot.files.keys()].filter((path) => !oldHashes.has(path)).length - moves.size;
  const readAgain = units.filter((unit) =>
    unit.files.some(
      (path) => !old.units.some((o) => o.id === unit.id && o.hashes[path] === snapshot.files.get(path)!.hash),
    ),
  );
  const oldIds = new Set(old.units.map((unit) => unit.id));
  const missed = renamesByGit(old.commit, snapshot, oldHashes).filter(([from, to]) => moves.get(from) !== to);
  console.log(
    `${snapshot.commit.slice(0, 8)}: changed or gone ${changed}, new ${added}, moved ${moves.size}`,
    `(${missed.length} moves seen otherwise by git) | units ${units.length}, to read ${readAgain.length},`,
    `new ${units.filter((unit) => !oldIds.has(unit.id)).length} | files in another unit than before ${elsewhere}`,
  );
  for (const [from, to] of missed.slice(0, 3))
    console.log(`    git: ${from} → ${to}; here: ${moves.get(from)}`);
}

function renamesByGit(from: string, snapshot: Snapshot, known: Map<string, string>): [string, string][] {
  const lines = git(
    "diff",
    "--name-status",
    "-M60%",
    "-l5000",
    "--diff-filter=R",
    from,
    snapshot.commit,
  ).split("\n");
  const renames = lines.map((line) => line.split("\t").slice(1) as [string, string]);
  return renames.filter(
    ([old, now]) => known.has(old) && snapshot.files.has(now) && !snapshot.files.has(old),
  );
}

function idsByFile(units: Unit[]): Map<string, string[]> {
  const ids = new Map<string, string[]>();
  for (const unit of units) for (const path of unit.files) ids.set(path, [...(ids.get(path) ?? []), unit.id]);
  return ids;
}

function notesFor(snapshot: Snapshot, units: Unit[]): Notes {
  return {
    version: 2,
    commit: snapshot.commit,
    product: "",
    plannedFiles: snapshot.files.size,
    units: units.map((unit) => ({
      ...unit,
      hashes: Object.fromEntries(unit.files.map((path) => [path, snapshot.files.get(path)!.hash])),
      wording: "",
      state: "read",
    })),
    shared: [],
    evidence: {},
    skipped: [],
    unsettled: [],
    unchecked: [],
    gone: [],
  };
}
