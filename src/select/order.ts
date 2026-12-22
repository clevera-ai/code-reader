/**
 * What is read first. A run can end early, at the spending limit or because of an outage; then the screens customers use
 * should be done, and the rest waits for the next run.
 */
import type { Snapshot, Unit } from "../types.ts";
import { appFinder, appsOf } from "./apps.ts";
import { isCommand, isScreen } from "./screens.ts";
import { wordingFor } from "./wording.ts";

/** Code that decides what a customer may do. The names mean the same in every language and framework. */
const RULES_IN_NAME =
  /polic(?:y|ies)|permission|limit|quota|plans?\b|billing|subscription|validat|requests?\/|rules?\b|features?|settings|forms?\b/i;

/** An app with fewer screens than this share of the largest one's is a side app. */
const SIDE_APP_SHARE = 0.1;
/** This much text on screen marks a unit as something people see, in any language and framework. */
const MANY_TEXTS = 5;

export function mostUsefulFirst(units: Unit[], snapshot: Snapshot): Unit[] {
  const appOf = appFinder(appsOf(snapshot.manifests));
  const screensPerApp = new Map<string, number>();
  for (const path of snapshot.files.keys()) {
    if (isScreen(path)) screensPerApp.set(appOf(path), (screensPerApp.get(appOf(path)) ?? 0) + 1);
  }
  const mostScreens = Math.max(1, ...screensPerApp.values());

  const usefulness = (unit: Unit): number => {
    const first = unit.files[0]!;
    let points = 0;
    if (unit.files.some(isScreen)) points += 4;
    else if (isCommand(first)) points += 3;
    if (countLines(wordingFor(unit, snapshot)) >= MANY_TEXTS) points += 2;
    if (unit.files.some((path) => RULES_IN_NAME.test(path))) points += 1;
    if ((screensPerApp.get(appOf(first)) ?? 0) < mostScreens * SIDE_APP_SHARE) points -= 2;
    return points;
  };
  const ranked = units.map((unit) => ({ unit, points: usefulness(unit) }));
  ranked.sort((a, b) => b.points - a.points || (a.unit.name < b.unit.name ? -1 : 1));
  return ranked.map(({ unit }) => unit);
}

function countLines(text: string): number {
  return text === "" ? 0 : text.split("\n").length;
}
