/**
 * The last step before anything leaves for Clevera: every new or changed text, and every "why", goes through the safety
 * check. A text that doesn't pass is written once more in plain words; when that doesn't pass either, it is held back.
 */
import { checkFacts, type FactToCheck } from "../protect/safety-check.ts";
import type { Fact, Result } from "../types.ts";
import { isSameText } from "./fact-text.ts";
import { withinLimits } from "./faults.ts";
import type { Settled } from "./look-again.ts";
import type { Reading } from "./reading.ts";
import { writeSafely } from "./safe-words.ts";

export interface Released extends Pick<Result, "changes" | "same" | "absent" | "held"> {
  heldNew: number;
}

const HELD_WHY = "Its code changed, but the new text did not pass the safety check.";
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
  needs: [],
};

export async function release(reading: Reading, settled: Settled): Promise<Released> {
  const told = [...reading.told.values()];
  const texts = told
    .filter(({ change, held }) => change !== "same" && held.length === 0)
    .map(({ id, fact, why }) => ({ id, fact, why }));
  const safe = await writeSafely(reading, texts);

  const released: Released = {
    changes: [],
    same: [],
    held: [],
    heldNew: 0,
    absent: await safeReasons(reading, settled.absent),
  };
  for (const { id, change } of told) {
    const text = shortEnough(safe.get(id));
    const known = reading.known.get(id);
    if (change === "same" || (text && known && isSameText(known, text.fact))) released.same.push(id);
    else if (text) released.changes.push({ id, change, why: text.why, fact: text.fact });
    else if (known) released.held.push({ id, why: HELD_WHY });
    else released.heldNew++;
  }
  return released;
}

async function safeReasons(reading: Reading, absent: Map<string, string>): Promise<Result["absent"]> {
  if (absent.size === 0) return [];
  const texts = [...absent].map(([id, why]) => ({ id, fact: NO_FACT, why }));
  const { safe } = await checkFacts(texts, reading.snapshot);
  return texts.map(({ id, why }) => ({ id, why: safe.has(id) ? why : "" }));
}

/** Clevera takes no longer text. By now a fact that is too long was asked for three times, so this hardly ever happens. */
function shortEnough(text: FactToCheck | undefined): FactToCheck | undefined {
  const fact = text && withinLimits(text.fact);
  return fact ? { ...text, fact } : undefined;
}
