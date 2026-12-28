/**
 * Reads one whole unit: known facts that rest on it are judged, new ones are written, reviewed and added to in detail. What comes out is recorded all
 * at once at the end, so a unit that fails halfway leaves nothing behind and is simply read again.
 */
import type { NotedUnit } from "../types.ts";
import type { WrittenAnswer, WrittenFact, WrittenTask } from "./answers.ts";
import { compareWithCode, type Judged, writeFacts } from "./compare.ts";
import { writeDetails } from "./details.ts";
import { isSameToReaders, newFactId, reworded, tidyFact, tidyWhy } from "./fact-text.ts";
import { currentText, doubt, plainFact, type Reading, tell, type ToldFact } from "./reading.ts";
import { remember } from "./main-tasks.ts";
import { inPartsThatFit, type Part, partsOf } from "./parts.ts";
import { reviewNewFacts } from "./review-new.ts";

export const MOST_EVIDENCE_FILES = 12;

export async function readUnit(reading: Reading, unit: NotedUnit): Promise<void> {
  const known = knownFactsAt(reading, unit);
  await inPartsThatFit(reading, async () => {
    const { judged, written } = await readParts(reading, unit, known);
    recordVerdicts(reading, unit, judged);
    recordTasks(
      reading,
      unit,
      written.tasks.filter(({ fact }) => isFromHere(reading, unit, fact)),
    );
    recordNew(
      reading,
      unit,
      written.facts.filter((fact) => isFromHere(reading, unit, fact)),
    );
    // Facts the model said nothing about are looked at again later in this run.
    for (const id of known) if (!judged.has(id)) reading.lookAgain.set(id, []);
    unit.state = "read";
  });
}

async function readParts(reading: Reading, unit: Part, known: string[]) {
  const judged = new Map<string, Judged>();
  const written: WrittenAnswer = { tasks: [], facts: [] };
  for (const part of partsOf(reading, unit)) {
    // A fact that one part doesn't show may be in the next.
    const open = known.filter((id) => (judged.get(id)?.verdict ?? "absent") === "absent");
    let fresh: WrittenAnswer;
    if (open.length === 0) {
      fresh = await writeFacts(reading, part);
    } else {
      const result = await compareWithCode(reading, { unit: part, ids: open, wantNew: true });
      for (const [id, verdict] of result.verdicts) judged.set(id, verdict);
      fresh = { tasks: [], facts: result.written };
    }
    const texts = known.map((id) => currentText(reading, id)!.statement);
    const reviewed = await reviewNewFacts(reading, part, fresh, texts);
    written.tasks.push(...reviewed.tasks);
    written.facts.push(...reviewed.facts, ...(await writeDetails(reading, part, reviewed, texts)));
  }
  return { judged, written };
}

/** False for a fact that rests only on the files every question comes with. Those are read as a unit of their own. */
function isFromHere(reading: Reading, unit: NotedUnit, { files }: WrittenFact): boolean {
  const { shared } = reading.plan;
  return files.length === 0 || files.some((path) => unit.files.includes(path) || !shared.includes(path));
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
  const ownFiles = filesFrom(reading, unit.id, id);
  const view = { files: [...new Set([...unit.files, ...ownFiles])] };
  const evidence = {
    unit: unit.id,
    files: evidenceFiles(reading, view, judged.now?.files ?? ownFiles),
    also: before?.also ?? reading.homes.get(id)?.also ?? [],
  };
  const why = tidyWhy(judged.why);
  if (!now || isSameToReaders(text, now)) {
    if (before) before.checked = true;
    else tell(reading, { id, fact: text, change: "same", why: "", ...evidence });
    return;
  }
  const onlyWords = judged.verdict === "wording" ? reworded(text, now) : null;
  if (before) {
    const change = changeAfter(before.change, onlyWords !== null);
    tell(reading, {
      ...before,
      ...evidence,
      fact: onlyWords ?? now,
      change,
      why: why || before.why,
      changedLine: judged.changedLine || before.changedLine,
      proven: change === "wording",
      provenBefore: before.change === "meaning" && before.proven ? before.fact : before.provenBefore,
      checked: true,
    });
  } else {
    tell(reading, {
      id,
      fact: onlyWords ?? now,
      change: onlyWords ? "wording" : "meaning",
      why,
      changedLine: judged.changedLine,
      ...evidence,
    });
  }
}

/** The files a known fact of this unit rests on. Some may be in other units; for a fact from elsewhere there are none. */
export function filesFrom(reading: Reading, unit: string, id: string): string[] {
  const home = reading.homes.get(id);
  return home?.unit === unit ? home.files : [];
}

/** What a fact counts as when it is corrected once more in the same run. */
function changeAfter(before: ToldFact["change"], isOnlyWording: boolean): ToldFact["change"] {
  if (before === "new") return "new";
  return isOnlyWording && before !== "meaning" ? "wording" : "meaning";
}

function recordTasks(reading: Reading, unit: Pick<NotedUnit, "id" | "files">, written: WrittenTask[]): void {
  for (const task of written) {
    const files = evidenceFiles(reading, unit, task.fact.files);
    const tasks = [remember(reading, task, unit.id, files)];
    recordNew(reading, unit, [{ ...task.fact, kind: "task" }], { tasks });
  }
}

export function recordNew(
  reading: Reading,
  unit: Pick<NotedUnit, "id" | "files">,
  written: WrittenFact[],
  more: Partial<ToldFact> = {},
): void {
  for (const each of written) {
    const fact = tidyFact(each);
    if (!fact) continue;
    const files = evidenceFiles(reading, unit, each.files);
    tell(reading, { id: newFactId(), fact, change: "new", why: "", unit: unit.id, files, ...more });
  }
}

/** The files a model names, when they are among those it was shown; else the unit's own. */
function evidenceFiles(reading: Reading, unit: Pick<NotedUnit, "files">, named: string[]): string[] {
  const shown = new Set([...unit.files, ...reading.plan.shared]);
  const real = [...new Set(named)].filter((path) => shown.has(path) && reading.snapshot.files.has(path));
  return (real.length > 0 ? real : unit.files).slice(0, MOST_EVIDENCE_FILES);
}
