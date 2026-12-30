/**
 * Talks to GitHub: fetches the code of one commit, and the id of its file tree. Nothing is ever changed there.
 *
 * GitHub has short outages. They are waited out, because taking one for "this commit is gone" would make the run read
 * everything again.
 */
import { setTimeout as wait } from "node:timers/promises";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { CommitGone, ReaderError } from "../errors.ts";
import type { ArchiveSource } from "../fetch/snapshot.ts";

const API = "https://api.github.com/repositories";
const SECONDS_FOR_AN_ANSWER = 60;
const SECONDS_FOR_THE_ARCHIVE = 1200;
/** Between two tries. Together about two minutes. */
const SECONDS_TO_WAIT = [1, 2, 5, 15, 40, 60];
const LONGEST_WAIT_SECONDS = 120;

/** GitHub's archive of a commit, for `readCommit`. */
export function gitHubArchive(repositoryId: string, token: string): ArchiveSource {
  return {
    hasTopFolder: true,
    open: (commit) => openArchive(repositoryId, commit, token),
  };
}

/** The id of the commit's file tree: the key to the notes. Throws CommitGone when the commit no longer exists. */
export async function treeIdOf(repositoryId: string, commit: string, token: string): Promise<string> {
  requireIds(repositoryId, commit);
  const response = await askUntilAnswered(`${API}/${repositoryId}/git/commits/${commit}`, token);
  const answer = (await response.json()) as { tree?: { sha?: string } };
  const treeId = answer.tree?.sha ?? "";
  if (!/^[0-9a-f]{40,64}$/.test(treeId)) throw new ReaderError("fetch_refused");
  return treeId;
}

/**
 * The id of a repository and the latest commit of a branch, by its name; without a branch, of the one GitHub shows first. Throws
 * CommitGone when there is no such repository or branch, or when the token may not read it: GitHub doesn't tell which.
 */
export async function latestOf(
  { owner, repository, branch }: RepositoryName,
  token: string,
): Promise<{ repositoryId: string; commit: string }> {
  const at = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
  const about = (await (await askUntilAnswered(at, token)).json()) as {
    id?: number;
    default_branch?: string;
  };
  const wanted = encodeURIComponent(branch || (about.default_branch ?? ""));
  const latest = (await (await askUntilAnswered(`${at}/commits/${wanted}`, token)).json()) as {
    sha?: string;
  };
  const found = { repositoryId: String(about.id ?? ""), commit: latest.sha ?? "" };
  requireIds(found.repositoryId, found.commit);
  return found;
}

export interface RepositoryName {
  owner: string;
  repository: string;
  /** Empty: the default one. */
  branch: string;
}

/** GitHub answers with the address of a download server. That server gets no token. */
async function openArchive(repositoryId: string, commit: string, token: string): Promise<Readable> {
  requireIds(repositoryId, commit);
  const response = await askUntilAnswered(`${API}/${repositoryId}/tarball/${commit}`, token);
  const address = response.headers.get("location") ?? "";
  if (response.status !== 302 || !isGitHubAddress(address)) throw new ReaderError("fetch_refused");

  const download = await askUntilAnswered(address, null);
  if (!download.body) throw new ReaderError("fetch_refused");
  const packed = Readable.fromWeb(download.body);
  const unpacked = createGunzip();
  // An error in the download must reach whoever reads the unpacked side, and closing that side must end the download.
  packed.on("error", (error) => unpacked.destroy(error));
  unpacked.on("close", () => packed.destroy());
  return packed.pipe(unpacked);
}

function requireIds(repositoryId: string, commit: string): void {
  if (!/^\d+$/.test(repositoryId) || !/^[0-9a-f]{40}$/.test(commit)) throw new ReaderError("bad_input");
}

function isGitHubAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname } = new URL(address);
  return protocol === "https:" && /(?:^|\.)github\.com$/.test(hostname);
}

/** Asks again after an outage. Only a clear "no such commit" ends as CommitGone; any other refusal as `fetch_refused`. */
async function askUntilAnswered(address: string, token: string | null): Promise<Response> {
  for (const seconds of [...SECONDS_TO_WAIT, null]) {
    const response = await ask(address, token);
    if (response && (response.ok || response.status === 302)) return response;
    if (response?.status === 404 || response?.status === 422) throw new CommitGone();
    if (response && !isPassing(response)) throw new ReaderError("fetch_refused");
    if (seconds !== null) await wait(1000 * Math.max(seconds, secondsAskedFor(response)));
  }
  throw new ReaderError("fetch_refused");
}

/** Null when there was no answer at all. */
async function ask(address: string, token: string | null): Promise<Response | null> {
  const headers: Record<string, string> = { "user-agent": "clevera-code-reader" };
  if (token !== null) {
    // Without a token GitHub still answers for public repositories; `dev/github.ts` uses that.
    if (token !== "") headers.authorization = `Bearer ${token}`;
    headers.accept = "application/vnd.github+json";
    headers["x-github-api-version"] = "2022-11-28";
  }
  const seconds = token === null ? SECONDS_FOR_THE_ARCHIVE : SECONDS_FOR_AN_ANSWER;
  try {
    return await fetch(address, { headers, redirect: "manual", signal: AbortSignal.timeout(seconds * 1000) });
  } catch {
    // No connection, or no answer in time: the caller waits and asks again.
    return null;
  }
}

/** An outage or a limit, which passes by itself. GitHub also answers 403 when too many questions came in. */
function isPassing(response: Response): boolean {
  if (response.status >= 500 || response.status === 429 || response.status === 408) return true;
  const isLimit =
    response.headers.has("retry-after") || response.headers.get("x-ratelimit-remaining") === "0";
  return response.status === 403 && isLimit;
}

function secondsAskedFor(response: Response | null): number {
  const seconds = Number(response?.headers.get("retry-after") ?? 0);
  return Number.isFinite(seconds) ? Math.min(seconds, LONGEST_WAIT_SECONDS) : 0;
}
