/**
 * Other repositories of the same product: the core a plugin runs in, the server behind an app. Their code is read into memory
 * like the main one, secrets hidden, and only searched: the lines a fact hangs on are shown to the model, nothing else.
 *
 * Only the workflow file names them. Clevera can't make a run read another repository.
 */
import { CommitGone, ReaderError } from "../errors.ts";
import { gitHubArchive, latestOf, type RepositoryName } from "../outbound/github.ts";
import type { OtherRepository, Snapshot } from "../types.ts";
import { readCommit } from "./snapshot.ts";

export const MOST_OTHERS = 3;
const NAME = /^([\w-]{1,100})\/([\w.-]{1,100})(?:@([\w./-]{1,200}))?$/;

interface Others {
  others: OtherRepository[];
  /** As the workflow file has them. */
  missing: string[];
  /** Those that changed since these commits, as they were then. */
  asBefore(commits: Record<string, string>): Promise<OtherRepository[]>;
}

/** Null when it is none. */
export function repositoryNamed(text: string): RepositoryName | null {
  const [, owner, repository, branch = ""] = NAME.exec(text) ?? [];
  if (!owner || !repository || /^\.+$/.test(repository)) return null;
  return { owner, repository, branch };
}

/** A repository that can't be had is no reason to fail: the facts are then as they would be without it. */
export async function readOthers(names: string[], token: string): Promise<Others> {
  const others: OtherRepository[] = [];
  const ids = new Map<string, string>();
  const missing = names.slice(MOST_OTHERS);
  for (const text of new Set(names.slice(0, MOST_OTHERS))) {
    const name = repositoryNamed(text);
    try {
      if (!name) throw new ReaderError("bad_input");
      const { repositoryId, commit } = await latestOf(name, token);
      const snapshot = await readCommit(gitHubArchive(repositoryId, token), commit);
      const known = `${name.owner}/${name.repository}`;
      ids.set(known, repositoryId);
      others.push({ name: known, snapshot });
    } catch (error) {
      if (!(error instanceof CommitGone) && !(error instanceof ReaderError)) throw error;
      missing.push(text);
    }
  }
  const asBefore = async (commits: Record<string, string>) => {
    const older: OtherRepository[] = [];
    for (const { name, snapshot } of others) {
      const commit = commits[name];
      if (!commit || commit === snapshot.commit) continue;
      const code = await codeOrNull(ids.get(name)!, commit, token);
      if (code) older.push({ name, snapshot: code });
    }
    return older;
  };
  return { others, missing, asBefore };
}

/** Null when GitHub doesn't have that commit any more. */
async function codeOrNull(repositoryId: string, commit: string, token: string): Promise<Snapshot | null> {
  try {
    return await readCommit(gitHubArchive(repositoryId, token), commit);
  } catch (error) {
    if (error instanceof CommitGone || error instanceof ReaderError) return null;
    throw error;
  }
}
