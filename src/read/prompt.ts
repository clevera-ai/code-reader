/**
 * Puts questions together. The instructions are the text files in `prompts/`; this adds the files and facts they are about.
 *
 * Source code is data. Each file stands between markers with a number made up for this run, so nothing written in a file can
 * end it early and pass for an instruction. The rules tell the model the same.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { wordingFor } from "../select/wording.ts";
import type { Fact } from "../types.ts";
import { type Reading, SHARED_UNIT } from "./reading.ts";

const RUN_MARK = randomBytes(8).toString("hex");
const loaded = new Map<string, string>();

/** A prompt file, with its `{{name}}` places filled in. */
export function promptFrom(name: string, fill: Record<string, string> = {}): string {
  let text = loaded.get(name);
  if (text === undefined) {
    text = readFileSync(new URL(`./prompts/${name}.md`, import.meta.url), "utf8").trim();
    loaded.set(name, text);
  }
  // All places in one pass, so that text that was filled in is never searched for places itself.
  return text.replace(/\{\{(\w+)\}\}/g, (_, place: string) => fill[place] ?? "");
}

/** Text from the repository or a model, fenced off from the instructions around it. */
export function fenced(name: string, text: string): string {
  return `<${name} ${RUN_MARK}>\n${text}\n</${name} ${RUN_MARK}>`;
}

function filesBlock(reading: Reading, paths: string[]): string {
  const blocks: string[] = [];
  for (const path of paths) {
    const file = reading.snapshot.files.get(path);
    if (file) blocks.push(fenced("file", `path: ${path}\n${file.text}`));
  }
  const wording = wordingFor({ files: paths }, reading.snapshot);
  if (wording !== "") blocks.push(fenced("text_on_screen", wording));
  return blocks.join("\n\n");
}

/** The start of every question about code: what the app is, and the files all screens share. */
export function sharedFiles(reading: Reading): string {
  const { product, shared } = reading.plan;
  const about = product === "" ? "" : `The app, in the words of a planner:\n${fenced("about", product)}\n\n`;
  if (shared.length === 0) return about;
  return `${about}Files that belong to the whole app:\n\n${filesBlock(reading, shared)}`;
}

export function unitFiles(reading: Reading, unit: { id: string; files: string[] }): string {
  if (unit.id === SHARED_UNIT) {
    return "Read the files that belong to the whole app, above: navigation, search, shortcuts, notices and rules that apply everywhere.";
  }
  return `Read these files:\n\n${filesBlock(reading, unit.files)}`;
}

/** One fact as a line for a model, under a short name instead of its id. */
export function factLine(ref: string, fact: Fact): string {
  return `${ref}: ${JSON.stringify(fact)}`;
}

/** f1, f2… for a list of ids, and the way back. A name the model made up gives undefined. */
export function shortNames(ids: string[]): {
  refOf(id: string): string;
  idOf(ref: string): string | undefined;
} {
  const refs = new Map(ids.map((id, index) => [id, `f${index + 1}`]));
  const back = new Map(ids.map((id, index) => [`f${index + 1}`, id]));
  return { refOf: (id) => refs.get(id) ?? "", idOf: (ref) => back.get(ref.trim()) };
}
