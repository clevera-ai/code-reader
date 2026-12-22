/**
 * Reads one unit: known facts that rest on it are judged, new ones are written and reviewed. What comes out is recorded all
 * at once at the end, so a unit that fails halfway leaves nothing behind and is simply read again.
 */
import type { NotedUnit } from "../types.ts";
import type { WrittenFact } from "./answers.ts";
import { compareWithCode, type Judged, writeFacts } from "./compare.ts";
import { isSameText, newFactId, reworded, tidyFact, tidyWhy } from "./fact-text.ts";
import { currentText, doubt, plainFact, type Reading, SHARED_UNIT, tell } from "./reading.ts";
import { reviewNewFacts } from "./review-new.ts";
import { groupsOf } from "./together.ts";

/** Units are made smaller than this; one that grew larger is read in parts instead of being cut. */
const MOST_TOKENS_AT_ONCE = 100_000;
const MOST_EVIDENCE_FILES = 12;

export async function readUnit(reading: Reading, unit: NotedUnit): Promise<void> {
  const judged = new Map<string, Judged>();
  const written: WrittenFact[] = [];
  let open = knownFactsAt(reading, unit);
  for (const part of partsOf(reading, unit)) {
    const fresh = open.length === 0 ? await writeFacts(reading, part) : await compareAndWrite(part);
    const known = [...judged.keys(), ...open].map((id) => currentText(reading, id)!.statement);
    written.push(...(await reviewNewFacts(reading, part, fresh, known)));
  }
  recordVerdicts(reading, unit, judged);
  recordNew(reading, unit, written);
  // Facts the model said nothing about are looked at again later in this run.
  for (const id of open) if (!judged.has(id)) reading.lookAgain.set(id, []);
  unit.state = "read";

  /** A fact that one part doesn't show may be in the next. */
  async function compareAndWrite(part: Pick<NotedUnit, "id" | "files">): Promise<WrittenFact[]> {
    const result = await compareWithCode(reading, { unit: part, ids: open, wantNew: true });
    for (const [id, verdict] of result.verdicts) judged.set(id, verdict);
    open = open.filter((id) => (judged.get(id)?.verdict ?? "absent") === "absent");
    return result.written;
  }
}

/** Known facts this unit has to answer for: found here before, or most likely to be here. */
function knownFactsAt(reading: Reading, unit: NotedUnit): string[] {
  const ids: string[] = [];
  for (const id of reading.known.keys()) {
    const home = reading.homes.get(id);
    const place = home ? home.unit : reading.guesses.get(id)?.[0];
    if (place === unit.id && !reading.told.has(id)) ids.push(id);
  }
  return ids;
}

function partsOf(reading: Reading, unit: NotedUnit): Pick<NotedUnit, "id" | "files">[] {
  if (unit.id === SHARED_UNIT) return [unit];
  const sizeOf = (path: string) => reading.snapshot.files.get(path)?.tokens ?? 0;
  return groupsOf(unit.files, sizeOf, MOST_TOKENS_AT_ONCE).map((files) => ({ id: unit.id, files }));
}

export function recordVerdicts(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  judged: Map<string, Judged>,
): void {
  for (const [id, verdict] of judged) {
    if (verdict.verdict === "absent") recordNotThere(reading, unit.id, id, verdict.why);
    else recordPresent(reading, unit, id, verdict);
  }
}

function recordNotThere(reading: Reading, unit: string, id: string, why: string): void {
  reading.lookAgain.delete(id);
  const isKnown = reading.known.has(id);
  // A new fact that turns out to be wrong was never sent to anyone; it is just forgotten.
  reading.told.delete(id);
  if (isKnown) doubt(reading, id, unit, tidyWhy(why));
}

function recordPresent(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  id: string,
  judged: Judged,
): void {
  const before = reading.told.get(id);
  const text = plainFact(currentText(reading, id)!);
  const now = judged.now ? tidyFact(judged.now) : null;
  const evidence = {
    unit: unit.id,
    files: evidenceFiles(reading, unit, judged.now?.files ?? reading.homes.get(id)?.files ?? []),
    also: before?.also ?? reading.homes.get(id)?.also ?? [],
  };
  const why = tidyWhy(judged.why);
  if (!now || isSameText(text, now)) {
    if (before) before.checked = true;
    else tell(reading, { id, fact: text, change: "same", why: "", ...evidence });
    return;
  }
  const onlyWords = judged.verdict === "wording" ? reworded(text, now) : null;
  if (before) {
    const change = before.change === "new" ? "new" : "meaning";
    tell(reading, {
      ...before,
      ...evidence,
      fact: onlyWords ?? now,
      change,
      why: why || before.why,
      checked: true,
    });
  } else {
    tell(reading, {
      id,
      fact: onlyWords ?? now,
      change: onlyWords ? "wording" : "meaning",
      why,
      ...evidence,
    });
  }
}

export function recordNew(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  written: WrittenFact[],
  isChecked = false,
): void {
  for (const each of written) {
    const fact = tidyFact(each);
    if (!fact) continue;
    const files = evidenceFiles(reading, unit, each.files);
    tell(reading, {
      id: newFactId(),
      fact,
      change: "new",
      why: "",
      unit: unit.id,
      files,
      checked: isChecked,
    });
  }
}

/** The files a model names, when they are among those it was shown; else the unit's own. */
function evidenceFiles(reading: Reading, unit: Pick<NotedUnit, "files">, named: string[]): string[] {
  const shown = new Set([...unit.files, ...reading.plan.shared]);
  const real = [...new Set(named)].filter((path) => shown.has(path) && reading.snapshot.files.has(path));
  return (real.length > 0 ? real : unit.files).slice(0, MOST_EVIDENCE_FILES);
}
