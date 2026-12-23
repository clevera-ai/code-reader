/**
 * Two things that a proof easily passes over, seen by our own code: conditions around a control that nobody mentioned, and a
 * description of an API that was taken for the code.
 *
 * Both are only pointed out once. Whether a condition matters to a customer, the reader has to say.
 */
import type { Snapshot, SourceFile } from "../types.ts";
import type { Proof } from "./answers.ts";

/** Files that lay out a screen, where a condition stands around what it hides. */
const SCREEN_FILE = /\.(?:vue|svelte|astro|tsx|jsx|html|erb|haml|twig|hbs|ejs|cshtml|razor|blade\.php)$/i;
/** `v-if="…"`, `{isOwner && (`, `{isOwner ? (`, `@if (…)`, `@can(…)`, `{#if …}`, `{% if … %}`, `<% if … %>` */
const CONDITIONS = [
  /\bv-(?:else-)?(?:if|show)="([^"]+)"/g,
  /\*ngIf="([^"]+)"/g,
  /\{\s*([^{}]+?)\s*(?:&&|\?)\s*\(?\s*$/g,
  /@(?:if|can|canany|feature|elseif)\s*\((.+)\)/g,
  /\{[#:](?:else )?if\s+([^}]+)\}/g,
  /(?:\{%|<%)-?\s*(?:els)?if\s+(.+?)\s*-?%\}?>?/g,
];
const MOST_TOLD = 4;
const LINES_OF_A_TAG = 12;
/** A document that describes an API. */
const DESCRIBES_API = /^\s*\{?\s*["']?(?:openapi|swagger)["']?\s*:/m;
const START_OF_FILE = 400;

const plain = (text: string): string => text.replace(/[\s\\]+/g, "");
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** In words for the reader; empty when nothing was passed over. `files`: those the fact rests on. */
export function passedOver(proof: Proof, files: string[], snapshot: Snapshot): string[] {
  const sources = files.flatMap((path) => snapshot.files.get(path) ?? []);
  return [...unmentionedConditions(proof, sources), ...onlyDescribed(proof, snapshot)];
}

function unmentionedConditions({ met_at, finished_by, needs }: Proof, sources: SourceFile[]): string[] {
  const mentioned = needs.map(({ line }) => plain(line)).join("\n");
  const around = [met_at, finished_by.line].flatMap((quote) => conditionsAround(quote, sources));
  const open = [...new Set(around)].filter((condition) => !mentioned.includes(plain(condition)));
  if (open.length === 0) return [];
  const list = open.slice(0, MOST_TOLD).join(" | ");
  return [
    `What you quoted stands inside these conditions, which "needs" doesn't list: ${list}. Find out what each one means, and give it an entry, "obvious" where it goes without saying.`,
  ];
}

/** The conditions of everything that a line stands in, from the inside out. */
export function conditionsAround(quote: string, sources: SourceFile[]): string[] {
  const [wanted = ""] = quote.split("\n").map(plain).filter(Boolean);
  if (wanted === "") return [];
  for (const { path, text } of sources) {
    if (!SCREEN_FILE.test(path)) continue;
    const lines = text.split("\n");
    const at = lines.findIndex((line) => plain(line).includes(wanted));
    if (at >= 0) return conditionsAbove(lines, at);
  }
  return [];
}

function conditionsAbove(lines: string[], at: number): string[] {
  const found = conditionsIn(lines[at]);
  let indent = indentOf(lines[at]);
  for (let above = at - 1; above >= 0 && indent > 0; above--) {
    const line = lines[above];
    if (line.trim() === "" || indentOf(line) >= indent) continue;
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
