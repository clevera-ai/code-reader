/**
 * Commits that are made up for a replay: files that move, numbers that change, code that is only laid out anew. They are
 * written into a repository of their own that borrows the objects of the clone, so the clone stays as it is.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const AUTHOR = {
  GIT_AUTHOR_NAME: "Replay",
  GIT_AUTHOR_EMAIL: "replay@example.com",
  GIT_COMMITTER_NAME: "Replay",
  GIT_COMMITTER_EMAIL: "replay@example.com",
};

/** A repository in a new `folder` with everything the clone has, and nothing checked out. */
export function borrow(clone: string, folder: string): void {
  // Nothing of yours is ever deleted or mixed with a replay.
  if (existsSync(folder)) throw new Error(`${folder} exists already; name a folder that doesn't`);
  mkdirSync(folder, { recursive: true });
  execFileSync("git", ["init", "--quiet", folder]);
  const from = resolve(clone, ".git");
  writeFileSync(join(folder, ".git/objects/info/alternates"), `${join(from, "objects")}\n`);
  if (existsSync(join(from, "shallow"))) {
    writeFileSync(join(folder, ".git/shallow"), readFileSync(join(from, "shallow")));
  }
}

/** New text by path; null deletes the file. */
export type Edits = Map<string, string | null>;

export function commitWith(folder: string, parent: string | null, edits: Edits): string {
  const env = { ...process.env, ...AUTHOR, GIT_INDEX_FILE: join(folder, ".git/replay-index") };
  const git = (parts: string[], input?: string) =>
    execFileSync("git", ["-C", folder, ...parts], { env, input, maxBuffer: 1e9 })
      .toString()
      .trim();
  rmSync(env.GIT_INDEX_FILE, { force: true });
  if (parent) git(["read-tree", parent]);
  const lines: string[] = [];
  for (const [path, text] of edits) {
    if (text === null) {
      lines.push(`0 ${"0".repeat(40)}\t${path}`);
    } else {
      lines.push(`100644 ${git(["hash-object", "-w", "--stdin"], text)}\t${path}`);
    }
  }
  if (lines.length > 0) git(["update-index", "--index-info"], `${lines.join("\n")}\n`);
  const tree = git(["write-tree"]);
  return git(["commit-tree", tree, "-m", "Replay", ...(parent ? ["-p", parent] : [])]);
}

/** Every file below `from` moves below `to`, unchanged. */
export function commitWithMove(folder: string, parent: string, from: string, to: string): string {
  const env = { ...process.env, ...AUTHOR, GIT_INDEX_FILE: join(folder, ".git/replay-index") };
  const git = (parts: string[], input?: string) =>
    execFileSync("git", ["-C", folder, ...parts], { env, input, maxBuffer: 1e9 })
      .toString()
      .trim();
  rmSync(env.GIT_INDEX_FILE, { force: true });
  const lines = git(["ls-tree", "-r", parent]).split("\n");
  const moved = lines.map((line) => {
    const [about, path] = line.split("\t");
    const [mode, , id] = about.split(" ");
    return `${mode} ${id}\t${path.startsWith(from) ? to + path.slice(from.length) : path}`;
  });
  git(["update-index", "--index-info"], `${moved.join("\n")}\n`);
  return git(["commit-tree", git(["write-tree"]), "-m", "Move", "-p", parent]);
}
