/**
 * Finds the files that hold the text on screen, and the language each is in, from their paths. Apps are written in any
 * language, so nothing here assumes English.
 */

/** Formats that hold nothing but interface text, wherever they lie. */
const ALWAYS_WORDING =
  /\.(?:po|pot|xlf|xliff|strings|xcstrings|resx|resw|arb|nls\.json|nls\.[\w-]+\.json|nopres\.xml)$|\/values(?:-[\w+-]+)?\/[^/]*(?:strings|plurals|donottranslate)[^/]*\.xml$/i;

/** Formats that hold interface text when they lie in a folder for it. */
const SOMETIMES_WORDING = /\.(?:json|json5|ya?ml|php|[cm]?[jt]s|properties|xml|ftl|lang)$/i;
const WORDING_FOLDER =
  /(?:^|\/)(?:lang|langs|languages?|locales?|locale|i18n|l10n|nls|translations?|messages|intl|localizations?|strings)\//i;

/** Java keeps the text beside the code: `messages.properties`, `messages_de.properties`. */
const JAVA_MESSAGES =
  /(?:^|\/)[\w-]*(?:messages|labels|strings|texts|translations?|i18n)[\w-]*\.properties$/i;

export function liesAmongWording(path: string): boolean {
  return WORDING_FOLDER.test(path);
}

export interface WordingFile {
  path: string;
  /** Null for a file without a language in its path; by custom that is the one the app was written in. */
  language: string | null;
  /** The same for all languages of one file, such as `locales/{}/team.json`. */
  family: string;
  /** What the file is called in the code: `team` for `locales/en/team.json`; "" when it is the only one. */
  namespace: string;
  /** The format is used for interface text only, so its content needs no second look. */
  isCertain: boolean;
}

const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

/** True for `de`, `pt-BR`, `zh_Hans` and Android's `pt-rBR`; false for words such as `ui` or `api`. */
export function isLanguage(word: string): boolean {
  if (!looksLikeLanguage(word)) return false;
  const code = word.replaceAll("_", "-").replace(/-r([A-Z]{2})$/, "-$1");
  try {
    // Many short words are the code of some rare language: `src`, `new`, `bin`. Of the codes with three letters only those
    // count that computers have formats for, such as `fil` and `kab`.
    if (/^src$/i.test(code)) return false;
    if (/^[a-z]{3}\b/i.test(code)) return Intl.DateTimeFormat.supportedLocalesOf(code).length > 0;
    return LANGUAGE_NAMES.of(code) !== undefined;
  } catch {
    // Not written like a language at all.
    return false;
  }
}

/** Written like a language. Enough for a file that lies among translations; see `source-wording.ts`. */
export function looksLikeLanguage(word: string): boolean {
  return /^[a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,8}){0,2}$/.test(word);
}

/** Null when the path can't be a file with interface text. Whether it is one also depends on its content and neighbours. */
export function asWordingFile(path: string, isLanguageWord = isLanguage): WordingFile | null {
  const always = ALWAYS_WORDING.test(path) || JAVA_MESSAGES.test(path);
  const inFolder = SOMETIMES_WORDING.test(path) && WORDING_FOLDER.test(path);
  if (!always && !inFolder && !isNamedAfterLanguage(path)) return null;
  const found = languageInFolder(path, isLanguageWord) ?? languageInName(path, isLanguageWord);
  if (found) return { path, isCertain: always, ...found };
  // A code or settings file without a language is most likely the code that loads the texts.
  if (!always && !/\.json$/i.test(path)) return null;
  return { path, language: null, family: path, namespace: stemOf(path), isCertain: always };
}

function stemOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.slice(0, name.indexOf(".") < 0 ? undefined : name.indexOf("."));
}

/** `de.json`, `de-AT.yml` */
function isNamedAfterLanguage(path: string): boolean {
  return /\.(?:json|ya?ml|php|[jt]s)$/i.test(path) && isLanguage(stemOf(path)) && stemOf(path).length !== 3;
}

type Found = Omit<WordingFile, "path" | "isCertain">;

/** `locales/de/team.json`, `values-de/strings.xml`, `de.lproj/Localizable.strings`, `locale/de/LC_MESSAGES/django.po` */
function languageInFolder(path: string, isLanguageWord: (word: string) => boolean): Found | null {
  const folders = path.split("/").slice(0, -1);
  const fileName = path.slice(path.lastIndexOf("/") + 1);
  let isInWordingFolder = false;
  for (const [index, folder] of folders.entries()) {
    const isAndroid = folder.startsWith("values-");
    const isApple = folder.endsWith(".lproj");
    const word = folder
      .replace(/^values-(?:b\+)?/, "")
      .replace(/\.lproj$/, "")
      .replaceAll("+", "-");
    if (isApple || ((isAndroid || isInWordingFolder) && isLanguageWord(word))) {
      const inner = [...folders.slice(index + 1), fileName].join("/");
      return {
        // Apple's own names for "the one the app was made in" and "all languages in one file".
        language: word === "Base" || word === "mul" ? null : word,
        // Android's files without a language are in `values/`, so its families get that name.
        family: [...folders.slice(0, index), isAndroid ? "values" : "{}", inner].join("/"),
        namespace: inner
          .replace(/\.[^/]*$/, "")
          .replace("LC_MESSAGES/", "")
          .replaceAll("/", "."),
      };
    }
    if (WORDING_FOLDER.test(`${folder}/`)) isInWordingFolder = true;
  }
  return null;
}

/** `de.json`, `devise.de.yml`, `app_de.arb`, `messages_pt_BR.properties`, `Strings.zh-Hans.resx` */
function languageInName(path: string, isLanguageWord: (word: string) => boolean): Found | null {
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const name = path.slice(folder.length);
  const stem = name.slice(0, name.lastIndexOf("."));
  if (isLanguageWord(stem))
    return { language: stem, family: `${folder}{}${name.slice(stem.length)}`, namespace: "" };
  const ending = /[._-]([a-z]{2,3}(?:[-_][A-Za-z]{2,4}){0,2})$/.exec(stem);
  // The longest ending that is a language wins, so that `messages_pt_BR` gives `pt_BR` and not `BR`.
  if (!ending || !isLanguageWord(ending[1]!)) return null;
  const base = stem.slice(0, ending.index);
  return { language: ending[1]!, family: `${folder}${base}${name.slice(stem.length)}`, namespace: base };
}
