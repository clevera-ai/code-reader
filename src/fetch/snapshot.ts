/**
 * Turns one commit into a `Snapshot`: the files a model may read, with secrets hidden, and for every other file the reason
 * why it was left out. All in memory; nothing is written to disk, installed or run.
 */
import { createHash } from "node:crypto";
import { setImmediate as pause } from "node:timers/promises";
import type { Readable } from "node:stream";
import { ReaderError } from "../errors.ts";
import { hideSecrets } from "../protect/secrets.ts";
import { isAboutFile, LARGEST_ABOUT_FILE } from "../select/about-files.ts";
import { appFinder, appsOf, isManifest } from "../select/apps.ts";
import { languageOf } from "../select/languages.ts";
import { leftOutByContent, textOf } from "../select/left-out-by-content.ts";
import { leftOutByPlace } from "../select/left-out-by-place.ts";
import { leftOutByPath } from "../select/left-out.ts";
import { takeWording } from "../select/source-wording.ts";
import { tokensOf } from "../select/tokens.ts";
import { unusedParts } from "../select/unused-parts.ts";
import { asWordingFile } from "../select/wording-files.ts";
import type { LeftOutReason, Snapshot, SourceFile, Wording } from "../types.ts";
import { inParts } from "./large-files.ts";
import { BrokenArchive, entriesOf, type ArchiveEntry } from "./tar.ts";

/** Where a commit comes from: GitHub in a run, a local clone in dev/. Opened again when the stream breaks off. */
export interface ArchiveSource {
  /** An uncompressed tar stream of one commit. Throws CommitGone when the commit no longer exists. */
  open(commit: string): Promise<Readable>;
  /** GitHub puts everything inside one folder named after the repository; it is dropped. */
  hasTopFolder: boolean;
}

const TIMES_TO_TRY = 3;
/** No person writes a source file this long. */
const LARGEST_SOURCE_FILE = 2_000_000;
/** One file can hold all the text of a large app. */
const LARGEST_WORDING_FILE = 20_000_000;
/** Text kept in memory at the same time. Above it the largest files go first: they are the least likely to be product code. */
const MOST_TEXT = 1_000_000_000;
/** After this many files the run gets a moment for other work, such as reporting progress. */
const FILES_BETWEEN_PAUSES = 500;

/** What is held while the archive arrives. */
interface Collected {
  texts: Map<string, string>;
  manifests: Map<string, string>;
  about: Map<string, string>;
  leftOut: { path: string; reason: LeftOutReason }[];
}

export async function readCommit(source: ArchiveSource, commit: string): Promise<Snapshot> {
  const collected = await collectWithRetries(source, commit);
  const { texts, manifests, about, leftOut } = collected;
  const drop = (reasons: Map<string, LeftOutReason>) => {
    for (const [path, reason] of reasons) {
      texts.delete(path);
      leftOut.push({ path, reason });
    }
  };

  const { wording, taken } = takeWording(texts, appFinder(appsOf(manifests)));
  drop(taken);
  drop(notWordingAfterAll(texts));
  drop(leftOutByPlace(texts, leftOut, manifests));
  drop(unusedParts(texts, manifests));
  leftOut.push(...submodules(manifests));

  const { files, secretsHidden } = await finishFiles(texts);
  const cleanAbout = [...about].map(([path, text]) => ({ path, ...hideSecrets(text) }));
  return {
    commit,
    files,
    leftOut,
    secretsHidden: cleanAbout.reduce(
      (sum, { hidden }) => sum + hidden,
      secretsHidden + hideInWording(wording),
    ),
    about: cleanAbout.map(({ path, text }) => ({ path, text })),
    wording,
    manifests,
  };
}

async function collectWithRetries(source: ArchiveSource, commit: string): Promise<Collected> {
  for (let attempt = 1; ; attempt++) {
    const stream = await source.open(commit);
    try {
      return await collect(stream, source.hasTopFolder);
    } catch (error) {
      // Only a stream that broke off is worth another try. After the last one the run ends with a clear reason.
      if (!(error instanceof BrokenArchive) && !isConnectionError(error)) throw error;
      if (attempt === TIMES_TO_TRY) throw new ReaderError("fetch_refused");
    } finally {
      stream.destroy();
    }
  }
}

/** Errors of Node's own streams carry a code, such as ECONNRESET or Z_BUF_ERROR; mistakes in this program do not. */
function isConnectionError(error: unknown): boolean {
  return (
    error instanceof Error &&
    ("code" in error || error.name === "TimeoutError" || error.message === "terminated")
  );
}

async function collect(stream: Readable, hasTopFolder: boolean): Promise<Collected> {
  const collected: Collected = { texts: new Map(), manifests: new Map(), about: new Map(), leftOut: [] };
  let textLength = 0;
  for await (const entry of entriesOf(stream)) {
    if (entry.kind === "folder") continue;
    const path = hasTopFolder ? entry.path.slice(entry.path.indexOf("/") + 1) : entry.path;
    const reason = await take(entry, path, collected);
    if (reason) collected.leftOut.push({ path, reason });
    else textLength += collected.texts.get(path)!.length;
    if (textLength > MOST_TEXT) textLength = dropLargest(collected, textLength);
  }
  return collected;
}

/** Keeps the text of one file, or gives the reason why not. */
async function take(entry: ArchiveEntry, path: string, collected: Collected): Promise<LeftOutReason | null> {
  if (entry.kind === "link" || !isSafePath(path)) return "link or unsafe path";
  const isProject = isManifest(path) && entry.size <= LARGEST_SOURCE_FILE;
  let bytes: Buffer | null = null;
  if (isProject) {
    bytes = await entry.read();
    collected.manifests.set(path, bytes.toString("utf8"));
  }
  if (isAboutFile(path) && entry.size <= LARGEST_ABOUT_FILE)
    collected.about.set(path, (await entry.read()).toString("utf8"));
  const reason = leftOutByPath(path);
  if (reason) return reason;
  const largest = asWordingFile(path) ? LARGEST_WORDING_FILE : LARGEST_SOURCE_FILE;
  if (entry.size > largest) return "too large";
  const text = textOf(bytes ?? (await entry.read()));
  if (text === null) return "binary";
  if (!asWordingFile(path)) {
    const reasonInside = leftOutByContent(path, text);
    if (reasonInside) return reasonInside;
  }
  collected.texts.set(path, text);
  return null;
}

function isSafePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || /[\\\0\n]/.test(path)) return false;
  return !path.split("/").includes("..");
}

/** Makes a tenth of the room free again, so that this sorts the files only now and then. */
function dropLargest(collected: Collected, textLength: number): number {
  let left = textLength;
  const largestFirst = [...collected.texts].sort((a, b) => b[1].length - a[1].length);
  for (const [path, text] of largestFirst) {
    if (left < MOST_TEXT * 0.9) break;
    collected.texts.delete(path);
    collected.leftOut.push({ path, reason: "too large" });
    left -= text.length;
  }
  return left;
}

/** Files with a name like a translation file but without texts in them get the check they were spared before. */
function notWordingAfterAll(texts: Map<string, string>): Map<string, LeftOutReason> {
  const reasons = new Map<string, LeftOutReason>();
  for (const [path, text] of texts) {
    const reason = asWordingFile(path) && leftOutByContent(path, text);
    if (reason) reasons.set(path, reason);
  }
  return reasons;
}

/** Repositories inside this one. GitHub's archive leaves them empty, so they are named here instead of being lost. */
function submodules(manifests: Map<string, string>): { path: string; reason: LeftOutReason }[] {
  const text = manifests.get(".gitmodules") ?? "";
  return [...text.matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map((match) => ({
    path: match[1]!,
    reason: "another repository",
  }));
}

async function finishFiles(
  texts: Map<string, string>,
): Promise<{ files: Map<string, SourceFile>; secretsHidden: number }> {
  const files = new Map<string, SourceFile>();
  let secretsHidden = 0;
  let count = 0;
  for (const [wholePath, wholeText] of texts) {
    if (++count % FILES_BETWEEN_PAUSES === 0) await pause();
    // Each text is let go as soon as its clean copy exists, so memory holds the code only once.
    texts.delete(wholePath);
    const clean = hideSecrets(wholeText);
    secretsHidden += clean.hidden;
    for (const { path, text } of inParts(wholePath, clean.text)) {
      files.set(path, {
        path,
        text,
        hash: createHash("sha256").update(text).digest("hex").slice(0, 32),
        language: languageOf(path)?.name ?? null,
        tokens: tokensOf(text),
      });
    }
  }
  return { files, secretsHidden };
}

function hideInWording(wording: Wording[]): number {
  let hidden = 0;
  for (const source of wording) {
    for (const [key, text] of source.texts) {
      const clean = hideSecrets(text);
      if (clean.hidden === 0) continue;
      hidden += clean.hidden;
      source.texts.set(key, clean.text);
    }
  }
  return hidden;
}
