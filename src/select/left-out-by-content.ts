/**
 * Files left out because of what is in them. Used after `left-out.ts`, for files whose name says nothing.
 */
import type { LeftOutReason } from "../types.ts";
import { languageOf } from "./languages.ts";

/** Tools say so at the top of what they write. */
const GENERATED_NOTICE =
  /@generated\b|do not (?:edit|modify)[^\n]{0,40}(?:manually|by hand|this file|generated)|<auto-?generated|(?:code|file|automatically|auto-?|was) ?generated (?:by|from|file|code)|generated code.{0,20}do not|DO NOT EDIT/i;
const NOTICE_WITHIN_CHARACTERS = 1200;

/** The first lines of a browser library someone copied in, such as `/*! jQuery v3.7.1`. */
const LIBRARY_BANNER = /^\s*\/\*[!*][^/]{0,400}?\bv?\d+\.\d+\.\d+\b/;

/** No person writes lines this long; bundlers and minifiers do. */
const LONGEST_AVERAGE_LINE = 400;
const MINIFIED_FROM_CHARACTERS = 5_000;

/** Settings are short. Longer files of this kind are sample data, exports or lists of icons. */
const LONGEST_SETTINGS_FILE = 80_000;

/** An unknown file made of rows with the same number of separators is a table: possibly customer data. */
const ROWS_TO_COMPARE = 40;
const FEWEST_ROWS = 8;

export function leftOutByContent(path: string, text: string): LeftOutReason | null {
  const language = languageOf(path);
  const beginning = text.slice(0, NOTICE_WITHIN_CHARACTERS);
  if (language?.kind !== "settings" && GENERATED_NOTICE.test(beginning)) return "generated";
  if (language?.name === "JavaScript" && LIBRARY_BANNER.test(beginning)) return "dependency";
  if (looksMinified(text)) return language?.kind === "settings" ? "data file" : "generated";
  if (language?.kind === "settings" && text.length > LONGEST_SETTINGS_FILE) return "data file";
  if (language === null && isTable(text)) return "data file";
  if (text.startsWith("version https://git-lfs.github.com/")) return "binary";
  return null;
}

function looksMinified(text: string): boolean {
  if (text.length < MINIFIED_FROM_CHARACTERS) return false;
  return text.length / countLines(text) > LONGEST_AVERAGE_LINE;
}

function countLines(text: string): number {
  let lines = 1;
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) lines++;
  return lines;
}

function isTable(text: string): boolean {
  const rows = text
    .slice(0, 20_000)
    .split("\n", ROWS_TO_COMPARE)
    .filter((row) => row.trim() !== "");
  if (rows.length < FEWEST_ROWS) return false;
  for (const separator of [",", ";", "\t", "|"]) {
    const counts = rows.map((row) => row.split(separator).length - 1);
    if (counts[0]! >= 2 && counts.every((count) => count === counts[0])) return true;
  }
  return false;
}

/** Text of a file, or null when it is not text. Windows tools also write UTF-16, which looks binary at first sight. */
export function textOf(bytes: Buffer): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString("utf16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    const evenLength = bytes.length - (bytes.length % 2);
    return Buffer.from(bytes.subarray(2, evenLength)).swap16().toString("utf16le");
  }
  if (bytes.subarray(0, 8000).includes(0)) return null;
  const text = bytes.toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
