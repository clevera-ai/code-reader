/** Puts together what Clevera receives: the changes, the receipt with every count, and the locked notes for the next run. */
import { ReaderError } from "../errors.ts";
import { makeNotes } from "../notes/notes.ts";
import { seal } from "../notes/seal.ts";
import { MOST_SEALED_CHARACTERS } from "../outbound/clevera.ts";
import { settle } from "../read/look-again.ts";
import { type Reading, waitingUnits } from "../read/reading.ts";
import { release, type Released } from "../read/release.ts";
import { mapOf } from "../select/units.ts";
import type { Notes, Receipt, Result, Snapshot } from "../types.ts";

/** Clevera takes 20,000 changes and 16 MB, the locked notes included. */
const MOST_CHANGES = 20_000;
const MOST_CHANGES_BYTES = 7_500_000;
const MOST_LANGUAGES = 20;

export interface RunFacts {
  kind: Result["kind"];
  resumed: boolean;
  treeId: string;
  startedAt: number;
  usd: number;
  models: string[];
  /** Secrets that only the last look before a call to a model found. */
  secretsFoundLate: number;
}

export async function makeResult(reading: Reading, run: RunFacts): Promise<Result> {
  leaveUncompared(reading);
  const settled = settle(reading);
  const released = await release(reading, settled);
  leaveRestForNextRun(reading, released);
  if (waitingUnits(reading).length > 0 && settled.absent.size > 0) {
    // Only a finished look at all the code can say that something is gone.
    settled.unsettled.push(...settled.absent.keys());
    settled.absent.clear();
    released.absent = [];
  }
  const ids = [...released.changes, ...released.held].map(({ id }) => id);
  const notes = makeNotes(reading, settled, new Set(ids));
  const { changes, same, absent, held } = released;
  return {
    kind: run.kind,
    commit: reading.snapshot.commit,
    changes,
    same,
    absent,
    held,
    sealed: lockNotes(notes, run.treeId),
    receipt: receiptFor(reading, notes, released, run),
  };
}

/**
 * A new fact that could not be compared with the known ones may be one of them in other words, so it isn't sent. Its unit
 * is read again in the next run.
 */
function leaveUncompared(reading: Reading): void {
  for (const [id, { change, compared, unit }] of reading.told) {
    if (change !== "new" || compared) continue;
    reading.told.delete(id);
    reading.units.get(unit)!.state = "waiting";
  }
}

/** More than Clevera takes at once is not cut off: the units it comes from are read again next time. */
function leaveRestForNextRun(reading: Reading, released: Released): void {
  const place = new Map([...reading.units.keys()].map((id, index) => [id, index]));
  const placeOf = (id: string) => place.get(reading.told.get(id)?.unit ?? "") ?? 0;
  const inOrder = released.changes.toSorted((one, two) => placeOf(one.id) - placeOf(two.id));
  let bytes = 0;
  const tooMany = new Set<string>();
  for (const [index, change] of inOrder.entries()) {
    bytes += Buffer.byteLength(JSON.stringify(change));
    if (index >= MOST_CHANGES || bytes > MOST_CHANGES_BYTES) tooMany.add(reading.told.get(change.id)!.unit);
  }
  if (tooMany.size === 0) return;
  const isLeft = ({ id }: { id: string }) => tooMany.has(reading.told.get(id)?.unit ?? "");
  released.changes = released.changes.filter((change) => !isLeft(change));
  released.held = released.held.filter((held) => !isLeft(held));
  released.same = released.same.filter((id) => !isLeft({ id }));
  for (const [id, told] of reading.told) if (tooMany.has(told.unit)) reading.told.delete(id);
  for (const id of tooMany) reading.units.get(id)!.state = "waiting";
}

function lockNotes(notes: Notes, treeId: string): string {
  const sealed = seal(notes, treeId);
  if (sealed.length <= MOST_SEALED_CHARACTERS) return sealed;
  // The memory of facts that are gone is a comfort; the rest is needed.
  const smaller = seal({ ...notes, gone: [] }, treeId);
  if (smaller.length > MOST_SEALED_CHARACTERS) throw new ReaderError("too_large");
  return smaller;
}

function receiptFor(reading: Reading, notes: Notes, released: Released, run: RunFacts): Receipt {
  const { snapshot } = reading;
  const waiting = waitingUnits(reading);
  const isRead = [...reading.units.values()].filter(({ state }) => state === "read");
  const read = countFiles(isRead.flatMap(({ files }) => files));
  const total = countFiles([...snapshot.files.keys(), ...snapshot.leftOut.map(({ path }) => path)]);
  return {
    files_total: total,
    files_read: read,
    files_skipped: total - read,
    units_total: reading.units.size,
    units_read: isRead.length,
    secrets_hidden: snapshot.secretsHidden + run.secretsFoundLate,
    facts_held: released.held.length + released.heldNew,
    not_read: waiting.length,
    facts_unchecked: notes.unchecked.length,
    complete: waiting.length === 0 && notes.unsettled.length === 0 && notes.unchecked.length === 0,
    resumed: run.resumed,
    languages: languagesOf(snapshot),
    models: run.models,
    usd: Number(run.usd.toFixed(4)),
    seconds: Math.round((Date.now() - run.startedAt) / 1000),
  };
}

/** Parts of a large file (`a.ts (part 2)`) count as one. */
export function countFiles(paths: string[]): number {
  return new Set(paths.map((path) => path.replace(/ \(part \d+\)$/, ""))).size;
}

/** Files without an extension are not read, so they are named too: a team may keep its commands in such files. */
function languagesOf(snapshot: Snapshot): Receipt["languages"] {
  const isUnnamed = ({ path, reason }: Snapshot["leftOut"][number]) =>
    reason === "not source code" && !path.slice(path.lastIndexOf("/") + 1).includes(".");
  const files = snapshot.leftOut.filter(isUnnamed).length;
  const unnamed = files > 0 ? [{ name: "Files without an extension", files, read: false }] : [];
  return [...mapOf(snapshot).languages.slice(0, MOST_LANGUAGES - unnamed.length), ...unnamed];
}
