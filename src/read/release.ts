/**
 * The last step before anything leaves for Clevera: every new or changed text, and every "why", goes through the safety
 * check. A text that doesn't pass is written once more in plain words; when that doesn't pass either, it is held back.
 */
import { checkFacts, type FactToCheck, type SafetyResult } from "../protect/safety-check.ts";
import type { Fact, Result } from "../types.ts";
import { REVIEW, type ReviewAnswer } from "./answers.ts";
import { isSameText, tidyFact } from "./fact-text.ts";
import type { Settled } from "./look-again.ts";
import { factLine, fenced, promptFrom, shortNames } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import type { Reading } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

export interface Released extends Pick<Result, "changes" | "same" | "absent" | "held"> {
  heldNew: number;
}

const HELD_WHY = "Its code changed, but the new text did not pass the safety check.";
const REWORDED_AT_ONCE = 40;
const NO_FACT: Fact = {
  kind: "message",
  area: "",
  screen: "",
  route: "",
  statement: "",
  available: true,
  gate: "none",
  steps: [],
  labels: [],
  values: [],
  roles: [],
  plans: [],
};

export async function release(reading: Reading, settled: Settled): Promise<Released> {
  const told = [...reading.told.values()];
  const texts = told
    .filter(({ change }) => change !== "same")
    .map(({ id, fact, why }) => ({ id, fact, why }));
  const { safe, blocked } = await splitBySafety(reading, texts);
  const again = await askForPlainWords(reading, blocked);
  for (const [id, text] of (await splitBySafety(reading, again)).safe) safe.set(id, text);

  const released: Released = {
    changes: [],
    same: [],
    held: [],
    heldNew: 0,
    absent: await safeReasons(reading, settled.absent),
  };
  for (const { id, change } of told) {
    const text = safe.get(id);
    const known = reading.known.get(id);
    if (change === "same" || (text && known && isSameText(known, text.fact))) released.same.push(id);
    else if (text) released.changes.push({ id, change, why: text.why, fact: text.fact });
    else if (known) released.held.push({ id, why: HELD_WHY });
    else released.heldNew++;
  }
  return released;
}

/** Splits texts into those that may leave and those that may not. A "why" that may not is dropped, not the fact with it. */
async function splitBySafety(
  reading: Reading,
  texts: FactToCheck[],
): Promise<{ safe: Map<string, FactToCheck>; blocked: FactToCheck[] }> {
  const safe = new Map<string, FactToCheck>();
  if (texts.length === 0) return { safe, blocked: [] };
  const first = await checkFacts(texts, reading.snapshot);
  const rest = texts.filter(({ id }) => !first.safe.has(id)).map((text) => ({ ...text, why: "" }));
  const second = rest.length === 0 ? first : await checkFacts(rest, reading.snapshot);
  for (const text of texts) if (first.safe.has(text.id)) safe.set(text.id, withRealLabels(text, first));
  for (const text of rest) if (second.safe.has(text.id)) safe.set(text.id, withRealLabels(text, second));
  return { safe, blocked: rest.filter(({ id }) => !safe.has(id)) };
}

/** A label that is on no screen, letter for letter, would send a reader looking for something that isn't there. */
function withRealLabels(text: FactToCheck, result: SafetyResult): FactToCheck {
  const wrong = result.labelsNotFound.get(text.id) ?? [];
  if (wrong.length === 0) return text;
  return {
    ...text,
    fact: { ...text.fact, labels: text.fact.labels.filter((label) => !wrong.includes(label)) },
  };
}

async function askForPlainWords(reading: Reading, blocked: FactToCheck[]): Promise<FactToCheck[]> {
  const result: FactToCheck[] = [];
  const groups = groupsOf(blocked, () => 1, REWORDED_AT_ONCE);
  await forEachTogether(groups, async (group) => {
    // Without an answer they stay held back, which the receipt counts.
    await askSafely(reading, async () => {
      const names = shortNames(group.map(({ id }) => id));
      const lines = group.map(({ id, fact }) => factLine(names.refOf(id), fact));
      const answer = await reading.reader.ask<ReviewAnswer>({
        name: "reword",
        rules: promptFrom("reader"),
        ask: promptFrom("reword", { facts: fenced("facts", lines.join("\n")) }),
        answer: REVIEW,
        effort: "low",
      });
      for (const { ref, fact: written } of answer.fix) {
        const id = names.idOf(ref);
        const fact = tidyFact(written);
        if (id !== undefined && fact) result.push({ id, fact, why: "" });
      }
    });
  });
  return result;
}

async function safeReasons(reading: Reading, absent: Map<string, string>): Promise<Result["absent"]> {
  if (absent.size === 0) return [];
  const texts = [...absent].map(([id, why]) => ({ id, fact: NO_FACT, why }));
  const { safe } = await checkFacts(texts, reading.snapshot);
  return texts.map(({ id, why }) => ({ id, why: safe.has(id) ? why : "" }));
}
