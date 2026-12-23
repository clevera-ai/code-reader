/** Clevera keeps the notes but can't read them: only a run in the same repository can. */
import { open, seal } from "../src/notes/seal.ts";
import { expect } from "./expect.ts";

export function checkSeal(): void {
  const notes = { units: [{ files: ["src/pages/Team.tsx"] }] };
  const treeId = "a".repeat(40);
  const sealed = seal(notes, treeId);
  expect("notes come back as they were", open(sealed, treeId), notes);
  expect("another key opens nothing", open(sealed, "b".repeat(40)), null);
  expect("a changed letter is noticed", open(`${sealed.slice(0, -4)}AAAA`, treeId), null);
  expect("no file name can be seen", /Team|src/.test(sealed), false);
  expect("the same notes look different each time", seal(notes, treeId) === sealed, false);
}
