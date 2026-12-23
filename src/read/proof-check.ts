/**
 * Holds one proof against the code that was shown. Who may, on which plan and what must be true first are taken from the
 * proof and nowhere else, and only with a line that is really there. Everything else that is wrong becomes an objection, in
 * words for the reader, who then gets another try.
 */
import type { Fact } from "../types.ts";
import { isChangedLine } from "../update/diffs.ts";
import type { Proof } from "./answers.ts";
import { tidyFact } from "./fact-text.ts";
import { faultsIn, withinLimits } from "./faults.ts";
import { partsLostWithoutReason } from "./kept-parts.ts";
import { usesControl } from "./main-tasks.ts";
import type { ShownText } from "./quotes.ts";
import type { ToldFact } from "./reading.ts";

export interface Judgement {
  /** The text as the proof leaves it; null when it gave none. */
  fact: Fact | null;
  /** All that should be better. */
  objections: string[];
  /** With nothing but small objections, a fact is good enough after the last try. */
  isUsable: boolean;
}

/** What an update is held against. */
interface Before {
  /** The approved fact that this one corrects. */
  old: Fact | undefined;
  diffs: string[];
}

export function judgeProof(
  told: ToldFact,
  proof: Proof,
  shown: ShownText,
  { old, diffs }: Before,
): Judgement {
  const written = proof.result === "right" ? told.fact : tidied(proof.fact[0]);
  if (!written)
    return { fact: null, objections: ['The corrected fact is missing under "fact".'], isUsable: false };
  // Its area may have been chosen among those of all facts; the reader of one unit doesn't know them.
  const inPlace = told.placed ? { ...written, area: told.fact.area } : written;
  // Of a fact a person approved, only what the change made wrong is corrected.
  const isKnown = told.change !== "new";
  const fact = isKnown
    ? { ...inPlace, route: told.fact.route }
    : { ...inPlace, ...whatItTakes(proof, shown) };
  const corrects = isKnown && diffs.length > 0 ? old : undefined;
  const grave = [
    ...madeUpLines(proof, fact, shown),
    ...(isKnown ? [] : unfinished(proof, fact)),
    ...(told.tasks.length > 0 && (fact.kind !== "task" || fact.steps.length === 0)
      ? ["This is what tells customers how to do it: keep it a task, with all its steps."]
      : []),
    ...(told.isNews || corrects ? unreached(proof, diffs, shown) : []),
    ...(corrects ? lost(corrects, fact, proof, diffs) : []),
  ];
  const objections = [...grave, ...faultsIn(fact)];
  return { fact, objections, isUsable: grave.length === 0 && withinLimits(fact) !== null };
}

const tidied = (fact: Proof["fact"][number] | undefined): Fact | null => (fact ? tidyFact(fact) : null);

/** One without a line that is really there is left out: it was only believed. */
function whatItTakes({ needs }: Proof, shown: ShownText): Pick<Fact, "roles" | "plans" | "needs"> {
  const named = (kind: Proof["needs"][number]["kind"]) => {
    const real = needs.filter((need) => need.kind === kind && shown.has(need.line));
    return [...new Set(real.map(({ what }) => what.trim()))].filter((what) => what !== "");
  };
  return { roles: named("role"), plans: named("plan"), needs: named("need") };
}

function madeUpLines({ decided_by, met_at, finished_by }: Proof, fact: Fact, shown: ShownText): string[] {
  const lines = [decided_by, met_at, ...(fact.steps.length > 0 ? [finished_by.line] : [])];
  const madeUp = lines.filter((line) => !shown.has(line)).map((line) => JSON.stringify(line));
  return madeUp.length === 0
    ? []
    : [`These lines are nowhere in the code you were shown: ${madeUp.join(" | ")}`];
}

function unfinished({ finished_by: { control } }: Proof, fact: Fact): string[] {
  if (fact.steps.length === 0 || usesControl(fact, control)) return [];
  return control.trim() === ""
    ? ['"finished_by" is empty: name the control that finishes the steps.']
    : [`No step uses ${JSON.stringify(control)}, which finishes it.`];
}

/** A type, a filter nothing uses or a description of a schema changes nothing for a customer. */
function unreached({ way }: Proof, diffs: string[], shown: ShownText): string[] {
  const [first = "", ...others] = way;
  if (!isChangedLine(first, diffs)) return ['"way" has to begin with a line that was changed.'];
  const madeUp = others.filter((line) => !shown.has(line));
  return madeUp.length === 0
    ? []
    : [`These lines under "way" are nowhere in the code you were shown: ${madeUp.join(" | ")}`];
}

function lost(old: Fact, fact: Fact, proof: Proof, diffs: string[]): string[] {
  const parts = partsLostWithoutReason(old, fact, proof, diffs).map((part) => JSON.stringify(part));
  return parts.length === 0
    ? []
    : [
        `The approved fact also says ${parts.join(" and ")}. Put it back, or name under "gone" the changed line that made it false.`,
      ];
}
