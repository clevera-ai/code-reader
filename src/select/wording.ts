/**
 * The on-screen text that a group of files uses. Code says `t("invite.title")`; the person writing facts needs "Invite a
 * teammate". Each app of a monorepo has its own texts, so the closest ones are asked first.
 */
import type { Snapshot, SourceFile, Wording } from "../types.ts";

/** Texts in quotes, and also what lies between two of them: a stray apostrophe can't hide a key that way. */
const QUOTED = /(.?)["'`](?=([^"'`\n\\]{1,200})["'`]\s{0,2}(.?))/g;

/** A key in quotes where a function or a template gets it: `t("save")`, `localizer["Save"]`, `{{ 'save' | translate }}`. */
const BEFORE_KEY = /[([=]/;
const AFTER_KEY = /\|/;

/** Text files of phones and .NET make the key a name: `R.string.save`, `@string/save`, `Strings.Save`, `l10n.save`. */
const NAME_AFTER_DOT = /([A-Za-z_]\w{0,60})(?:\([^()\n]{0,40}\))?[!?]{0,2}[./]([A-Za-z]\w{1,120})/g;
const HOLDS_TEXTS =
  /string|plurals|resource|l10n|locali[sz]|i18n|text|messages?|translat|^(?:S|SR|LL|loc|t|m|tr)$/i;

/** Rails: `t(".title")` in `app/views/invites/new.html.erb` means `invites.new.title`; `t(:save)` uses a symbol. */
const SHORT_RAILS_KEY = /\bt\(?\s?["']\.([\w.]+)["']/g;
const RAILS_SYMBOL = /\bt\(\s?:(\w+)/g;

/** A key put together while the app runs: `t("plan." + name)` or `` t(`plan.${name}`) ``. All keys that fit are given. */
const KEY_BEGINNING = /["'`]([A-Za-z][\w-]*(?:[.:][\w-]+)*[.:])(?:\$\{|#\{|["'`]\s{0,2}[+.])/g;
const MOST_KEYS_FOR_A_BEGINNING = 60;

/** Libraries add these to a key for one and for many. */
const PLURAL_ENDINGS = ["_one", "_other", ".one", ".other", "_plural"];

/** One `key = text` a line; empty when the files use none. */
export function wordingFor(unit: { files: string[] }, snapshot: Snapshot): string {
  const lines = new Set<string>();
  for (const path of unit.files) {
    const file = snapshot.files.get(path);
    if (!file) continue;
    const sources = closestFirst(snapshot.wording, path);
    if (sources.length === 0) return "";
    for (const line of linesFor(file, sources)) lines.add(line);
  }
  return [...lines].join("\n");
}

/** The app the file is in, the ones around it, then the others. */
function closestFirst(wording: Wording[], path: string): Wording[] {
  const around = wording.filter((source) => path.startsWith(source.root));
  around.sort((a, b) => b.root.length - a.root.length);
  return [...around, ...wording.filter((source) => !path.startsWith(source.root))];
}

function linesFor(file: SourceFile, sources: Wording[]): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  const quoted = new Set([...file.text.matchAll(QUOTED)].map((match) => match[2]!));
  const add = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const line = lineFor(key, quoted, sources, file.path);
    if (line) lines.push(line);
  };
  for (const match of file.text.matchAll(QUOTED)) {
    const key = match[2]!;
    // A single word such as "name" is a key only where a function or a template takes it.
    if (/[._:\- ]/.test(key) || BEFORE_KEY.test(match[1]!) || AFTER_KEY.test(match[3]!)) add(key);
  }
  for (const match of file.text.matchAll(NAME_AFTER_DOT)) {
    if (HOLDS_TEXTS.test(match[1]!)) add(match[2]!);
  }
  for (const match of file.text.matchAll(SHORT_RAILS_KEY)) add(`${railsScope(file.path)}.${match[1]!}`);
  for (const match of file.text.matchAll(RAILS_SYMBOL)) add(match[1]!);
  for (const match of file.text.matchAll(KEY_BEGINNING)) {
    for (const key of keysBeginningWith(match[1]!, sources)) add(key);
  }
  return lines;
}

function railsScope(path: string): string {
  const inside = path.replace(/^.*?app\/(?:views|controllers|components)\//, "").replace(/\.[^/]*$/, "");
  return inside.replace(/(^|\/)_/g, "$1").replaceAll("/", ".");
}

function lineFor(key: string, quoted: Set<string>, sources: Wording[], path: string): string | null {
  for (const source of sources) {
    const text = textFor(key.replace(":", "."), quoted, source);
    if (text === undefined || text === key) continue;
    const isOwn = path.startsWith(source.root);
    // Text of another app may be used here, as shared components do; the reader should know where it comes from.
    return isOwn ? `${key} = ${text}` : `${key} = ${text} (text of ${source.root})`;
  }
  return null;
}

function textFor(key: string, quoted: Set<string>, source: Wording): string | undefined {
  for (const variant of [key, ...PLURAL_ENDINGS.map((ending) => key + ending)]) {
    const text = source.texts.get(variant);
    if (text !== undefined) return text;
  }
  // The file names the text file it uses, as in `useTranslation("team")`.
  const namespace = source.namespaces.find((name) => quoted.has(name) && source.texts.has(`${name}.${key}`));
  return namespace && source.texts.get(`${namespace}.${key}`);
}

const SORTED_KEYS = new WeakMap<Wording, string[]>();

function keysBeginningWith(beginning: string, sources: Wording[]): string[] {
  for (const source of sources) {
    const keys = sortedKeys(source);
    const start = firstAtLeast(keys, beginning);
    let end = start;
    while (end < keys.length && end - start < MOST_KEYS_FOR_A_BEGINNING && keys[end]!.startsWith(beginning))
      end++;
    if (end > start) return keys.slice(start, end);
  }
  return [];
}

function sortedKeys(source: Wording): string[] {
  let keys = SORTED_KEYS.get(source);
  if (!keys) {
    keys = [...source.texts.keys()].sort();
    SORTED_KEYS.set(source, keys);
  }
  return keys;
}

/** Position of the first key that is not before `wanted`, by halving the sorted list. */
function firstAtLeast(keys: string[], wanted: string): number {
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (keys[middle]! < wanted) low = middle + 1;
    else high = middle;
  }
  return low;
}
