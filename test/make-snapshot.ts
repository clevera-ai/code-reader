/** A small repository for a check, written as a list of files. It goes through the same code as a real one. */
import { Readable } from "node:stream";
import { readCommit } from "../src/fetch/snapshot.ts";
import type { Snapshot } from "../src/types.ts";

const BLOCK = 512;

export function snapshotOf(files: Record<string, string>): Promise<Snapshot> {
  const open = async () => Readable.from(tarOf(files));
  return readCommit({ open, hasTopFolder: false }, "0".repeat(40));
}

/** Names longer than a header holds come in an entry of their own, as in the archives of GitHub. */
export function* tarOf(files: Record<string, string>): Generator<Buffer> {
  for (const [path, text] of Object.entries(files)) {
    if (path.length > 100) yield* entry("", "L", Buffer.from(`${path}\0`));
    yield* entry(path, "0", Buffer.from(text));
  }
  yield Buffer.alloc(BLOCK * 2);
}

function* entry(path: string, type: string, content: Buffer): Generator<Buffer> {
  const header = Buffer.alloc(BLOCK);
  header.write(path, 0, 100);
  header.write(content.length.toString(8).padStart(11, "0"), 124);
  header.write(type, 156);
  yield header;
  yield Buffer.concat([content, Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK)]);
}
