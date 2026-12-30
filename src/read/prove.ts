/**
 * Makes every new text prove itself: a new fact, and what a change made of a known one. Whoever wrote it had a whole screen to
 * describe; here the reader is asked for nothing but evidence: the line that decides the fact, the line where a customer meets
 * it, the control that finishes it, and what must be true before. We look up each line in the code we showed
 * (`proof-check.ts`). What is decided elsewhere is searched for by its name and shown in the next round. A new fact without
 * proof after the last round is dropped; a main task among them is written once more (`lost-tasks.ts`).
 *
 * Known facts that no change touched don't come here: a person approved them.
 */
import { behindSettings } from "./behind-settings.ts";
import { placesNaming } from "../select/find-lines.ts";
import { ruleFilesFor } from "./app-rules.ts";
import { changeBehind, claimsTogether, diffsOf, namesBehindNews, questionAbout } from "./change-behind.ts";
import { PROOFS, type ProofsAnswer } from "./answers.ts";
import { kindsWithoutPlace, passedOver } from "./evidence-checks.ts";
import { faultsIn } from "./faults.ts";
import { aboutControls } from "./hidden-conditions.ts";
import { inPartsThatFit, type Part, viewOf } from "./parts.ts";
import { aboutOthers, elsewhereOf, restsOn } from "./other-code.ts";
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
import { judgeProof } from "./proof-check.ts";
import { ShownText } from "./quotes.ts";
import { askSafely } from "./read-units.ts";
import { type Reading, SHARED_UNIT, takeBack, type ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const ROUNDS = 3;
const FACTS_AT_ONCE = 20;
/** Of files from elsewhere, beside the unit. */
const MOST_TOKENS_BESIDE = 30_000;
const NAMES_A_FACT = 3;

export interface Claim {
  told: ToldFact;
  /** What someone who saw only the facts wants to know about it. */
  question?: string;
}

/** All that has no proof yet, or only what was found in one unit. */
export async function proveNewTexts(reading: Reading, inUnit?: string): Promise<void> {
  const before = new Set(reading.told.keys());
  await proveOpen(reading, inUnit);
  // News come back when the correction they went into doesn't hold, and then have to prove themselves.
  if ([...reading.told.values()].some(({ id, proven }) => !proven && !before.has(id)))
    await proveOpen(reading, inUnit);
}

async function proveOpen(reading: Reading, inUnit?: string): Promise<void> {
  const open = [...reading.told.values()].filter(
    ({ change, proven, unit }) =>
      (change === "new" || change === "meaning") && !proven && (inUnit === undefined || unit === inUnit),
  );
  const byUnit = Map.groupBy(open, ({ unit }) => unit);
  await forEachTogether([...byUnit], async ([unit, facts]) => {
    await prove(
      reading,
      unit,
      facts.map((told) => ({ told, question: questionAbout(reading, told) })),
    );
  });
}

/** Claims about code of one unit. False: not all were answered, and those stay unproven. */
export async function prove(reading: Reading, unitId: string, claims: Claim[]): Promise<boolean> {
  const unit = reading.units.get(unitId);
  if (!unit) return true;
  let isAnswered = true;
  await forEachTogether(claimsTogether(reading, claims, FACTS_AT_ONCE), async (group) => {
    isAnswered = (await askSafely(reading, () => proveGroup(reading, unit, group))) && isAnswered;
  });
  return isAnswered;
}

async function proveGroup(reading: Reading, unit: Part, claims: Claim[]): Promise<void> {
  const found = new Map<string, string>();
  /** What was wrong with the last answer. */
  const notes = new Map<string, string>();
  for (const { told } of claims) {
    told.proven = false;
    const hints = told.change === "new" ? aboutControls(told.fact, told.files, reading.snapshot) : "";
    const others = aboutOthers(told.files, reading.snapshot);
    notes.set(told.id, [...faultsIn(told.fact), hints, others].join(" ").trim());
  }
  for (const name of namesBehindNews(reading, unit, claims)) {
    const isInView = (path: string) => unit.files.includes(path);
    found.set(name, placesText(reading, name, isInView));
  }
  for (let round = 1; round <= ROUNDS; round++) {
    const isLast = round === ROUNDS;
    const open = claims.filter(({ told }) => !told.proven && reading.told.has(told.id));
    if (open.length === 0) return;
    await inPartsThatFit(reading, async () => {
      const view = viewFor(reading, unit, open, found);
      const answer = await ask(reading, view, open, notes, isLast);
      settle(reading, view, open, answer, { found, notes, isFirst: round === 1, isLast });
    });
  }
  for (const { told } of claims) {
    if (told.proven || !reading.told.has(told.id)) continue;
    // Nobody could show the news, or a correction that keeps the rest. A fact that came back into the code has no older text.
    if (told.change === "new") reading.told.delete(told.id);
    else if (!takeBack(reading, told)) told.proven = true;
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
    change: changeBehind(
      reading,
      shownUnit.files,
      open.map(({ told }) => told),
    ),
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
  const questions = open.flatMap(({ told, question = "" }) => {
    const note = [question, notes.get(told.id) ?? ""].join(" ").trim();
    return note === "" ? [] : [`${refOf(told.id)}: ${note}`];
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
function settle(
  reading: Reading,
  view: View,
  open: Claim[],
  { proofs }: ProofsAnswer,
  next: { found: Map<string, string>; notes: Map<string, string>; isFirst: boolean; isLast: boolean },
): void {
  const { idOf } = shortNames(open.map(({ told }) => told.id));
  const { shared } = reading.plan;
  // A line that was removed proves nothing.
  const added = view.change.replace(/^-.*$/gm, "").replace(/^\+/gm, "");
  const files = [filesBlock(reading, shared), unitFiles(reading, view.unit), view.beside, added];
  const shown = new ShownText([...files, appRulesText(reading.plan.appRules)]);
  const diffs = diffsOf(reading);
  for (const proof of proofs) {
    const told = reading.told.get(idOf(proof.ref) ?? "");
    if (!told || told.proven) continue;
    if (proof.result === "drop") {
      drop(reading, told);
      continue;
    }
    const names = proof.look_up.slice(0, NAMES_A_FACT);
    for (const name of names) {
      if (!next.found.has(name)) next.found.set(name, placesText(reading, name, view.isShown));
    }
    if (proof.result === "look_up") {
      const nowhere = names.filter((name) => next.found.get(name) === "");
      if (nowhere.length > 0)
        next.notes.set(
          told.id,
          `Nothing else in the code names ${nowhere.join(" or ")}. If that is what carries it out, it is in other code than this one.`,
        );
      continue;
    }
    const { fact, objections, isUsable } = judgeProof(told, proof, shown, {
      controls: told.tasks.flatMap((id) => reading.tasks.get(id)?.controls ?? []),
      old: reading.known.get(told.id),
      diffs: told.isFromOthers ? [] : diffs,
      isLast: next.isLast,
    });
    if (fact) told.fact = fact;
    if (next.isFirst && told.change === "new")
      objections.push(
        ...passedOver(proof, told.files, reading.snapshot),
        ...behindSettings(proof, reading.snapshot),
      );
    // After the last round a fact stays, as with other small objections.
    if (told.change === "new") objections.push(...kindsWithoutPlace(proof, told.files, reading.snapshot));
    told.proven = objections.length === 0 || (next.isLast && isUsable);
    if (told.proven) {
      finishTasks(reading, told, proof.finished_by.controls);
      const elsewhere = restsOn(proof, told.files, [...next.found.keys()], reading.snapshot);
      // A corrected fact was asked about with the change alone; the names it rested on before still count.
      told.elsewhere = told.change === "new" ? elsewhere : elsewhereOf(told, { elsewhere });
    } else next.notes.set(told.id, objections.join(" "));
  }
}

function drop(reading: Reading, told: ToldFact): void {
  // A main task that it told is asked for once more.
  if (!takeBack(reading, told)) reading.told.delete(told.id);
}

/** Now it is sure which control finishes them. */
function finishTasks(reading: Reading, { tasks }: ToldFact, controls: string[]): void {
  for (const id of tasks) {
    const task = reading.tasks.get(id);
    if (task && controls.length > 0) task.controls = controls;
  }
}

function placesText(reading: Reading, name: string, isShown: (path: string) => boolean): string {
  const places = placesNaming(name, reading.snapshot, isShown);
  return places
    .map(({ path, lines }) => fenced("found", `lines naming ${name}\npath: ${path}\n${lines}`))
    .join("\n\n");
}
