/** In an update, what a proof is held against: the change, and what the person approved before it. */
import { isChangedLine } from "../update/diffs.ts";
import { piecesOf } from "../update/effects.ts";
import { whatListsAreFor } from "../update/list-files.ts";
import { namesNear } from "../update/used-near.ts";
import { withRelated } from "../update/whole-change.ts";
import { partsLeftOut } from "./kept-parts.ts";
import { promptFrom } from "./prompt.ts";
import { groupsOf } from "./together.ts";
import { plainFact, type Reading, type ToldFact } from "./reading.ts";

const MOST_CHARACTERS_OF_CHANGE = 60_000;

/** All that changed. A file that is new to the reading is only in the changes of its unit. */
export const diffsOf = (reading: Reading): string[] => [
  ...reading.diffs.values(),
  ...[...reading.unitChanges.values()].flat().map(({ diff }) => diff),
  // Among them those in other repositories.
  ...[...reading.shownChanges.values()].flat(),
];

/** What the reader is told about a correction of a known fact. */
export function questionAbout(reading: Reading, { id, change, why, fact }: ToldFact): string | undefined {
  const known = reading.known.get(id);
  if (change !== "meaning" || !known) return undefined;
  const leftOut = partsLeftOut(known, fact).map((part) => JSON.stringify(part));
  const old = JSON.stringify(plainFact(known));
  return promptFrom("prove-approved", {
    why: JSON.stringify(why),
    old,
    left: leftOut.join(", ") || "nothing",
  });
}

/** Of a file that is new, all lines are added ones. */
function changesOf(reading: Reading, path: string): string[] {
  const inUnits = [...reading.unitChanges.values()].flat().filter((change) => change.path === path);
  const diff = reading.diffs.get(path) ?? inUnits[0]?.diff;
  return diff === undefined ? [] : [diff];
}

/** The changes a fact was found in, the longest ones in pieces. */
function changesNear(reading: Reading, told: ToldFact): string[] {
  const own = told.files.flatMap((path) => changesOf(reading, path));
  return [...(reading.shownChanges.get(told.id) ?? []), ...own].flatMap(piecesOf);
}

/** Without this piece in view nobody can show what the change has to do with the fact. */
function pieceBehind(reading: Reading, told: ToldFact): string | undefined {
  const line = told.changedLine ?? "";
  return line === "" ? undefined : changesNear(reading, told).find((piece) => isChangedLine(line, [piece]));
}

/** Claims to prove in one question: not too many, and with room for the piece of the change that each one needs. */
export function claimsTogether<Claim extends { told: ToldFact }>(
  reading: Reading,
  claims: Claim[],
  most: number,
): Claim[][] {
  const groups: { claims: Claim[]; pieces: Set<string> }[] = [];
  for (const claim of claims) {
    const piece = pieceBehind(reading, claim.told);
    const last = groups.at(-1);
    const pieces = new Set([...(last?.pieces ?? []), ...(piece === undefined ? [] : [piece])]);
    const size = [...pieces].reduce((sum, { length }) => sum + length, 0);
    if (last && last.claims.length < most && size <= MOST_CHARACTERS_OF_CHANGE) {
      last.claims.push(claim);
      last.pieces = pieces;
    } else {
      groups.push({ claims: [claim], pieces: new Set(piece === undefined ? [] : [piece]) });
    }
  }
  return groups.map((group) => group.claims);
}

/** The changes the facts were found in, then those in the files shown and what belongs to them, as far as there is room. */
export function changeBehind(reading: Reading, files: string[], facts: ToldFact[]): string {
  const needed = facts.flatMap((told) => pieceBehind(reading, told) ?? []);
  const nearest = facts.flatMap((told) => changesNear(reading, told));
  const own = files.flatMap((path) => changesOf(reading, path));
  const related = withRelated(files, own, reading.diffs).flatMap(piecesOf);
  const all = new Set([...needed, ...nearest, ...related]);
  const [fitting = []] = groupsOf([...all], ({ length }) => length, MOST_CHARACTERS_OF_CHANGE);
  const change = fitting.join("\n").slice(0, MOST_CHARACTERS_OF_CHANGE);
  return change === ""
    ? ""
    : withUses(reading, change, [...new Set([...files, ...facts.flatMap((told) => told.files)])]);
}

/** Settings and lists that changed come with what they are for. */
export function withUses(reading: Reading, change: string, files: string[]): string {
  const changed = files.filter((path) => changesOf(reading, path).length > 0);
  const uses = whatListsAreFor(changed, reading.snapshot);
  return uses === "" ? change : `${change}\n\n${uses}`;
}

/** What else uses the functions next to the changed lines that news rest on. */
export function namesBehindNews(
  reading: Reading,
  unit: { files: string[] },
  claims: { told: ToldFact }[],
): string[] {
  const files = new Set(claims.flatMap(({ told }) => (told.isNews ? told.files : [])));
  const diffs = [...files].flatMap((path) => reading.diffs.get(path) ?? []);
  return namesNear(diffs, reading.snapshot, (path) => unit.files.includes(path));
}
