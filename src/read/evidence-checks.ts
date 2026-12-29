/**
 * Three things that a proof easily passes over, seen by our own code: conditions around a control that nobody mentioned, a
 * part that is there for some kinds of thing only, and a description of an API that was taken for the code.
 *
 * They are only pointed out once: whether a condition matters to a customer, the reader has to say. Only a kind of thing that
 * a fact names and the code has no place for is told every time.
 */
import { around } from "../select/openers.ts";
import type { Snapshot, SourceFile } from "../types.ts";
import type { Proof } from "./answers.ts";
import { laysOutScreen, type Place, placesShowing } from "./shown-by.ts";

/** `v-if="…"`, `{isOwner && (`, `{isOwner && <Tab>`, `{isOwner ? (`, `@if (…)`, `@can(…)`, `{#if …}`, `{% if … %}`, `<% if … %>` */
const CONDITIONS = [
  /\bv-(?:else-)?(?:if|show)="([^"]+)"/g,
  /\*ngIf="([^"]+)"/g,
  /\{\s*([^{}]+?)\s*(?:&&|\?)\s*(?:\(?\s*$|\(?\s*<)/g,
  /@(?:if|can|canany|feature|elseif)\s*\((.+)\)/g,
  /\{[#:](?:else )?if\s+([^}]+)\}/g,
  /(?:\{%|<%)-?\s*(?:els)?if\s+(.+?)\s*-?%\}?>?/g,
];
const MOST_TOLD = 4;
const LINES_OF_A_TAG = 12;
/** From a button to the page it is on. */
const MOST_LEVELS_UP = 4;
/** What is put in more places than this is a building block, and belongs to no kind of thing. */
const MOST_PLACES = 6;
const LONGEST_PLACE = 160;
/** A document that describes an API. */
const DESCRIBES_API = /^\s*\{?\s*["']?(?:openapi|swagger)["']?\s*:/m;
const START_OF_FILE = 400;

const plain = (text: string): string => text.replace(/[\s\\]+/g, "");
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** In words for the reader; empty when nothing was passed over. `files`: those the fact rests on. */
export function passedOver(proof: Proof, files: string[], snapshot: Snapshot): string[] {
  const sources = files.flatMap((path) => snapshot.files.get(path) ?? []);
  return [
    ...unmentionedConditions(proof, sources, snapshot),
    ...sharedPart(proof, sources, snapshot),
    ...onlyDescribed(proof, snapshot),
  ];
}

function unmentionedConditions(
  { met_at, finished_by, way, needs }: Proof,
  sources: SourceFile[],
  snapshot: Snapshot,
): string[] {
  const mentioned = needs.map(({ line }) => plain(line)).join("\n");
  const around = [met_at, finished_by.line, ...way].flatMap((quote) =>
    conditionsAround(quote, sources, snapshot),
  );
  const open = [...new Set(around)].filter((condition) => !mentioned.includes(plain(condition)));
  if (open.length === 0) return [];
  const list = open.slice(0, MOST_TOLD).join(" | ");
  return [
    `What you quoted stands inside these conditions, which "needs" doesn't list: ${list}. Find out what each one means, and give it an entry, "obvious" where it goes without saying.`,
  ];
}

/** The conditions of everything that a line stands in, from the inside out, up to the page that shows its component. */
export function conditionsAround(quote: string, sources: SourceFile[], snapshot: Snapshot): string[] {
  const start = placeOf(quote, sources);
  return start ? conditionsUpFrom(start, snapshot) : [];
}

function placeOf(quote: string, sources: SourceFile[]): Place | null {
  const [wanted = ""] = quote.split("\n").map(plain).filter(Boolean);
  if (wanted === "") return null;
  for (const file of sources) {
    if (!laysOutScreen(file)) continue;
    const line = file.text.split("\n").findIndex((each) => plain(each).includes(wanted));
    if (line >= 0) return { file, line };
  }
  return null;
}

/** Its own words fit every kind of thing, so a fact about it soon speaks of all of them. */
function sharedPart({ met_at }: Proof, sources: SourceFile[], snapshot: Snapshot): string[] {
  const places = placesOfPart(met_at, sources, snapshot);
  if (places.length === 0) return [];
  const list = places.map(inWords);
  return [
    `What you quoted is in a part that the code puts on the screen in these places: ${list.join(" | ")}. Find out for each which window or tab it is in and for what kind of thing, and list under "there_for" those the fact holds for.`,
  ];
}

/** Kinds that a fact names though the part isn't there for them, or that are one kind under two names. */
export function kindsWithoutPlace(proof: Proof, files: string[], snapshot: Snapshot): string[] {
  const sources = files.flatMap((path) => snapshot.files.get(path) ?? []);
  const here = placesOfPart(proof.met_at, sources, snapshot);
  if (proof.there_for.length === 0) {
    if (here.length === 0) return [];
    return [
      `"there_for" is empty, but the code puts this part on the screen in these places: ${here.map(inWords).join(" | ")}. Name the kinds of thing the fact holds for.`,
    ];
  }
  // What was quoted may be in the window around the part, so all files count that the fact rests on.
  const places = sources.flatMap((file) => severalPlacesOf(file, snapshot)).filter(isFirstOfItsKind);
  if (places.length === 0) return [];
  const texts = places.map(textAround);
  const known = new Map<number, string>();
  return proof.there_for.flatMap(({ what, line }) => {
    const [first = ""] = line.split("\n").map(plain).filter(Boolean);
    const at = texts.flatMap((text, index) => (first !== "" && text.includes(first) ? [index] : []));
    if (at.length === 0)
      return [
        `${JSON.stringify(line)} doesn't put this part on the screen for ${JSON.stringify(what)}. It is only here: ${places.map(inWords).join(" | ")}. Quote the line there, or take ${JSON.stringify(what)} out of the fact and its steps.`,
      ];
    if (at.length > 1) return [];
    const other = known.get(at[0]);
    known.set(at[0], what);
    return other === undefined || other === what
      ? []
      : [
          `${JSON.stringify(other)} and ${JSON.stringify(what)} rest on the same place: ${inWords(places[at[0]])}. Is the part there for both, or is one of them a general name for the other? Keep only what this place is for.`,
        ];
  });
}

function placesOfPart(quote: string, sources: SourceFile[], snapshot: Snapshot): Place[] {
  const start = placeOf(quote, sources);
  return start ? severalPlacesOf(start.file, snapshot) : [];
}

const isFirstOfItsKind = ({ file, line }: Place, index: number, all: Place[]): boolean =>
  all.findIndex((other) => other.file === file && other.line === line) === index;

const inWords = ({ file, line }: Place): string =>
  `${file.path}: ${file.text.split("\n")[line].trim().slice(0, LONGEST_PLACE)}`;

/** The line that puts it there, and the first lines of the tab and window it stands in. */
function textAround({ file, line }: Place): string {
  const lines = file.text.split("\n");
  const spans = [{ from: line, to: line + LINES_OF_A_TAG }, ...around(lines, line)];
  return plain(spans.map(({ from, to }) => lines.slice(from, to + 1).join("\n")).join("\n"));
}

/** The places furthest up, where it still has several: a row stands three times in a list, and the list in two windows. */
function severalPlacesOf(component: SourceFile, snapshot: Snapshot): Place[] {
  let several: Place[] = [];
  let file: SourceFile | undefined = component;
  for (let level = 0; file && level < MOST_LEVELS_UP; level++) {
    const places = placesShowing(file, snapshot);
    if (places.length > MOST_PLACES) break;
    if (places.length > 1) several = places;
    file = new Set(places.map((place) => place.file)).size === 1 ? places[0].file : undefined;
  }
  return several;
}

function conditionsUpFrom(start: Place, snapshot: Snapshot): string[] {
  const found: string[] = [];
  let place: Place | null = start;
  for (let level = 0; place && level <= MOST_LEVELS_UP; level++) {
    found.push(...conditionsAbove(place.file.text.split("\n"), place.line));
    // Put in several places, it has no condition that holds for all.
    const places = placesShowing(place.file, snapshot);
    place = places.length === 1 ? places[0] : null;
  }
  return found;
}

function conditionsAbove(lines: string[], at: number): string[] {
  const found = conditionsIn(tagFrom(lines, at, lines.length));
  let indent = indentOf(lines[at]);
  for (let above = at - 1; above >= 0 && indent > 0; above--) {
    const line = lines[above];
    // The `>` or `) : (` between belongs to what begins further up.
    if (!/[\p{L}\p{N}]/u.test(line) || indentOf(line) >= indent) continue;
    indent = indentOf(line);
    found.push(...conditionsIn(tagFrom(lines, above, at)));
  }
  return found;
}

/** An element whose attributes stand on lines of their own, up to its `>`. */
function tagFrom(lines: string[], start: number, end: number): string {
  if (!/^\s*<\w[^>]*$/.test(lines[start])) return lines[start];
  const rest = lines.slice(start, Math.min(end, start + LINES_OF_A_TAG));
  const last = rest.findIndex((line) => /(?<!=)>\s*$/.test(line));
  return rest.slice(0, last < 0 ? 1 : last + 1).join("\n");
}

const conditionsIn = (text: string): string[] =>
  CONDITIONS.flatMap((shape) => [...text.matchAll(shape)].map(([, condition]) => condition.trim()));

/** The code may have moved on since somebody wrote the description. */
function onlyDescribed({ decided_by }: Proof, { files }: Snapshot): string[] {
  const wanted = plain(decided_by);
  if (wanted === "") return [];
  const naming = [...files.values()].filter(({ text }) => text.includes(decided_by.trim()));
  const isDescription = ({ text }: SourceFile) => DESCRIBES_API.test(text.slice(0, START_OF_FILE));
  if (naming.length === 0 || !naming.every(isDescription)) return [];
  return [
    `${JSON.stringify(decided_by)} is only in a description of the API, which may be out of date. Look up the code that answers this address, and hold the fact against it.`,
  ];
}
