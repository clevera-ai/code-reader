/** A small repository for a check, written as a list of files. It goes through the same code as a real one. */
import { Readable } from "node:stream";
import { readCommit } from "../src/fetch/snapshot.ts";
import type { Snapshot } from "../src/types.ts";

const BLOCK = 512;

export function snapshotOf(files: Record<string, string>): Promise<Snapshot> {
  const open = async () => Readable.from(tarOf(files));
  return readCommit({ open, hasTopFolder: false }, "0".repeat(40));
}

function* tarOf(files: Record<string, string>): Generator<Buffer> {
  for (const [path, text] of Object.entries(files)) {
    const content = Buffer.from(text);
    const header = Buffer.alloc(BLOCK);
    header.write(path, 0, 100);
    header.write(content.length.toString(8).padStart(11, "0"), 124);
    header.write("0", 156);
    yield header;
    yield Buffer.concat([content, Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK)]);
  }
  yield Buffer.alloc(BLOCK * 2);
}
