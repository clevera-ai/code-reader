/** The archive: links and unsafe paths are never followed, and a broken download never looks like a smaller repository. */
import { Readable } from "node:stream";
import { readCommit } from "../src/fetch/snapshot.ts";
import { expect } from "./expect.ts";
import { snapshotOf, tarOf } from "./make-snapshot.ts";

const FILES = { "src/a.ts": "export const a = 1;", "src/b.ts": "export const b = 2;" };

export async function checkArchive(): Promise<void> {
  const unsafe = await snapshotOf({ ...FILES, "../src/up.ts": "x", "/src/root.ts": "x" });
  expect("only paths inside the repository", [...unsafe.files.keys()], Object.keys(FILES));

  const longPath = `src/${"folder/".repeat(20)}page.ts`;
  const long = await snapshotOf({ [longPath]: "export const page = 1;" });
  expect("long paths are kept whole", [...long.files.keys()], [longPath]);

  const whole = Buffer.concat([...tarOf(FILES)]);
  let opened = 0;
  const open = async () => Readable.from([++opened < 3 ? whole.subarray(0, 1200) : whole]);
  const read = await readCommit({ open, hasTopFolder: false }, "");
  expect("a download that breaks off is made again", [read.files.size, opened], [2, 3]);

  const alwaysBroken = { open: async () => Readable.from([whole.subarray(0, 1200)]), hasTopFolder: false };
  const outcome = await readCommit(alwaysBroken, "").then(
    () => "read",
    (error: { code?: string }) => error.code,
  );
  expect("one that stays broken ends the run", outcome, "fetch_refused");
}
