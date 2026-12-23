/**
 * The on-screen text that a group of files uses. Code says `t("invite.title")`; the person writing facts needs "Invite a
 * teammate". Each app of a monorepo has its own texts, so the closest ones are asked first.
 */
import type { Snapshot, SourceFile, Wording } from "../types.ts";
import { addTo } from "./lists.ts";

/** Texts in quotes, and also what lies between two of them: a stray apostrophe can't hide a key that way. */
const QUOTED = /["'`](?=([^"'`\n\\]{1,200})["'`])/g;

/**
 * A single word such as "save" is a key only where a translating function, filter or attribute takes it: `t("save")`,
 * `localizer["Save"]`, `{{ 'save' | translate }}`, `i18nKey="save"`.
 */
const WORD_FOR_TRANSLATOR =
  /(?:\b(?:t|tc|te|tr|Tr|trans|translate\w*|T|L|_|__|\w*gettext|getString|getText|\w*[lL]ocali[sz]\w*|i18n\w*)\s?[([]\s?|\b(?:data-)?i18n\w*=)["'`]([\w-]{1,100})["'`]/g;
const WORD_FOR_FILTER = /["'`]([\w-]{1,100})["'`]\s?\|\s?(?:i18n|t|trans|translate|transloco|localize)\b/g;

/**
 * Phones, .NET and some libraries make the key a name: `R.string.save`, `@string/save`, `Strings.Save`, `l10n.save`,
 * `t.team.invite`.
 */
const NAME_AFTER_DOT =
  /([A-Za-z_]\w{0,60})(?:\([^()\n]{0,40}\))?[!?]{0,2}(?=[./]([A-Za-z]\w{1,120}(?:\.\w{1,80}){0,6}))/g;
const HOLDS_TEXTS =
  /string|plurals|resource|l10n|locali[sz]|i18n|text|messages?|translat|^(?:S|SR|LL|loc|t|m|tr)$/i;

/** Rails: `t(".title")` in `app/views/invites/new.html.erb` means `invites.new.title`; `t(:save)` uses a symbol. */
const SHORT_RAILS_KEY = /\bt\(?\s?["']\.([\w.]+)["']/g;
const RAILS_SYMBOL = /\bt\(\s?:(\w+)/g;

/** Java templates: `th:text="#{welcome}"`. */
const JAVA_MESSAGE = /#\{([\w.-]{1,120})/g;

/** A key put together while the app runs: `t("plan." + name)` or `` t(`plan.${name}`) ``. All keys that fit are given. */
const KEY_BEGINNING = /["'`]([A-Za-z][\w-]*(?:[.:][\w-]+)*[.:])(?:\$\{|#\{|["'`]\s{0,2}[+.])/g;
const MOST_KEYS_FOR_A_BEGINNING = 60;

/** Libraries add these to a key for one and for many. */
const PLURAL_ENDINGS = ["_one", "_other", ".one", ".other", "_plural"];

/** One `key = text` a line; empty when the files use none. */
export function wordingFor(unit: { files: string[] }, snapshot: Snapshot): string {
  if (snapshot.wording.length === 0) return "";
  const texts = textsByKey(snapshot.wording);
  const lines = new Set<string>();
  for (const path of unit.files) {
    const file = snapshot.files.get(path);
    if (!file) continue;
    for (const key of keysIn(file, texts)) {
      const line = lineFor(key, file.path, texts);
      if (line) lines.add(line);
    }
  }
  return [...lines].join("\n");
}

/** The texts of all apps together, so that a key is looked up once and not once for each app. */
interface TextsByKey {
  sources: Map<string, Wording[]>;
  sortedKeys: string[];
  namespaces: Set<string>;
}

const KNOWN = new WeakMap<Wording[], TextsByKey>();

function textsByKey(wording: Wording[]): TextsByKey {
  const known = KNOWN.get(wording);
  if (known) return known;
  const sources = new Map<string, Wording[]>();
  for (const source of wording) {
    for (const key of source.texts.keys()) addTo(sources, key, source);
  }
  const texts = {
    sources,
    sortedKeys: [...sources.keys()].sort(),
    namespaces: new Set(wording.flatMap((source) => source.namespaces)),
  };
  KNOWN.set(wording, texts);
  return texts;
}

/** Everything in a file that can be a key. Most of it is not; the texts themselves settle that. */
function keysIn(file: SourceFile, texts: TextsByKey): Set<string> {
  const keys = new Set<string>();
  const namespaces = new Set<string>();
  for (const [, key] of file.text.matchAll(QUOTED)) {
    if (texts.namespaces.has(key!)) namespaces.add(key!);
    if (/[._:\- ]/.test(key!)) keys.add(key!);
  }
  for (const [, key] of file.text.matchAll(WORD_FOR_TRANSLATOR)) keys.add(key!);
  for (const [, key] of file.text.matchAll(WORD_FOR_FILTER)) keys.add(key!);
  for (const [, owner, names] of file.text.matchAll(NAME_AFTER_DOT)) {
    if (!HOLDS_TEXTS.test(owner!)) continue;
    // `t.team.invite.length` holds the key `team.invite`, so shorter pieces are tried as well.
    for (let key = names!; key !== ""; key = key.slice(0, Math.max(key.lastIndexOf("."), 0))) keys.add(key);
  }
  for (const match of file.text.matchAll(SHORT_RAILS_KEY)) keys.add(`${railsScope(file.path)}.${match[1]!}`);
  for (const match of file.text.matchAll(RAILS_SYMBOL)) keys.add(match[1]!);
  for (const match of file.text.matchAll(JAVA_MESSAGE)) keys.add(match[1]!);
  for (const match of file.text.matchAll(KEY_BEGINNING)) {
    for (const key of keysBeginningWith(match[1]!, texts.sortedKeys)) keys.add(key);
  }
  // The file names the text file it uses, as in `useTranslation("team")`.
  for (const namespace of namespaces) {
    for (const key of [...keys])
      if (texts.sources.has(`${namespace}.${key}`)) keys.add(`${namespace}.${key}`);
  }
  return keys;
}

function railsScope(path: string): string {
  const inside = path.replace(/^.*?app\/(?:views|controllers|components)\//, "").replace(/\.[^/]*$/, "");
  return inside.replace(/(^|\/)_/g, "$1").replaceAll("/", ".");
}

function lineFor(key: string, path: string, texts: TextsByKey): string | null {
  const plain = key.replace(":", ".");
  const variant = ["", ...PLURAL_ENDINGS]
    .map((ending) => plain + ending)
    .find((name) => texts.sources.has(name));
  if (variant === undefined) return null;
  const sources = texts.sources.get(variant)!;
  const source = closestSource(sources, path);
  const text = source.texts.get(variant)!;
  if (text === key) return null;
  // Apps can give one key different texts. Outside of both, the reader should know which app this one is from.
  const isClear = path.startsWith(source.root) || sources.every((other) => other.texts.get(variant) === text);
  return isClear ? `${key} = ${text}` : `${key} = ${text} (in ${source.root})`;
}

/** The app the file is in, or the closest one around it; if none of these has the key, any other. */
function closestSource(sources: Wording[], path: string): Wording {
  let closest: Wording | null = null;
  for (const source of sources) {
    if (path.startsWith(source.root) && source.root.length >= (closest?.root.length ?? 0)) closest = source;
  }
  return closest ?? sources[0]!;
}

function keysBeginningWith(beginning: string, sortedKeys: string[]): string[] {
  const start = firstAtLeast(sortedKeys, beginning);
  let end = start;
  while (end - start < MOST_KEYS_FOR_A_BEGINNING && sortedKeys[end]?.startsWith(beginning)) end++;
  return sortedKeys.slice(start, end);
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
