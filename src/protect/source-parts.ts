/**
 * Takes a source file apart into its comments, the texts a person sees on screen, and the code itself, for any language.
 * The safety check compares facts with each of them: text on screen may be in a fact, the other two may not.
 */
import { decodeEntities } from "../select/wording-formats.ts";
import { takeHelpText } from "./help-text.ts";
import { namesCustomersType } from "./typed-names.ts";
import { languageOf, UNKNOWN_COMMENTS } from "../select/languages.ts";

export interface SourceParts {
  comments: string[];
  /** Certainly on screen: between tags, or in an attribute such as `placeholder`. */
  onScreen: string[];
  /** Texts in quotes that read like something for people. Probably on screen, but nothing proves it. */
  likelyOnScreen: string[];
  /** What a command-line tool prints as its help, and the shortcodes that customers type into their pages. */
  help: string[];
  /** All the rest, with the texts above taken out. */
  code: string;
}

export function sourcePartsOf(path: string, text: string): SourceParts {
  const language = languageOf(path);
  const parts: SourceParts = { comments: [], onScreen: [], likelyOnScreen: [], help: [], code: "" };
  const { texts, rest } = takeHelpText(text);
  parts.help = [...texts, ...namesCustomersType(text)];
  const withoutComments = takeCommentsAndTexts(rest, language?.comments ?? UNKNOWN_COMMENTS, parts);
  const showsScreens = language === null || language.kind === "screen" || language.kind === "mixed";
  parts.code =
    showsScreens || path.endsWith(".xml") ? takeMarkup(path, withoutComments, parts) : withoutComments;
  return parts;
}

/**
 * Goes through the file once. At each place where a comment or a quoted text can begin, it looks for the end and goes on
 * behind it. A mark without an end is taken as an ordinary sign, except for a long comment, which then runs to the end.
 */
function takeCommentsAndTexts(
  text: string,
  style: { line: string[]; block: [string, string][] },
  parts: SourceParts,
): string {
  const ends = new Map(style.block);
  const beginnings = [...ends.keys(), ...style.line, '"', "'", "`"].sort((a, b) => b.length - a.length);
  const beginning = new RegExp(beginnings.map((mark) => mark.replace(/[^\w\s]/g, "\\$&")).join("|"), "g");
  const code: string[] = [];
  let position = 0;
  for (let match = beginning.exec(text); match; match = beginning.exec(text)) {
    const mark = match[0];
    const start = match.index;
    const inside = start + mark.length;
    if (ends.has(mark)) {
      const end = text.indexOf(ends.get(mark)!, inside);
      code.push(text.slice(position, start), " ");
      parts.comments.push(text.slice(inside, end < 0 ? text.length : end));
      position = end < 0 ? text.length : end + ends.get(mark)!.length;
    } else if (style.line.includes(mark)) {
      // `https://` is not a comment, and neither is `#` in the middle of a word or a color.
      if (/[:\w"'&]/.test(text[start - 1] ?? "")) continue;
      const end = text.indexOf("\n", inside);
      code.push(text.slice(position, start), " ");
      parts.comments.push(text.slice(inside, end < 0 ? text.length : end));
      position = end < 0 ? text.length : end;
    } else {
      const end = endOfText(text, inside, mark);
      if (end < 0) continue;
      const quoted = text.slice(inside, end);
      if (readsLikeScreenText(quoted)) {
        parts.likelyOnScreen.push(quoted.replace(/\\(["'`])/g, "$1"));
        code.push(text.slice(position, inside));
        position = end;
      }
      beginning.lastIndex = end + 1;
      continue;
    }
    beginning.lastIndex = Math.max(position, inside);
  }
  code.push(text.slice(position));
  return code.join("");
}

const LONGEST_TEXT = 4_000;

/** Position of the closing quote, or -1. Only a text in backticks can go on over several lines. */
function endOfText(text: string, start: number, quote: string): number {
  const limit = Math.min(text.length, start + LONGEST_TEXT);
  for (let index = start; index < limit; index++) {
    const sign = text[index];
    if (sign === quote) return index;
    if (sign === "\\") index++;
    if (sign === "\n" && quote !== "`") return -1;
  }
  return -1;
}

/** Database queries, paths, addresses and regular expressions are texts too, but no customer ever sees them. */
const QUERY =
  /^\s*(?:select|insert|update|delete|create|alter|drop|with|from|where|join)\s[^]*\b(?:from|into|set|table|where|index|select|on|values)\b/i;
/** "Delete songs from the album" begins like a query, but written like a sentence. */
const SENTENCE = /^\s*\p{Lu}\p{Ll}/u;
const FOR_MACHINES =
  /:\/\/|@[\w-]+\.\w|^[./~]|[\\^$*]{2}|\(\?[:=!<]|[;{]\s*\n|=>|[=!]==?|&&|\|\||\w\([)'"`]|^\s*(?:[<[]|\{(?!\}))/i;
/** `teamInvite`, `team_invite`, `team.invite`, `team-invite`, `TEAM`: names in the code. */
const ONE_CODE_NAME = /^[\w$]+(?:[.:/-][\w$]+)+$|^\w*_\w*$|^[a-z][\w$]*$|^[A-Z][a-z]+[A-Z]\w*$/;

export function readsLikeScreenText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > 1_000 || !/\p{L}{2}/u.test(trimmed)) return false;
  if (QUERY.test(trimmed) && !SENTENCE.test(trimmed)) return false;
  return !FOR_MACHINES.test(trimmed) && !ONE_CODE_NAME.test(trimmed);
}

/** Attributes whose value a person sees or hears, also with a prefix: `android:text`, `aria-label`, `buttonTitle`. */
const SHOWN_ATTRIBUTE =
  /[\w:.-]{0,40}(?:title|label|placeholder|alt|text|content|header|caption|tooltip|hint|legend|summary|description|message)\s{0,3}=\s{0,3}(["'])([^"'<>\n]{1,400})\1/gi;
/** Text between tags, also around a value that is filled in: `>Up to {count} people<`. */
const BETWEEN_TAGS = /[>}]([^<>{}]{1,2000})(?=[<{])/g;
/** The same text as a whole, with its blanks: `Up to {count} people`. */
const WITH_BLANKS = />([^<>{}]{0,300}(?:\{{1,2}[^<>{}]{1,80}\}{1,2}[^<>{}]{0,300}){1,6})(?=<)/g;
/** Haml, Slim and Pug: a tag, then its text up to the end of the line. */
const AFTER_SHORT_TAG = /^[ \t]*[%.#]?[a-z][\w.#-]*(?:[ \t]+)(\p{Lu}[^\n=<>{}]{1,300})$/gmu;

/** Only these write a tag and its text without signs around them. Elsewhere `use App` or `class Invoice` looks the same. */
const SHORT_TAG_FILE = /\.(?:haml|slim|pug|jade)$/;

function takeMarkup(path: string, code: string, parts: SourceParts): string {
  for (const match of code.matchAll(SHOWN_ATTRIBUTE)) parts.onScreen.push(decodeEntities(match[2]!));
  if (SHORT_TAG_FILE.test(path)) {
    for (const match of code.matchAll(AFTER_SHORT_TAG)) parts.onScreen.push(match[1]!);
  }
  for (const match of code.matchAll(WITH_BLANKS)) {
    const text = decodeEntities(match[1]!.replace(/\s+/g, " ")).trim();
    if (!/[;=]|=>/.test(text)) parts.onScreen.push(text);
  }
  return code.replace(BETWEEN_TAGS, (whole, content: string) => {
    const text = decodeEntities(content.replace(/\s+/g, " ")).trim();
    // In a file with code and tags, `a > b; if (c) {` also lies between two such signs.
    if (!/\p{L}{2}/u.test(text) || /[;=]|\w\(|^\(\w+,|\breturn\b|=>|\bfrom ['"]/.test(text)) return whole;
    parts.onScreen.push(text);
    return `${whole[0]} `;
  });
}
