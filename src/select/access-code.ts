/**
 * Finds the code that decides who may do what: policies, guards, roles, plans, and the places that ask them. A screen often
 * shows less than the whole rule, and the rest is in a file it doesn't name, on the server or in a list of routes. So this
 * code is looked for by its words, which are much the same in every language and framework.
 */
import type { Snapshot, SourceFile } from "../types.ts";
import { shortHash } from "./hash.ts";
import { tokensOf } from "./tokens.ts";

/** What makes a whole file one of rules. */
const RULES_IN_NAME =
  /polic(?:y|ies)|permission|authori[sz]|abilit(?:y|ies)|guards?\b|middleware|roles?\b|entitle|licen[sc]e|paywall|\bplans?\b/i;
/** A place where code asks whether something is allowed. */
const ASKS_FOR_ACCESS = new RegExp(
  [
    /authori[sz]e(?!d?_?(?:url|uri))/,
    /permi(?:ssion|tted)/,
    /forbidden|access_?denied/,
    /\b(?:current)?_?user_?can\b|\b(?:can|cannot|allows|denies)\s*[(?!]|\b(?:can|cannot)_[a-z]/,
    /\bis_?(?:admin|owner|staff|manager|moderator|superuser|guest|plus|pro|premium|free|paid|trial|community|enterprise)\b/,
    /(?:has|require|check|ensure|with)_?(?:any_?)?(?:role|plan|licen[sc]e|access|admin|owner|login)/,
    /preauthorize|rolesallowed|login_required|before_action.*(?:require|auth)|middleware\(/,
    // An attribute, annotation or decorator above the code it protects.
    /(?:^|\s)(?:@|#\[|\[)\w*(?:requires?|allowed|only)\w+/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "i",
);
/** The function, class or route around a line says what is being done there. */
const STARTS_SOMETHING =
  /\b(?:function|func|fn|def|class|interface|enum|public|private|protected|export|const|async)\b|=>\s*\{?\s*$/;

const LINES_BEFORE = 2;
const LINES_AFTER = 2;
const FARTHEST_START = 25;
/** More than this in one file is a list of something else. */
const MOST_TOKENS_A_FILE = 6_000;

export interface AccessCode {
  path: string;
  text: string;
  tokens: number;
  /** The whole file is about rules; else only the lines around each question are here. */
  isWhole: boolean;
  /** Of what is shown, so that a change elsewhere in the file means nothing. */
  hash: string;
}

/** Files of rules first. */
export function accessCodeOf(snapshot: Snapshot, isRead: (path: string) => boolean): AccessCode[] {
  const found = [...snapshot.files.values()].filter(({ path }) => isRead(path)).flatMap(accessCodeIn);
  return found.toSorted((one, two) => Number(two.isWhole) - Number(one.isWhole));
}

function accessCodeIn({ path, text, tokens }: SourceFile): AccessCode[] {
  const isWhole = RULES_IN_NAME.test(path) && tokens <= MOST_TOKENS_A_FILE;
  if (isWhole)
    return ASKS_FOR_ACCESS.test(text) || RULES_IN_NAME.test(text)
      ? [{ path, text, tokens, isWhole, hash: shortHash(text) }]
      : [];
  const excerpt = linesAroundQuestions(text.split("\n"));
  const size = tokensOf(excerpt);
  return excerpt === "" || size > MOST_TOKENS_A_FILE
    ? []
    : [{ path, text: excerpt, tokens: size, isWhole, hash: shortHash(excerpt) }];
}

function linesAroundQuestions(lines: string[]): string {
  const shown = new Set<number>();
  for (const [index, line] of lines.entries()) {
    if (!ASKS_FOR_ACCESS.test(line) || /^\s*(?:import|use|using|from|require|package)\b/.test(line)) continue;
    for (let near = index - LINES_BEFORE; near <= index + LINES_AFTER; near++) {
      if (near >= 0 && near < lines.length) shown.add(near);
    }
    for (let above = index; above >= Math.max(0, index - FARTHEST_START); above--) {
      if (!STARTS_SOMETHING.test(lines[above])) continue;
      shown.add(above);
      break;
    }
  }
  return [...shown]
    .toSorted((one, two) => one - two)
    .map((index) => lines[index])
    .join("\n");
}
