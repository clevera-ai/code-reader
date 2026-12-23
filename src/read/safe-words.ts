/**
 * Finds the texts that may leave. One that doesn't pass the safety check is written once more in plain words by the reader;
 * when that doesn't pass either, it may not leave.
 */
import { checkFacts, type FactToCheck, type SafetyResult } from "../protect/safety-check.ts";
import { CORRECTIONS, type CorrectionsAnswer } from "./answers.ts";
import { tidyFact } from "./fact-text.ts";
import { tellsTasksOf } from "./main-tasks.ts";
import { factLine, fenced, promptFrom, shortNames } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import type { Reading } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const REWORDED_AT_ONCE = 40;

/** Fact id → the text that may leave. A fact that is missing here may not. */
export async function writeSafely(reading: Reading, texts: FactToCheck[]): Promise<Map<string, FactToCheck>> {
  const { safe, blocked, reasons } = await splitBySafety(reading, texts);
  const again = await askForPlainWords(reading, blocked, reasons);
  for (const [id, text] of (await splitBySafety(reading, again)).safe) safe.set(id, text);
  return safe;
}

/** Gives each new text words that may leave, before anyone else sees it, or marks it as one that may not. */
export async function makeSafe(reading: Reading): Promise<void> {
  const open = [...reading.told.values()].filter(({ checked, held }) => !checked && held.length === 0);
  const texts = open.map(({ id, fact }) => ({ id, fact, why: "" }));
  const safe = await writeSafely(reading, texts);
  const blocked = texts.filter(({ id }) => !safe.has(id));
  const reasons = blocked.length === 0 ? null : (await checkFacts(blocked, reading.snapshot)).blocked;
  for (const told of open) {
    const text = safe.get(told.id);
    // A task that no longer names its command, address or button is of no use to anyone.
    const isReworded = JSON.stringify(text?.fact.steps) !== JSON.stringify(told.fact.steps);
    if (text && (!isReworded || tellsTasksOf(reading, text.fact, [told]))) told.fact = text.fact;
    else told.held = reasons?.get(told.id) ?? ["not in plain words"];
  }
}

/** Splits texts into those that may leave and those that may not. A "why" that may not is dropped, not the fact with it. */
async function splitBySafety(
  reading: Reading,
  texts: FactToCheck[],
): Promise<{ safe: Map<string, FactToCheck>; blocked: FactToCheck[]; reasons: Map<string, string[]> }> {
  const safe = new Map<string, FactToCheck>();
  if (texts.length === 0) return { safe, blocked: [], reasons: new Map() };
  const first = await checkFacts(texts, reading.snapshot);
  const rest = texts.filter(({ id }) => !first.safe.has(id)).map((text) => ({ ...text, why: "" }));
  const second = rest.length === 0 ? first : await checkFacts(rest, reading.snapshot);
  for (const text of texts) if (first.safe.has(text.id)) safe.set(text.id, withRealPlaces(text, first));
  for (const text of rest) if (second.safe.has(text.id)) safe.set(text.id, withRealPlaces(text, second));
  return { safe, blocked: rest.filter(({ id }) => !safe.has(id)), reasons: second.blocked };
}

/** A label that is on no screen, or an address or a screen the app doesn't show, would send a reader to something that isn't there. */
function withRealPlaces(text: FactToCheck, result: SafetyResult): FactToCheck {
  const wrong = result.labelsNotFound.get(text.id) ?? [];
  const labels = text.fact.labels.filter((label) => !wrong.includes(label));
  const route = result.wrongRoutes.has(text.id) ? "" : text.fact.route;
  const screen = result.wrongScreens.has(text.id) ? "" : text.fact.screen;
  return { ...text, fact: { ...text.fact, labels, route, screen } };
}

async function askForPlainWords(
  reading: Reading,
  blocked: FactToCheck[],
  reasons: Map<string, string[]>,
): Promise<FactToCheck[]> {
  const result: FactToCheck[] = [];
  const groups = groupsOf(blocked, () => 1, REWORDED_AT_ONCE);
  await forEachTogether(groups, async (group) => {
    // Without an answer they stay held back, which the receipt counts.
    await askSafely(reading, async () => {
      const names = shortNames(group.map(({ id }) => id));
      const lines = group.map(({ id, fact }) => {
        const found = reasons.get(id)?.join(", ") ?? "";
        return `${factLine(names.refOf(id), fact)}\nfound in ${names.refOf(id)}: ${found}`;
      });
      const answer = await reading.reader.ask<CorrectionsAnswer>({
        name: "reword",
        rules: promptFrom("reader"),
        ask: promptFrom("reword", { facts: fenced("facts", lines.join("\n")) }),
        answer: CORRECTIONS,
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
