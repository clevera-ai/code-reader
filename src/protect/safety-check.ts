/**
 * The last check before anything leaves for Clevera. Every text of a fact goes through it: also its address, roles, plans,
 * labels, values and the sentence that says why it changed. A fact with one bad text is held back as a whole.
 */
import type { Fact, Snapshot } from "../types.ts";
import { isRoute, TELLTALES, wordsOfRoute } from "./telltale.ts";
import { Traces } from "./traces.ts";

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
  /** Ids of facts whose address is none, or none of this app. Drop the address, never send it. */
  wrongRoutes: Set<string>;
  /** Ids of facts whose screen has the name it has in the code. Drop the name, never send it. */
  wrongScreens: Set<string>;
}

const KINDS = new Set(["task", "screen", "action", "field", "limit", "permission", "message", "setting"]);
const GATES = new Set(["none", "flag", "plan", "role", "unknown"]);
/** The name of a role or a plan is short. Anything longer is something else in the wrong place. */
const LONGEST_NAME = 60;

/** Give it all facts at once: it goes through the whole code each time. It pauses now and then so progress can be sent. */
export async function checkFacts(facts: FactToCheck[], snapshot: Snapshot): Promise<SafetyResult> {
  const traces = new Traces();
  for (const { fact, why } of facts) {
    for (const text of [fact.screen, ...textsOf(fact, why)]) lookFor(text, traces);
    for (const label of fact.labels) traces.expectLabel(label);
    traces.expectRoute(fact.route, wordsOfRoute(fact.route));
  }
  if (facts.length > 0) await lookThroughAll(traces, snapshot);

  const result: SafetyResult = {
    safe: new Set(),
    blocked: new Map(),
    labelsNotFound: new Map(),
    wrongRoutes: new Set(),
    wrongScreens: new Set(),
  };
  for (const { id, fact, why } of facts) {
    const reasons = new Set([
      ...reasonsInFields(fact),
      ...textsOf(fact, why).flatMap((text) => reasonsIn(text, traces)),
    ]);
    if (reasons.size > 0) result.blocked.set(id, [...reasons]);
    else result.safe.add(id);
    const notFound = fact.labels.filter((label) => !traces.isOnScreen(label));
    if (notFound.length > 0) result.labelsNotFound.set(id, notFound);
    if (reasonsIn(fact.screen, traces).length > 0) result.wrongScreens.add(id);
    if (!isAddressOfApp(fact.route, traces)) result.wrongRoutes.add(id);
  }
  return result;
}

/** What came from another repository of the product may not leave either. */
async function lookThroughAll(traces: Traces, snapshot: Snapshot): Promise<void> {
  await traces.lookThrough(snapshot);
  for (const other of snapshot.others ?? []) await traces.lookThrough(other.snapshot);
}

/** The same check for a single text. Reasons; empty means safe. */
export async function checkText(text: string, snapshot: Snapshot): Promise<string[]> {
  const traces = new Traces();
  lookFor(text, traces);
  await lookThroughAll(traces, snapshot);
  return [...new Set(reasonsIn(text, traces))];
}

/** Every text there is, found by walking through the fact: a field added later can't be forgotten here. */
function textsOf(fact: Fact, why: string): string[] {
  const texts: string[] = [why];
  const collect = (value: unknown) => {
    if (typeof value === "string") texts.push(value);
    else if (typeof value === "object" && value !== null) Object.values(value).forEach(collect);
  };
  // These two are checked apart, and dropped when they are wrong. The fact says enough without them.
  collect({ ...fact, route: "", screen: "" });
  return texts.filter((text) => text !== "");
}

function lookFor(text: string, traces: Traces): void {
  traces.expectText(text);
  for (const telltale of TELLTALES) {
    if (telltale.isFineOnScreen) for (const part of telltale.find(text)) traces.expectOnScreen(part);
  }
}

function reasonsIn(text: string, traces: Traces): string[] {
  const reasons = traces.reasonsFor(text);
  for (const { reason, find, isFineOnScreen } of TELLTALES) {
    const parts = find(text);
    if (parts.some((part) => !isFineOnScreen || !traces.isPartOfScreen(part))) reasons.push(reason);
  }
  return reasons;
}

/** Fields with a fixed form. Free text in them would be a way around the checks. */
function reasonsInFields(fact: Fact): string[] {
  const reasons: string[] = [];
  if (!KINDS.has(fact.kind) || !GATES.has(fact.gate)) reasons.push("unknown kind");
  if ([...fact.roles, ...fact.plans].some((name) => name.length > LONGEST_NAME)) reasons.push("not a name");
  return reasons;
}

/** An address has a fixed form, all its fixed words exist in the app, and it is not the path of a source file. */
function isAddressOfApp(route: string, traces: Traces): boolean {
  if (route === "") return true;
  const isKnown = wordsOfRoute(route).every((word) => traces.isRouteWord(word));
  return isRoute(route) && isKnown && !traces.isSourcePath(route);
}
