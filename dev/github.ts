/**
 * Fetches one commit from the real GitHub, with the same code as a run, and shows what came:
 * `node dev/github.ts <repository id> <commit>`. A public repository needs no GITHUB_TOKEN.
 */
import { readCommit } from "../src/fetch/snapshot.ts";
import { gitHubArchive, treeIdOf } from "../src/outbound/github.ts";

const [repositoryId = "", commit = ""] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN ?? "";

console.log(`tree ${await treeIdOf(repositoryId, commit, token)}`);
const snapshot = await readCommit(gitHubArchive(repositoryId, token), commit);
console.log(`${snapshot.files.size} files read, ${snapshot.leftOut.length} left out`);
const missing = await treeIdOf(repositoryId, "1".repeat(40), token).catch((error: Error) => error.name);
console.log(`a commit that does not exist: ${missing}`);
