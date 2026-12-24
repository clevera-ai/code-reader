/**
 * Finds what facts have in common with the source code: copied code or comments, names from the code, names of people.
 *
 * Facts are few and code is large. So the pieces of the facts are collected first, and the code is gone through once to see
 * which of them occur in it. The time grows with the size of the code plus the size of the facts, never with both multiplied.
 */
import { setImmediate as pause } from "node:timers/promises";
import { textOfParts, wholeFiles } from "../fetch/large-files.ts";
import type { Snapshot } from "../types.ts";
import { sourcePartsOf, type SourceParts } from "./source-parts.ts";

/** So many words in a row are the same only when one was copied from the other. */
const WORDS_IN_A_ROW = 6;
/** The same for pieces of code: names, numbers and signs. */
const CODE_PIECES_IN_A_ROW = 8;
/** A comment that only strings labels together ("Share via link, Receive via link") says nothing the screen doesn't. */
const WORDS_OF_LABEL = WORDS_IN_A_ROW / 2;
const FILES_BETWEEN_PAUSES = 200;

/** `teamInvite`, `team_invite`, `TeamInvite`, `MAX_SEATS`, `billing.maxSeats`, `Billing.Seats` */
const CODE_NAME =
  /\b(?:[a-z]+[A-Z]\w*|[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+|\w+_\w+|[a-z]\w*(?:\.[a-z]\w*)+|[A-Z][a-z]+(?:\.[A-Z][a-z]+)+)\b/g;
const IS_CODE_NAME = new RegExp(`^(?:${CODE_NAME.source})$`);
/** A word of the code with the sign before it. */
const WORD_WITH_SIGN = /([^\w~-]|^)([\w~-]+)/g;
/** Signs before a word that is written as part of an address or in quotes: `"/teamSettings"`, `resources :team_members`. */
const BEGINS_ADDRESS_WORD = /["'`/:^]/;
/** Folders that hold source code. A path that goes through one is not the address of a page. */
const SOURCE_FOLDER = /(?:^|\/)(?:src|apps?|lib|packages|resources|internal|pkg)\//;
/** `deepseek: 'DeepSeek'`: how a list writes the name of something that the code knows by the same word in small letters. */
const NAME_FOR_KEY = /\b([a-z][a-z0-9]+)["']?\s*(?::|=>)\s*["']([A-Za-z][A-Za-z0-9]+)["']/g;
const IDENTIFIER = /[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*){0,4}/g;
/** A word with a capital in the middle of a sentence: in a comment, often the name of a colleague or a customer. */
const NAME_IN_SENTENCE = /(?<=[\p{L}\p{N},;'")] )\p{Lu}\p{Ll}{2,30}(?![\p{L}\p{N}])/gu;
const CAPITAL_WORD = /(?<![\p{L}\p{N}])\p{Lu}\p{Ll}{2,30}(?![\p{L}\p{N}])/gu;

/** "English" in a comment is no person, and an app may well offer it. Two-letter codes cover the languages apps offer. */
const LANGUAGE_NAMES = new Set(allLanguageNames());

function allLanguageNames(): string[] {
  const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
  const letters = [..."abcdefghijklmnopqrstuvwxyz"];
  const codes = letters.flatMap((first) => letters.map((second) => first + second));
  return codes.map((code) => names.of(code)).filter((name) => name !== undefined);
}

/** Units, keys and systems are written like names in the code, but everybody knows them. */
const COMMON_NAMES = new Set(
  "KiB MiB GiB TiB kB kHz MHz GHz kWh mAh dB ArrowUp ArrowDown ArrowLeft ArrowRight PageUp PageDown CapsLock NumLock macOS iOS iPadOS iPhone iPad".split(
    " ",
  ),
);

export function wordsInOrder(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function codePiecesOf(text: string): string[] {
  return text.match(/[A-Za-z_$][\w$]*|\d+|[^\s\w]/g) ?? [];
}

/** All rows of `length` neighbours, each as one text. */
function rowsOf(pieces: string[], length: number): string[] {
  const rows: string[] = [];
  for (let start = 0; start + length <= pieces.length; start++) {
    rows.push(pieces.slice(start, start + length).join(" "));
  }
  return rows;
}

/** The form in which two texts on screen count as the same. */
export function plainText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/[\s:…*]+$/, "")
    .trim()
    .toLowerCase();
}

/** Pieces to look for. `found` holds those that occurred. */
class Wanted {
  readonly found = new Set<string>();
  private readonly wanted = new Set<string>();
  /** The first word of each row; most places in the code can be passed over by this alone. */
  private readonly firstPieces = new Set<string>();

  add(piece: string): void {
    this.wanted.add(piece);
    const space = piece.indexOf(" ");
    this.firstPieces.add(space < 0 ? piece : piece.slice(0, space));
  }

  get isEmpty(): boolean {
    return this.wanted.size === 0;
  }

  look(piece: string): void {
    if (this.wanted.has(piece)) this.found.add(piece);
  }

  lookForRows(pieces: string[], length: number): void {
    for (let start = 0; start + length <= pieces.length; start++) {
      if (this.firstPieces.has(pieces[start]!)) this.look(pieces.slice(start, start + length).join(" "));
    }
  }
}

export class Traces {
  private readonly codeRows = new Wanted();
  private readonly commentRows = new Wanted();
  private readonly codeNames = new Wanted();
  private readonly peopleNames = new Wanted();
  private readonly ordinaryWords = new Wanted();
  private readonly routeWords = new Wanted();
  /** Addresses that may really be the path of a source file or folder, without the slash they begin with. */
  private readonly sourcePaths = new Wanted();
  private readonly shownRows = new Wanted();
  private readonly shownLabels = new Wanted();
  /** Pieces of code that a text on screen has too, such as `playable(s)`. */
  private readonly shownCodeRows = new Wanted();
  private readonly shownWords = new Wanted();
  /** Names such as "GitHub" that a screen shows just like that. */
  private readonly shownNames = new Wanted();
  private readonly shownTexts = new Wanted();
  /** Longer texts of the facts that are fine only when they are part of a text on screen, such as an email address. */
  private readonly shownParts = new Set<string>();
  private readonly foundParts = new Set<string>();
  /** Labels by their longest word, to compare them with texts that are filled in, such as `Invite {name}`. */
  private readonly labelsByWord = new Map<string, Set<string>>();

  /** Tell it every text first; then `lookThrough` the code; then ask. */
  expectText(text: string): void {
    for (const row of rowsOf(codePiecesOf(text), CODE_PIECES_IN_A_ROW)) {
      if (!/[(){}=;[\]]/.test(row)) continue;
      this.codeRows.add(row);
      this.shownCodeRows.add(row);
    }
    for (const row of rowsOf(wordsInOrder(text), WORDS_OF_LABEL)) this.shownLabels.add(row);
    for (const row of rowsOf(wordsInOrder(text), WORDS_IN_A_ROW)) {
      this.commentRows.add(row);
      this.shownRows.add(row);
    }
    for (const name of text.match(CODE_NAME) ?? []) {
      this.codeNames.add(name);
      this.shownNames.add(name);
    }
    for (const name of text.match(CAPITAL_WORD) ?? []) this.peopleNames.add(name);
    for (const word of wordsInOrder(text)) {
      this.shownWords.add(word);
      this.ordinaryWords.add(word);
    }
  }

  expectLabel(label: string): void {
    const plain = plainText(label);
    this.shownTexts.add(plain);
    for (const word of wordsInOrder(plain)) {
      const labels = this.labelsByWord.get(word);
      if (labels) labels.add(plain);
      else this.labelsByWord.set(word, new Set([plain]));
    }
  }

  expectOnScreen(part: string): void {
    this.shownParts.add(part);
  }

  expectRoute(route: string, words: string[]): void {
    for (const word of words) this.routeWords.add(word);
    const path = route.replace(/^\/|\/$/g, "");
    if (SOURCE_FOLDER.test(path)) this.sourcePaths.add(path);
  }

  async lookThrough(snapshot: Snapshot): Promise<void> {
    for (const { texts } of snapshot.wording) {
      for (const text of texts.values()) this.lookAtShown(text, true);
    }
    let count = 0;
    // Files as a whole: in one that is cut in the middle of a comment, code and comments would trade places.
    for (const parts of wholeFiles(snapshot.files)) {
      if (++count % FILES_BETWEEN_PAUSES === 0) await pause();
      this.lookAtPath(parts[0]!.path);
      this.lookAtSource(sourcePartsOf(parts[0]!.path, textOfParts(parts)));
    }
  }

  /** Names of files and folders are names in the code. Many frameworks also make the addresses of pages from them. */
  private lookAtPath(path: string): void {
    for (const part of path.split(/[/.]/)) {
      this.routeWords.look(part);
      this.codeNames.look(part);
    }
    this.codeNames.look(path.slice(path.lastIndexOf("/") + 1));
    if (this.sourcePaths.isEmpty) return;
    this.sourcePaths.look(path.replace(/\.[^/]*$/, ""));
    for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
      this.sourcePaths.look(path.slice(0, end));
    }
  }

  /** A word shaped like a name in the code counts only where it stands as part of an address, not as a variable. */
  private lookForRouteWords(parts: SourceParts): void {
    if (this.routeWords.isEmpty) return;
    for (const [, before, word] of parts.code.matchAll(WORD_WITH_SIGN)) {
      if (BEGINS_ADDRESS_WORD.test(before!) || !IS_CODE_NAME.test(word!)) this.routeWords.look(word!);
    }
    // `customers/{customer}/archive` is an address too, though it looks like a text for people.
    for (const text of parts.likelyOnScreen) {
      if (!text.includes("/") || /\s/.test(text)) continue;
      for (const word of text.match(/[\w~-]+/g) ?? []) this.routeWords.look(word);
    }
  }

  private lookAtSource(parts: SourceParts): void {
    for (const text of parts.onScreen) this.lookAtShown(text, true);
    for (const text of parts.likelyOnScreen) this.lookAtShown(text, false);
    for (const text of parts.help) this.lookAtHelp(text);
    for (const [, key, name] of parts.code.matchAll(NAME_FOR_KEY))
      if (key === name!.toLowerCase()) this.shownNames.look(name!);
    for (const comment of parts.comments) {
      const words = wordsInOrder(comment);
      this.commentRows.lookForRows(words, WORDS_IN_A_ROW);
      for (const name of comment.match(IDENTIFIER) ?? []) this.codeNames.look(name);
      for (const name of comment.match(NAME_IN_SENTENCE) ?? []) this.peopleNames.look(name);
      for (const word of comment.match(/(?<![\p{L}\p{N}])\p{Ll}{3,30}/gu) ?? [])
        this.ordinaryWords.look(word);
    }
    if (!this.codeRows.isEmpty) this.codeRows.lookForRows(codePiecesOf(parts.code), CODE_PIECES_IN_A_ROW);
    this.lookForRouteWords(parts);
    for (const name of parts.code.match(IDENTIFIER) ?? []) {
      this.codeNames.look(name);
      this.ordinaryWords.look(name.toLowerCase());
      if (name.includes(".")) for (const part of name.split(".")) this.codeNames.look(part);
    }
  }

  /** Customers read and type these names. An address or a link in the help excuses nothing. */
  private lookAtHelp(text: string): void {
    for (const name of text.match(CODE_NAME) ?? []) this.shownNames.look(name);
    this.lookAtShown(text, false);
  }

  private lookAtShown(text: string, isCertain: boolean): void {
    this.shownTexts.look(plainText(text));
    // Text that is only probably on screen can also be meant for a machine; there, `play_count` proves nothing.
    for (const name of text.match(CODE_NAME) ?? []) {
      if (isCertain || !/[_.]/.test(name)) this.shownNames.look(name);
    }
    const words = wordsInOrder(text);
    for (const word of words) {
      this.shownWords.look(word);
      this.ordinaryWords.look(word);
    }
    this.shownRows.lookForRows(words, WORDS_IN_A_ROW);
    this.shownLabels.lookForRows(words, WORDS_OF_LABEL);
    if (!this.shownCodeRows.isEmpty) this.shownCodeRows.lookForRows(codePiecesOf(text), CODE_PIECES_IN_A_ROW);
    if (/[{%#$<]/.test(text)) this.lookAtFilledIn(text, words);
    // Addresses are the only parts looked for here, so a text without a sign of one is passed over.
    if (!isCertain || !/[@.]\w/.test(text)) return;
    for (const part of this.shownParts) if (text.includes(part)) this.foundParts.add(part);
  }

  /** `Invite {name}` on screen covers the label "Invite Anna". */
  private lookAtFilledIn(text: string, words: string[]): void {
    const fixed = plainText(text)
      .split(/\$?\{[^{}]*\}\}?|%\d?\$?[sd@]|#\{[^{}]*\}|<[^<>]*>/)
      .map((part) => part.trim())
      .filter((part) => part !== "");
    if (!fixed.some((part) => part.length > 2)) return;
    for (const word of new Set(words)) {
      for (const label of this.labelsByWord.get(word) ?? []) {
        if (fixed.every((part) => label.includes(part))) this.shownTexts.look(label);
      }
    }
  }

  isOnScreen(label: string): boolean {
    return this.shownTexts.found.has(plainText(label));
  }

  isPartOfScreen(part: string): boolean {
    return this.foundParts.has(part);
  }

  isRouteWord(word: string): boolean {
    return this.routeWords.found.has(word);
  }

  isSourcePath(route: string): boolean {
    return this.sourcePaths.found.has(route.replace(/^\/|\/$/g, ""));
  }

  /** What a text has in common with the code, in words that quote nothing. */
  reasonsFor(text: string): string[] {
    const reasons: string[] = [];
    const codeRows = rowsOf(codePiecesOf(text), CODE_PIECES_IN_A_ROW);
    if (codeRows.some((row) => this.codeRows.found.has(row) && !this.shownCodeRows.found.has(row))) {
      reasons.push("copied code");
    }
    const rows = rowsOf(wordsInOrder(text), WORDS_IN_A_ROW);
    if (rows.some((row) => this.commentRows.found.has(row) && !this.isShownRow(row))) {
      reasons.push("copied comment");
    }
    if ((text.match(CODE_NAME) ?? []).some((name) => this.isCodeName(name))) reasons.push("name in the code");
    if ((text.match(CAPITAL_WORD) ?? []).some((name) => this.isPerson(name))) {
      reasons.push("name in a comment");
    }
    return reasons;
  }

  private isShownRow(row: string): boolean {
    const halves = rowsOf(row.split(" "), WORDS_OF_LABEL);
    const isTwoLabels = [halves[0]!, halves.at(-1)!].every((half) => this.shownLabels.found.has(half));
    return isTwoLabels || this.shownRows.found.has(row);
  }

  /** "GitHub" is a name in the code too, but the screens say it as well. The words of a name alone excuse nothing. */
  private isCodeName(name: string): boolean {
    return !COMMON_NAMES.has(name) && this.codeNames.found.has(name) && !this.shownNames.found.has(name);
  }

  private isPerson(name: string): boolean {
    const word = name.toLowerCase();
    return (
      !LANGUAGE_NAMES.has(name) &&
      this.peopleNames.found.has(name) &&
      !this.ordinaryWords.found.has(word) &&
      !this.shownWords.found.has(word)
    );
  }
}
