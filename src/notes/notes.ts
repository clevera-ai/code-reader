/**
 * What the next run needs to know: which files were read and as they were, where every fact comes from, and what is left to
 * do. This is what makes updates cheap and what lets a fact keep its id. It names files, says in plain words who may do what, and holds no code, and it leaves the
 * run only locked (`seal.ts`).
 */
import type { Settled } from "../read/look-again.ts";
import { plainFact, type Reading } from "../read/reading.ts";
import type { Evidence, Notes } from "../types.ts";
import { open } from "./seal.ts";

const MOST_GONE = 1000;

/** `released`: ids of changed and new facts that passed the safety check, or are known and held. */
export function makeNotes(reading: Reading, settled: Settled, released: Set<string>): Notes {
  const evidence: Record<string, Evidence> = {};
  for (const [id, home] of reading.homes) if (!settled.absent.has(id)) evidence[id] = home;
  for (const [id, place] of reading.deleted) if (!settled.absent.has(id)) evidence[id] = place;
  for (const { id, unit, files, also, elsewhere, change } of reading.told.values()) {
    if (change === "same" || released.has(id)) evidence[id] = { unit, files, also, elsewhere };
  }
  const unchecked = [...reading.told.values()].filter(({ id, checked }) => !checked && id in evidence);
  const notLookedAt = [...reading.unchecked].filter((id) => !reading.told.has(id) && id in evidence);
  return {
    version: 2,
    commit: reading.snapshot.commit,
    product: reading.plan.product,
    plannedFiles: reading.plannedFiles,
    units: [...reading.units.values()],
    shared: reading.plan.shared,
    appRules: reading.plan.appRules,
    others: reading.otherCommits,
    evidence,
    skipped: reading.plan.skip,
    unsettled: settled.unsettled,
    unchecked: [...unchecked.map(({ id }) => id), ...notLookedAt],
    gone: goneFacts(reading, settled, evidence),
  };
}

/** One that is in the code again stays in this list when its new text was held back: Clevera got nothing about it. */
function goneFacts(reading: Reading, settled: Settled, evidence: Notes["evidence"]): Notes["gone"] {
  const before = [...reading.gone.values()].filter(({ id }) => !(id in evidence));
  const now = [...settled.absent.keys()].map((id) => {
    const home = reading.homes.get(id) ?? { unit: "", files: [] };
    return { ...home, id, ...plainFact(reading.known.get(id)!) };
  });
  return [...before, ...now].slice(-MOST_GONE);
}

/** Null when they can't be opened or are of another version. Known facts are then matched by what they say. */
export function openNotes(sealed: string, treeId: string): Notes | null {
  const notes = open(sealed, treeId) as Notes | null;
  return notes?.version === 2 ? notes : null;
}
