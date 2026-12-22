/** STUB: real code follows. */
import type { Readable } from "node:stream";
import type { Snapshot } from "../types.ts";

/** Where a commit comes from: GitHub in a run, a local clone in dev/. Opened again when the stream breaks off. */
export interface ArchiveSource {
  /** An uncompressed tar stream of one commit. Throws CommitGone when the commit no longer exists. */
  open(commit: string): Promise<Readable>;
  /** GitHub puts everything inside one folder named after the repository; it is dropped. */
  hasTopFolder: boolean;
}

export async function readCommit(_source: ArchiveSource, _commit: string): Promise<Snapshot> {
  throw new Error("not built yet");
}
