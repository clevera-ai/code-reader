/**
 * Makes every new text prove itself: a new fact, and what a change made of a known one. Whoever wrote it had a whole screen to describe; here the reader is asked for nothing but
 * evidence: the line that decides the fact, the line where a customer meets it, and all that must be true before they get
 * there. We look up each line in the code we showed. What is decided elsewhere is searched for by its name and shown in the
 * next round. A new fact without proof after the last round is dropped.
 *
 * Known facts that no change touched don't come here: a person approved them.
 */
import { placesNaming } from "../select/find-lines.ts";
import { withRelated } from "../update/whole-change.ts";
import { ruleFilesFor } from "./app-rules.ts";
import { type Proof, PROOFS, type ProofsAnswer } from "./answers.ts";
import { tidyFact } from "./fact-text.ts";
import { inPartsThatFit, type Part, viewOf } from "./parts.ts";
import {
  appRulesText,
  factLine,
  fenced,
  filesBlock,
  promptFrom,
  sharedFiles,
  shortNames,
  unitFiles,
} from "./prompt.ts";
import { wordsOf } from "./likeness.ts";
import { ShownText } from "./quotes.ts";
import type { Fact } from "../types.ts";
import { askSafely } from "./read-units.ts";
import { keepKnownText, type Reading, SHARED_UNIT, type ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const ROUNDS = 3;
const FACTS_AT_ONCE = 20;
/** Of files from elsewhere, beside the unit. */
const MOST_TOKENS_BESIDE = 30_000;
const NAMES_A_FACT = 3;
const MOST_CHARACTERS_OF_CHANGE = 60_000;

export interface Claim {
  told: ToldFact;
  /** What someone who saw only the facts wants to know about it. */
  question?: string;
}

export async function proveNewTexts(reading: Reading): Promise<void> {
  const open = [...reading.told.values()].filter(
    ({ change, proven }) => (change === "new" || change === "meaning") && !proven,
  );
  const byUnit = Map.groupBy(open, ({ unit }) => unit);
  await forEachTogether([...byUnit], async ([unit, facts]) => {
    await prove(
      reading,
      unit,
      facts.map((told) => ({ told, question: told.change === "meaning" ? aboutChange(told) : undefined })),
    );
  });
}

function aboutChange({ why }: ToldFact): string {
  return `This takes the place of a fact that a person approved, because: ${JSON.stringify(why)}. Drop it when the change didn't do that to what a customer meets. The person approved everything else in it: leave "needs" empty, copy each field as it stands, and correct only words that the change made wrong.`;
}

/** Claims about code of one unit. False: not all were answered, and those stay unproven. */
export async function prove(reading: Reading, unitId: string, claims: Claim[]): Promise<boolean> {
  const unit = reading.units.get(unitId);
  if (!unit) return true;
  let isAnswered = true;
  await forEachTogether(
    groupsOf(claims, () => 1, FACTS_AT_ONCE),
    async (group) => {
      isAnswered = (await askSafely(reading, () => proveGroup(reading, unit, group))) && isAnswered;
    },
  );
  return isAnswered;
}

async function proveGroup(reading: Reading, unit: Part, claims: Claim[]): Promise<void> {
  const found = new Map<string, string>();
  const notes = new Map<string, string>();
  for (const { told, question } of claims) {
    told.proven = false;
    if (question) notes.set(told.id, question);
  }
  for (let round = 1; round <= ROUNDS; round++) {
    const isLast = round === ROUNDS;
    const open = claims.filter(({ told }) => !told.proven && reading.told.has(told.id));
    if (open.length === 0) return;
    await inPartsThatFit(reading, async () => {
      const view = viewFor(reading, unit, open, found);
      const answer = await ask(reading, view, open, notes, isLast);
      settle(reading, view, open, answer, { found, notes, isLast });
    });
  }
  for (const { told } of claims) {
    if (told.proven || !reading.told.has(told.id)) continue;
    // A changed fact already named the line that changed it.
    if (told.change === "new") reading.told.delete(told.id);
    else told.proven = true;
  }
}

interface View {
  unit: Part;
  /** Files and lines from elsewhere. */
  beside: string;
  change: string;
  isShown: (path: string) => boolean;
}

/** The unit, and beside it the files the facts rest on, those behind the rules they are about, and what was looked up. */
function viewFor(reading: Reading, unit: Part, open: Claim[], found: Map<string, string>): View {
  const sizeOf = (path: string) => reading.snapshot.files.get(path)?.tokens ?? 0;
  const evidence = [...new Set(open.flatMap(({ told }) => told.files))];
  const size = unit.files.reduce((sum, path) => sum + sizeOf(path), 0);
  const fits = unit.id === SHARED_UNIT || size <= reading.tokensAtOnce;
  const shownUnit = fits ? unit : viewOf(reading, unit, evidence);
  const shown = new Set([...shownUnit.files, ...reading.plan.shared]);
  const behind = open.flatMap(({ told }) => ruleFilesFor(reading, told.fact.statement));
  const wanted = [...new Set([...evidence, ...behind])].filter((path) => !shown.has(path));
  const most = Math.min(MOST_TOKENS_BESIDE, reading.tokensAtOnce / 2);
  const [files = []] = groupsOf(wanted, sizeOf, most);
  for (const path of files) shown.add(path);
  const parts = [filesBlock(reading, files), ...found.values()].filter((text) => text !== "");
  return {
    unit: shownUnit,
    beside: parts.join("\n\n"),
    change: changeOf(reading, shownUnit, open),
    isShown: (path) => shown.has(path),
  };
}

function ask(
  reading: Reading,
  { unit, beside, change }: View,
  open: Claim[],
  notes: Map<string, string>,
  isLast: boolean,
): Promise<ProofsAnswer> {
  const { refOf } = shortNames(open.map(({ told }) => told.id));
  const questions = open.flatMap(({ told }) => {
    const note = notes.get(told.id);
    return note ? [`${refOf(told.id)}: ${note}`] : [];
  });
  return reading.reader.ask<ProofsAnswer>({
    name: "prove",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, unit),
    ask: promptFrom("prove", {
      change: change === "" ? "" : `${promptFrom("prove-change", { change: fenced("change", change) })}\n\n`,
      beside: beside === "" ? "" : `Code from elsewhere that may decide some of this:\n\n${beside}\n\n`,
      facts: fenced("facts", open.map(({ told }) => factLine(refOf(told.id), told.fact)).join("\n")),
      questions:
        questions.length === 0
          ? ""
          : `\nAbout some of them:\n\n${fenced("questions", questions.join("\n"))}\n`,
      last: isLast ? promptFrom("prove-last") : "",
    }),
    answer: PROOFS,
    // What was open twice is hard to see.
    effort: isLast ? "high" : "medium",
  });
}

/** What an update brought that may touch these facts. */
function changeOf(reading: Reading, unit: Part, open: Claim[]): string {
  const own = unit.files.flatMap((path) => reading.diffs.get(path) ?? []);
  const elsewhere = open.flatMap(({ told }) => reading.shownChanges.get(told.id) ?? []);
  const change = [...new Set([...withRelated(unit.files, own, reading.diffs), ...elsewhere])].join("\n");
  return change.length > MOST_CHARACTERS_OF_CHANGE ? "" : change;
}

function settle(
  reading: Reading,
  view: View,
  open: Claim[],
  { proofs }: ProofsAnswer,
  next: { found: Map<string, string>; notes: Map<string, string>; isLast: boolean },
): void {
  const { idOf } = shortNames(open.map(({ told }) => told.id));
  const { shared } = reading.plan;
  // A line that was removed proves nothing.
  const added = view.change.replace(/^-.*$/gm, "").replace(/^\+/gm, "");
  const files = [filesBlock(reading, shared), unitFiles(reading, view.unit), view.beside, added];
  const shown = new ShownText([...files, appRulesText(reading.plan.appRules)]);
  for (const proof of proofs) {
    const told = reading.told.get(idOf(proof.ref) ?? "");
    if (!told || told.proven) continue;
    if (proof.result === "drop") {
      if (reading.known.has(told.id)) keepKnownText(reading, told);
      else reading.told.delete(told.id);
      continue;
    }
    const names = proof.look_up.slice(0, NAMES_A_FACT);
    for (const name of names) {
      if (!next.found.has(name)) next.found.set(name, placesText(reading, name, view.isShown));
    }
    if (proof.result === "look_up") {
      const nowhere = names.filter((name) => next.found.get(name) === "");
      if (nowhere.length > 0)
        next.notes.set(told.id, `Nothing else in the code names ${nowhere.join(" or ")}.`);
      continue;
    }
    const fact = textAfter(told, proof);
    const madeUp = quotesOf(proof).filter((line) => !shown.has(line));
    const unsaid = fact ? unsaidIn(told, proof, fact) : "The corrected fact is missing.";
    if (!fact || madeUp.length > 0 || (unsaid !== "" && !next.isLast)) {
      const nowhere = `These lines are nowhere in the code you were shown: ${madeUp.join(" | ")}`;
      next.notes.set(told.id, madeUp.length > 0 ? nowhere : unsaid);
      continue;
    }
    told.fact = fact;
    told.proven = true;
  }
}

function textAfter(told: ToldFact, { result, fact: [written] }: Proof): Fact | null {
  if (result === "right") return told.fact;
  const fact = written ? tidyFact(written) : null;
  // Its area may have been chosen among those of all facts; the reader of one unit doesn't know them.
  return fact && told.placed ? { ...fact, area: told.fact.area } : fact;
}

const quotesOf = ({ decided_by, met_at, needs }: Proof): string[] => [
  decided_by,
  met_at,
  ...needs.map(({ line }) => line),
];

/** What a fact leaves out, in words for the reader. At the last look, a fact that is true without all of it stays. */
function unsaidIn(told: ToldFact, { needs }: Proof, fact: Fact): string {
  // Of a fact a person approved, only what the change made wrong is corrected.
  if (told.change !== "new")
    return fact.steps.length < told.fact.steps.length
      ? "Keep every step it has, and correct only what is wrong."
      : "";
  const { statement, steps, roles, plans, values } = fact;
  const words = wordsOf(JSON.stringify([statement, steps, roles, plans, values]));
  const isSaid = (text: string) => text.trim() !== "" && [...wordsOf(text)].every((word) => words.has(word));
  const unsaid = needs.filter(({ said }) => !isSaid(said)).map(({ what }) => what);
  return unsaid.length === 0 ? "" : `The fact doesn't say this need yet: ${unsaid.join(" | ")}`;
}

function placesText(reading: Reading, name: string, isShown: (path: string) => boolean): string {
  const places = placesNaming(name, reading.snapshot, isShown);
  return places
    .map(({ path, lines }) => fenced("found", `lines naming ${name}\npath: ${path}\n${lines}`))
    .join("\n\n");
}
