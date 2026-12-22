/** STUB: real code follows. */
import type { Fact, Snapshot } from "../types.ts";

export interface FactToCheck {
  id: string;
  fact: Fact;
  why: string;
}

export interface SafetyResult {
  safe: Set<string>;
  /** Fact id → the reasons, in words that quote nothing. */
  blocked: Map<string, string[]>;
  /** Fact id → labels that are on no screen word for word. Drop these from the fact. */
  labelsNotFound: Map<string, string[]>;
}

/** Give it all facts at once: it goes through the whole code each time. It pauses now and then so progress can be sent. */
export async function checkFacts(_facts: FactToCheck[], _snapshot: Snapshot): Promise<SafetyResult> {
  throw new Error("not built yet");
}

/** The same check for a single text. Reasons; empty means safe. */
export async function checkText(_text: string, _snapshot: Snapshot): Promise<string[]> {
  throw new Error("not built yet");
}
