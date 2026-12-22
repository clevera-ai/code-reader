/**
 * Reads the files in which apps keep the text on their screens: one function per format, all with the same result, a list of
 * keys with their text. The files are only read as text; nothing in them is run.
 */

export type Texts = Map<string, string>;

/** Null when the format is not one we know. */
export function parseWording(path: string, text: string): Texts | null {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (extension === "json" || extension === "arb") return fromJson(text);
  if (extension === "xcstrings") return fromStringCatalog(text);
  if (/^(?:php|[cm]?[jt]s|json5)$/.test(extension)) return fromCode(text);
  if (extension === "yml" || extension === "yaml") return fromYaml(text);
  if (extension === "po" || extension === "pot") return fromGettext(text);
  if (extension === "strings") return fromAppleStrings(text);
  if (/^(?:properties|ini|ftl|lang)$/.test(extension)) return fromProperties(text);
  if (/^(?:xml|resx|resw|xlf|xliff|stringsdict|ts)$/.test(extension)) return fromXml(text);
  return null;
}

/** The language a file says it was written in; only a few formats do. */
export function declaredLanguage(path: string, text: string): string | null {
  if (path.endsWith(".xcstrings")) return /"sourceLanguage"\s*:\s*"([\w-]+)"/.exec(text)?.[1] ?? null;
  if (/\.xli?ff?$/.test(path)) return /\b(?:source-language|srcLang)="([\w-]+)"/.exec(text)?.[1] ?? null;
  return null;
}

function flatten(value: unknown, prefix: string, texts: Texts): Texts {
  if (typeof value !== "object" || value === null) return texts;
  for (const [key, child] of Object.entries(value)) {
    // `@name` holds notes for translators in Flutter's files.
    if (key.startsWith("@")) continue;
    if (typeof child === "string") texts.set(prefix + key, child);
    else flatten(child, `${prefix}${key}.`, texts);
  }
  return texts;
}

function fromJson(text: string): Texts | null {
  try {
    const content: unknown = JSON.parse(text);
    return fromBrowserExtension(content) ?? flatten(content, "", new Map());
  } catch {
    // Some tools allow comments or a comma at the end; the reader for code copes with both.
    return fromCode(text);
  }
}

/** Browser extensions wrap each text: `{ "save": { "message": "Save", "description": "…" } }`. */
function fromBrowserExtension(content: unknown): Texts | null {
  if (typeof content !== "object" || content === null) return null;
  const texts: Texts = new Map();
  for (const [key, entry] of Object.entries(content)) {
    if (typeof entry?.message !== "string") return null;
    texts.set(key, entry.message);
  }
  return texts;
}

/** Apple's catalog: the key is often the English text itself. */
function fromStringCatalog(text: string): Texts | null {
  let catalog;
  try {
    catalog = JSON.parse(text) as { sourceLanguage?: string; strings?: Record<string, CatalogEntry> };
  } catch {
    // Damaged: reported as a file that could not be read.
    return null;
  }
  const texts: Texts = new Map();
  for (const [key, entry] of Object.entries(catalog.strings ?? {})) {
    const own = entry.localizations?.[catalog.sourceLanguage ?? "en"]?.stringUnit?.value;
    if (key !== "") texts.set(key, own ?? key);
  }
  return texts;
}

interface CatalogEntry {
  localizations?: Record<string, { stringUnit?: { value?: string } }>;
}

/** The parts of a list in JavaScript or PHP: comments, texts in quotes, arrows, brackets, names. */
const CODE_PART =
  /\/\*(?:[^*]|\*(?!\/))*(?:\*\/|$)|\/\/[^\n]*|'((?:[^'\\]|\\[^])*)'|"((?:[^"\\]|\\[^])*)"|`((?:[^`\\]|\\[^])*)`|=>|[{}[\]():,;]|[\w$]+|\S/g;

/** Nested lists in a code file: `{ invite: { title: "…" } }` or `['invite' => ['title' => '…']]`. */
function fromCode(text: string): Texts {
  const texts: Texts = new Map();
  const outerKeys: string[] = [];
  let key: string | null = null;
  let last: string | null = null;
  for (const part of text.matchAll(CODE_PART)) {
    const sign = part[0];
    const quoted = part[1] ?? part[2] ?? part[3];
    if (sign === ":" || sign === "=>") {
      key = last;
      last = null;
    } else if (/^[{[(]$/.test(sign)) {
      outerKeys.push(key ?? "");
      key = null;
    } else if (/^[}\])]$/.test(sign)) {
      outerKeys.pop();
      key = null;
    } else if (sign === "," || sign === ";") {
      key = null;
      last = null;
    } else if (quoted !== undefined) {
      last = unescapeText(quoted);
      if (key !== null) addText(texts, [...outerKeys, key].filter(Boolean).join("."), last);
    } else if (/^[\w$]+$/.test(sign)) last = sign;
  }
  return texts;
}

/** A long text can be written as `"one " + "two"`, so later pieces are added to the first. */
function addText(texts: Texts, key: string, piece: string): void {
  texts.set(key, (texts.get(key) ?? "") + piece);
}

function unescapeText(text: string): string {
  return text
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\[nrt]/g, " ")
    .replace(/\\([^])/g, "$1");
}

/** The part of YAML that translation files use: nested keys, and texts on one line or in a block below their key. */
function fromYaml(text: string): Texts {
  const texts: Texts = new Map();
  const levels: { indent: number; key: string }[] = [];
  let block: { indent: number; key: string } | null = null;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const indent = line.length - line.trimStart().length;
    if (block && indent > block.indent) {
      texts.set(block.key, `${texts.get(block.key) ?? ""} ${line.trim()}`.trim());
      continue;
    }
    block = null;
    const entry = /^\s*(?:"([^"]+)"|'([^']+)'|([^\s#'"-][^:#]*)):(?:\s+(.*))?$/.exec(line);
    if (!entry) continue;
    while (levels.length > 0 && levels.at(-1)!.indent >= indent) levels.pop();
    levels.push({ indent, key: (entry[1] ?? entry[2] ?? entry[3])!.trim() });
    const key = levels.map((level) => level.key).join(".");
    const value = (entry[4] ?? "").trim();
    if (/^[|>][+-]?\d?$/.test(value)) block = { indent, key };
    else if (value !== "" && !/^[&*#]/.test(value)) texts.set(key, plainYaml(value));
  }
  return texts;
}

function plainYaml(value: string): string {
  const quoted = /^(["'])(.*)\1\s*(?:#.*)?$/.exec(value);
  if (!quoted) return value.replace(/\s+#.*$/, "");
  return quoted[1] === '"' ? unescapeText(quoted[2]!) : quoted[2]!.replaceAll("''", "'");
}

/** Gettext: `msgid "key"` followed by `msgstr "text"`, each possibly over several lines. */
function fromGettext(text: string): Texts {
  const texts: Texts = new Map();
  let id = "";
  let value = "";
  let target: "id" | "value" | "other" = "other";
  const finish = () => {
    if (id !== "") texts.set(id, value || id);
    id = "";
    value = "";
  };
  for (const line of text.split("\n")) {
    const entry = /^(msgid|msgstr|msgctxt|msgid_plural)?(?:\[(\d+)\])?\s*"(.*)"\s*$/.exec(line);
    if (!entry) continue;
    if (entry[1] === "msgid") finish();
    if (entry[1] === "msgid") target = "id";
    else if (entry[1] === "msgstr") target = (entry[2] ?? "0") === "0" ? "value" : "other";
    else if (entry[1]) target = "other";
    if (target === "id") id += unescapeText(entry[3]!);
    if (target === "value") value += unescapeText(entry[3]!);
  }
  finish();
  return texts;
}

/** Apple: `"key" = "text";` */
function fromAppleStrings(text: string): Texts {
  const texts: Texts = new Map();
  for (const entry of text.matchAll(
    /"((?:[^"\\\n]|\\.)+)"\s{0,20}=\s{0,20}"((?:[^"\\]|\\[^])*)"\s{0,20};/g,
  )) {
    texts.set(unescapeText(entry[1]!), unescapeText(entry[2]!));
  }
  return texts;
}

/** Java and Fluent: `key = text`; a backslash at the end of a line continues it. */
function fromProperties(text: string): Texts {
  const texts: Texts = new Map();
  for (const line of text.replace(/\\\r?\n[ \t]*/g, "").split("\n")) {
    const entry = /^\s*([^\s#!=:;[][^=:\s]*)\s*[=:]\s*(.+)$/.exec(line);
    if (entry) texts.set(entry[1]!, unescapeText(entry[2]!.trim()));
  }
  return texts;
}

/** Element and attribute that hold the key, and the element inside with the text ("" when the text is directly inside). */
const XML_ENTRIES: [element: string, keyAttribute: string, inner: string][] = [
  ["string", "name", ""],
  ["plurals", "name", "item"],
  ["string-array", "name", ""],
  ["data", "name", "value"],
  ["LocaleResource", "Name", "Value"],
  ["trans-unit", "id", "source"],
  ["unit", "id", "source"],
];

/** Android, .NET and XLIFF. */
function fromXml(text: string): Texts {
  const texts: Texts = new Map();
  for (const [name, keyAttribute, inner] of XML_ENTRIES) {
    for (const element of elementsOf(text, name)) {
      const key = new RegExp(`\\b${keyAttribute}\\s*=\\s*"([^"]+)"`).exec(element.opening)?.[1];
      const content = inner === "" ? element.content : elementsOf(element.content, inner).at(-1)?.content;
      if (key && content) texts.set(key, unescapeText(decodeEntities(withoutTags(content))));
    }
  }
  return texts;
}

function elementsOf(text: string, name: string): { opening: string; content: string }[] {
  const found: { opening: string; content: string }[] = [];
  const start = new RegExp(`<${name}(?=[\\s>])`, "g");
  for (let match = start.exec(text); match; match = start.exec(text)) {
    const openingEnd = text.indexOf(">", match.index);
    const end = text.indexOf(`</${name}>`, openingEnd);
    if (openingEnd < 0 || end < 0) break;
    if (text[openingEnd - 1] === "/") continue;
    found.push({ opening: text.slice(match.index, openingEnd), content: text.slice(openingEnd + 1, end) });
    start.lastIndex = end;
  }
  return found;
}

function withoutTags(text: string): string {
  return text
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<[^<>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  rarr: "→",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(\w{2,8}));/g, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}
