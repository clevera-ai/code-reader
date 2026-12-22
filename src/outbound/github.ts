/** STUB: real code follows. */
import type { ArchiveSource } from "../fetch/snapshot.ts";

/** Pass the result to `readCommit`. */
export function gitHubArchive(_repositoryId: string, _token: string): ArchiveSource {
  throw new Error("not built yet");
}

/** The id of the commit's file tree: the key to the notes. Throws CommitGone when the commit no longer exists. */
export async function treeIdOf(_repositoryId: string, _commit: string, _token: string): Promise<string> {
  throw new Error("not built yet");
}
