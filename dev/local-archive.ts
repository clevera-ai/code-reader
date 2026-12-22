/**
 * Reads a commit from a clone on this computer instead of from GitHub. Only for trying the reader out; a run on GitHub
 * never starts another program.
 */
import { spawn } from "node:child_process";
import type { ArchiveSource } from "../src/fetch/snapshot.ts";

export function localArchive(folder: string): ArchiveSource {
  return {
    hasTopFolder: false,
    open: async (commit) => {
      // Large files kept elsewhere (Git LFS) stay the short notes they are in the commit, as in GitHub's archive.
      const withoutLfs = [
        "-c",
        "filter.lfs.process=",
        "-c",
        "filter.lfs.smudge=",
        "-c",
        "filter.lfs.required=false",
      ];
      const git = spawn("git", ["-C", folder, ...withoutLfs, "archive", "--format=tar", commit], {
        stdio: ["ignore", "pipe", "inherit"],
      });
      git.stdout.on("close", () => git.kill());
      return git.stdout;
    },
  };
}
