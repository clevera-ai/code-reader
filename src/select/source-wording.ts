/**
 * Takes the text on screen out of the translation files, in the language the app was written in. Translations into other
 * languages say the same again, so they are left out.
 */
import type { LeftOutReason, Wording } from "../types.ts";
import {
  asWordingFile,
  isLanguage,
  liesAmongWording,
  looksLikeLanguage,
  type WordingFile,
} from "./wording-files.ts";
import { declaredLanguage, parseWording, type Texts } from "./wording-formats.ts";

/** A translation file is mostly text. Code that only loads or lists languages is not. */
const SMALLEST_SHARE_OF_TEXT = 0.25;
/** A language counts as complete when it has nearly as many texts as the fullest one. */
const NEARLY_ALL = 0.9;

/** Settings that name the language an app starts in, in the frameworks that have one. */
const STARTING_LANGUAGE =
  /\b(?:fallbackLng|fallbackLocale|defaultLocale|default_locale|fallback_locale|defaultLanguage|sourceLocale|sourceLanguage|LANGUAGE_CODE)["']?\s{0,4}(?:=>|[:=])\s{0,4}(?:env\([^,\n]{1,40},\s{0,4})?[:"'[]{0,2}([a-z]{2}(?:[-_][A-Za-z]{2,4})?)\b/;

interface Candidate extends WordingFile {
  texts: Texts;
  declared: string | null;
}

export interface TakenWording {
  wording: Wording[];
  /** Every file that is interface text, with what became of it. */
  taken: Map<string, LeftOutReason>;
}

export function takeWording(files: Map<string, string>, appOf: (path: string) => string): TakenWording {
  const found: Candidate[] = [];
  for (const [path, text] of files) {
    const candidate = asCandidate(path, text);
    if (candidate) found.push(candidate);
  }
  joinRareLanguages(found);

  const taken = new Map<string, LeftOutReason>();
  const wording: Wording[] = [];
  const hints = found.length > 0 ? startingLanguages(files, appOf) : new Map<string, string>();
  for (const [app, candidates] of groupBy(found.filter(isAmongLanguages(found)), (file) =>
    appOf(file.path),
  )) {
    const hint = hints.get(app) ?? hints.get("") ?? null;
    const source = sourceLanguage(candidates, hint);
    const chosen = new Set<Candidate>();
    for (const family of groupBy(candidates, (file) => file.family).values())
      chosen.add(pick(family, source, hint));
    for (const file of candidates) {
      taken.set(file.path, chosen.has(file) ? "interface text" : "other language");
    }
    wording.push(asWording(app, [...chosen], source));
  }
  return { wording, taken };
}

/** Outside a folder for translations, `ee.json` is a language only when other languages lie beside it. */
function isAmongLanguages(all: Candidate[]): (file: Candidate) => boolean {
  const sizes = new Map<string, number>();
  for (const { family } of all) sizes.set(family, (sizes.get(family) ?? 0) + 1);
  return (file) => file.isCertain || liesAmongWording(file.path) || sizes.get(file.family)! > 1;
}

function asCandidate(path: string, text: string): Candidate | null {
  const file = asWordingFile(path);
  if (!file) return null;
  const texts = parseWording(path, text);
  if (!texts || texts.size === 0) return null;
  if (!file.isCertain && !isMostlyText(texts, text.length)) return null;
  // Without a language in its path, a JSON file must hold sentences, not only names and addresses.
  if (!file.isCertain && file.language === null && !holdsSentences(texts)) return null;
  return { ...file, texts, declared: declaredLanguage(path, text) };
}

function isMostlyText(texts: Texts, fileLength: number): boolean {
  let length = 0;
  for (const value of texts.values()) length += value.length;
  return length >= fileLength * SMALLEST_SHARE_OF_TEXT;
}

function holdsSentences(texts: Texts): boolean {
  let sentences = 0;
  for (const value of texts.values()) {
    if (/\S\s+\S|[^\p{ASCII}]/u.test(value)) sentences++;
  }
  return sentences * 3 >= texts.size;
}

function groupBy<Item>(items: Item[], keyOf: (item: Item) => string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

/** What the app's own settings say, per app. */
function startingLanguages(files: Map<string, string>, appOf: (path: string) => string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [path, text] of files) {
    const language = STARTING_LANGUAGE.exec(text)?.[1];
    if (language && !found.has(appOf(path))) found.set(appOf(path), language);
  }
  return found;
}

/**
 * The language the app was written in; null for files without a language in their path. In this order: what a file says of
 * itself, files without a language, the app's settings, and last the language with the most texts.
 */
function sourceLanguage(candidates: Candidate[], startingLanguage: string | null): string | null {
  const declared = candidates.find((file) => file.declared)?.declared;
  if (declared && candidates.some((file) => file.language === declared)) return declared;

  const counts = new Map<string | null, number>();
  for (const file of candidates)
    counts.set(file.language, (counts.get(file.language) ?? 0) + file.texts.size);
  const most = Math.max(...counts.values());
  const complete = [...counts]
    .filter(([, count]) => count >= most * NEARLY_ALL)
    .map(([language]) => language);
  if (complete.includes(null)) return null;
  const sameAsSettings = complete.find(
    (language) => language!.replace("_", "-") === startingLanguage?.replace("_", "-"),
  );
  if (sameAsSettings) return sameAsSettings;
  // Equally complete languages: apps are written in English more often than in any other language.
  const english = complete
    .filter((language) => /^en\b|^en_/i.test(language!))
    .sort((a, b) => a!.length - b!.length);
  if (english.length > 0) return english[0]!;
  return complete.sort((a, b) => counts.get(b)! - counts.get(a)! || (a! < b! ? -1 : 1))[0]!;
}

/** A family without a file in the app's language gets the best one it has. */
function pick(family: Candidate[], source: string | null, startingLanguage: string | null): Candidate {
  const own = family.find((file) => file.language === source);
  if (own) return own;
  const best = sourceLanguage(family, startingLanguage);
  return family.find((file) => file.language === best)!;
}

/** `locales/szl.json` between twenty known languages is one more language, even when nobody here has heard of it. */
function joinRareLanguages(candidates: Candidate[]): void {
  const languages = new Map<string, number>();
  for (const { family, language } of candidates) {
    if (language) languages.set(family, (languages.get(family) ?? 0) + 1);
  }
  for (const file of candidates) {
    const guess = file.language === null ? asWordingFile(file.path, looksLikeLanguage) : null;
    if (guess?.language && (languages.get(guess.family) ?? 0) >= 3) Object.assign(file, guess);
  }
}

function asWording(root: string, files: Candidate[], source: string | null): Wording {
  const texts: Texts = new Map();
  const conflicting = new Set<string>();
  const namespaces = new Set<string>();
  for (const file of files) {
    if (file.namespace) namespaces.add(file.namespace);
    for (const [key, value] of withoutLanguageLevel(file.texts, source)) {
      if (file.namespace) texts.set(`${file.namespace}.${key}`, value);
      const other = texts.get(key);
      if (other !== undefined && other !== value) conflicting.add(key);
      else texts.set(key, value);
    }
  }
  // Two files give this key a different text. Without the file's name nobody can say which one is on screen.
  for (const key of conflicting) texts.delete(key);
  return { root, texts, namespaces: [...namespaces] };
}

/** Rails and some others put the language above all keys, `en.invite.title`; the code asks for `invite.title`. */
function withoutLanguageLevel(texts: Texts, source: string | null): Texts {
  const levels = new Set<string>();
  for (const key of texts.keys()) {
    levels.add(key.slice(0, Math.max(key.indexOf("."), 0)));
    if (levels.size > 80) return texts;
  }
  if (![...levels].every(isLanguageLevel)) return texts;
  const wanted = [source, "en", ...levels].find((level) => level && levels.has(level))!;
  const result: Texts = new Map();
  for (const [key, value] of texts) {
    if (key.startsWith(`${wanted}.`)) result.set(key.slice(wanted.length + 1), value);
  }
  return result;
}

function isLanguageLevel(level: string): boolean {
  return level !== "" && isLanguage(level);
}
