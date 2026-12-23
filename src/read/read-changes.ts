/**
 * Reads what changed in units that were read before, with the old code at hand. The reader judges the known facts that rest
 * on a changed file, with its diff in view, and is asked what the change brought. Code nobody touched is not read again, so
 * it can't bring news. Units of a small update are read together, because one change often goes through several of them.
 */
import type { NotedUnit } from "../types.ts";
import { piecesOf } from "../update/effects.ts";
import type { FileChange } from "../update/what-changed.ts";
import { withRelated } from "../update/whole-change.ts";
import { compareWithCode, type Judged } from "./compare.ts";
import { newsFrom } from "./news.ts";
import { inPartsThatFit, viewOf } from "./parts.ts";
import { recordNew, recordVerdicts } from "./read-unit.ts";
import type { Reading } from "./reading.ts";
import { groupsOf } from "./together.ts";

/** Of changed files and their diffs in one question. With more, small changes are overlooked. */
const MOST_TOKENS_TO_JUDGE = 30_000;
/** More, because the parts of one change explain each other. */
const MOST_TOKENS_OF_NEWS = 60_000;
const CHARACTERS_PER_TOKEN = 4;

/** From weak to strong: when a fact rests on several changed files, the strongest verdict counts. */
const STRENGTH = { absent: 0, same: 1, wording: 2, meaning: 3 };

/** Units whose changes fit into one question. */
export function unitsReadTogether(reading: Reading, units: NotedUnit[]): NotedUnit[][] {
  const sizeOf = (unit: NotedUnit) =>
    changesOf(reading, unit).reduce((sum, change) => sum + tokensOf(reading, change), 0);
  return groupsOf(units, sizeOf, MOST_TOKENS_OF_NEWS);
}

export async function readChanges(reading: Reading, units: NotedUnit[]): Promise<void> {
  await inPartsThatFit(reading, async () => {
    const [news, ...verdicts] = await Promise.all([
      newsOf(reading, units),
      ...units.map((unit) => judgeChanged(reading, unit)),
    ]);
    // Recorded all at once: a job that fails halfway leaves nothing behind.
    for (const [index, unit] of units.entries()) recordUnit(reading, unit, verdicts[index]);
    for (const { fact, files } of news) {
      const unit = units.find((each) => each.files.some((path) => fact.files.includes(path))) ?? units[0];
      recordNew(reading, { id: unit.id, files }, [fact], { isNews: true });
    }
  });
}

async function newsOf(reading: Reading, units: NotedUnit[]) {
  // A file can be in several units; its change is told once.
  const byPath = new Map(units.flatMap((unit) => changesOf(reading, unit)).map((each) => [each.path, each]));
  const ids = new Set(units.map(({ id }) => id));
  const near = [...reading.known.keys()].filter((id) => ids.has(reading.homes.get(id)?.unit ?? ""));
  const news: { fact: Awaited<ReturnType<typeof newsFrom>>[number]; files: string[] }[] = [];
  for (const group of inGroups(reading, [...byPath.values()], MOST_TOKENS_OF_NEWS)) {
    const files = group.map(({ path }) => path).filter((path) => reading.snapshot.files.has(path));
    const facts = await newsFrom(
      reading,
      files,
      group.map(({ diff }) => diff),
      near,
    );
    news.push(...facts.map((fact) => ({ fact, files })));
  }
  return news;
}

interface Verdicts {
  asked: Set<string>;
  judged: Map<string, Judged>;
}

/** What the change did to the known facts of a unit that rest on a changed file. */
async function judgeChanged(reading: Reading, unit: NotedUnit): Promise<Verdicts> {
  const known = [...reading.known.keys()].filter(
    (id) => reading.homes.get(id)?.unit === unit.id && !reading.told.has(id),
  );
  const asked = new Set<string>();
  const judged = new Map<string, Judged>();
  for (const group of inGroups(reading, changesOf(reading, unit), MOST_TOKENS_TO_JUDGE)) {
    const paths = group.map(({ path }) => path);
    const ids = known.filter((id) => reading.homes.get(id)!.files.some((path) => paths.includes(path)));
    if (ids.length === 0) continue;
    for (const id of ids) asked.add(id);
    const evidence = ids.flatMap((id) => reading.homes.get(id)!.files);
    const view = viewOf(reading, unit, [...paths, ...fitting(reading, paths, evidence)]);
    const own = group.map(({ diff }) => diff);
    const changes = withRelated(paths, own, reading.diffs);
    const { verdicts } = await compareWithCode(reading, { unit: view, ids, wantNew: false, changes });
    for (const [id, verdict] of verdicts) {
      const before = judged.get(id);
      if (!before || STRENGTH[verdict.verdict] > STRENGTH[before.verdict]) judged.set(id, verdict);
    }
  }
  return { asked, judged };
}

function recordUnit(reading: Reading, unit: NotedUnit, { asked, judged }: Verdicts): void {
  const diffs = changesOf(reading, unit).map(({ diff }) => diff);
  for (const id of asked) {
    reading.shownChanges.set(id, diffs);
    // The model said nothing about it; it is looked at again later in this run.
    if (!judged.has(id)) reading.lookAgain.set(id, diffs);
  }
  recordVerdicts(reading, unit, judged);
  unit.state = "read";
}

const changesOf = (reading: Reading, { id }: NotedUnit): FileChange[] => reading.unitChanges.get(id) ?? [];

const fileTokens = (reading: Reading, path: string): number => reading.snapshot.files.get(path)?.tokens ?? 0;

function tokensOf(reading: Reading, { path, diff }: FileChange): number {
  return fileTokens(reading, path) + diff.length / CHARACTERS_PER_TOKEN;
}

/** The changes in as many questions as they need; no line of them is left out. */
function inGroups(reading: Reading, changes: FileChange[], most: number): FileChange[][] {
  const pieces = changes.flatMap(({ path, diff }) => piecesOf(diff).map((piece) => ({ path, diff: piece })));
  return groupsOf(pieces, (piece) => tokensOf(reading, piece), Math.min(most, reading.tokensAtOnce));
}

/** The other files the facts rest on, as far as there is room for them beside the changed ones. */
function fitting(reading: Reading, changed: string[], evidence: string[]): string[] {
  let left = Math.min(MOST_TOKENS_TO_JUDGE, reading.tokensAtOnce);
  for (const path of changed) left -= fileTokens(reading, path);
  const chosen: string[] = [];
  for (const path of new Set(evidence)) {
    if (changed.includes(path) || fileTokens(reading, path) > left) continue;
    chosen.push(path);
    left -= fileTokens(reading, path);
  }
  return chosen;
}
