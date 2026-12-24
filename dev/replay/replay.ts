/**
 * Replays the life of a repository without any AI: the real reader runs as a program of its own, commit after commit, against
 * a scripted model and a scripted Clevera, and after every step all facts are compared with the truth.
 *
 *   node dev/replay/replay.ts <clone> <folder for the replay> [scenario…] [--steps=8] [--one-in=4] [--seed=1]
 */
import { resolve } from "node:path";
import { readCommit } from "../../src/fetch/snapshot.ts";
import type { Snapshot, SourceFile } from "../../src/types.ts";
import { localArchive } from "../local-archive.ts";
import { borrow, commitWith, type Edits } from "./commits.ts";
import { Judge, type Verdict } from "./judge.ts";
import { SCENARIOS } from "./scenarios.ts";
import { sentencesIn } from "./truth.ts";
import { type RunEnd, type RunOptions, World } from "./world.ts";

const MOST_TOKENS_TO_EDIT = 10_000;

export class Replay {
  readonly world: World;
  readonly folder: string;
  readonly judge: Judge;
  head = "";
  callsOfFirstReading = 0;
  usdOfFirstReading = 0;
  tokensOfFirstReading = 0;
  failures = 0;
  runs = 0;
  checks = 0;
  notApplicable = 0;
  readonly #oneIn: number;
  readonly #steps: number;
  readonly #clone: string;
  /** The latest commit that was read completely. */
  #complete = "";
  #code: Snapshot | null = null;

  constructor(clone: string, folder: string, options: { oneIn: number; steps: number; seed: number }) {
    this.#clone = clone;
    this.folder = folder;
    this.#oneIn = options.oneIn;
    this.#steps = options.steps;
    borrow(clone, folder);
    this.world = new World(folder, options.seed);
    this.world.models.oneIn = options.oneIn;
    this.judge = new Judge(this.world.clevera, folder, options.oneIn);
  }

  /** Evenly spread over the history the clone has, oldest first. */
  realCommits(): string[] {
    const clone = new World(this.#clone, 1);
    const all = clone.git("rev-list", "--first-parent", "HEAD").split("\n").reverse();
    const every = Math.max(1, Math.floor((all.length - 1) / this.#steps));
    return all.filter((_, index) => index % every === 0 || index === all.length - 1).slice(1);
  }

  oldestCommit(): string {
    return new World(this.#clone, 1).git("rev-list", "--first-parent", "HEAD").split("\n").at(-1)!;
  }

  async runOnce(commit: string, options: RunOptions = {}): Promise<RunEnd> {
    this.runs++;
    const before = this.world.clevera.latest;
    const end = await this.world.run(commit, options);
    this.head = commit;
    const { latest, problems } = this.world.clevera;
    for (const problem of problems.splice(0)) this.expect(false, `the agreement is kept: ${problem}`);
    if (/internal/.test(end.log)) this.expect(false, `no internal error\n${end.log}`);
    if (latest && latest !== before) {
      const wrong = await this.judge.falselyAbsent(latest);
      this.expect(
        wrong.length === 0,
        `nothing is called absent that is there: ${wrong.slice(0, 3).join(" | ")}`,
      );
    }
    return end;
  }

  /** Runs until the commit is read completely, as someone would who presses Run workflow again. */
  async goTo(commit: string, name: string, mostRuns = 6, options: RunOptions = {}): Promise<Verdict | null> {
    const startedAt = Date.now();
    const { clevera, models } = this.world;
    const callsBefore = models.calls;
    const complete = this.#complete === this.head ? this.head : "";
    this.judge.remember();
    for (let run = 1; run <= mostRuns; run++) {
      const before = clevera.latest;
      const end = await this.runOnce(commit, options);
      if (run === 1 && complete !== "" && clevera.latest !== before) await this.#expectNoNoise(complete);
      const isDone = clevera.latest !== before || end.log.includes("already read this version");
      if (!isDone || !clevera.latest?.receipt.complete) {
        if (run === mostRuns) this.expect(false, `${name}: it is finished after ${run} runs\n${end.log}`);
        continue;
      }
      const verdict = await this.judge.judge(commit);
      this.#complete = commit;
      this.#report(name, commit, verdict, run, models.calls - callsBefore, Date.now() - startedAt);
      return verdict;
    }
    return null;
  }

  /** With the old code at hand, an update only tells what the change did. */
  async #expectNoNoise(before: string): Promise<void> {
    const latest = this.world.clevera.latest!;
    if (latest.kind !== "update" || this.world.goneCommits.has(before)) return;
    const noise = await this.judge.noise(latest, before);
    this.expect(
      noise.length === 0,
      `no news about code nobody touched, ${noise.length}: ${noise.slice(0, 4).join(" | ")}`,
    );
  }

  #report(name: string, commit: string, verdict: Verdict, runs: number, calls: number, ms: number): void {
    const { receipt, changes, absent, same } = this.world.clevera.latest!;
    const wrong = (["lost", "stale", "doubled", "renamed"] as const).filter(
      (kind) => verdict[kind].length > 0,
    );
    console.log(
      `${wrong.length === 0 ? "ok  " : "FAIL"} ${commit.slice(0, 8)} ${name}: ${verdict.facts} facts, ${verdict.heldBack} held back; ` +
        `${changes.length} changes, ${same.length} same, ${absent.length} absent; ` +
        `${runs} runs, ${calls} calls, $${receipt.usd}, ${(ms / 1000).toFixed(1)} s`,
    );
    for (const kind of wrong) {
      this.expect(false, `${kind} ${verdict[kind].length}: ${verdict[kind].slice(0, 4).join(" | ")}`);
    }
    this.checks++;
  }

  expect(isTrue: boolean, what: string): void {
    this.checks++;
    if (isTrue) return;
    this.failures++;
    console.log(`  NOT TRUE: ${what}`);
  }

  note(text: string): void {
    console.log(`  ${text}`);
  }

  /** For what can't happen in this repository, mostly because it is small. Counted, so that nobody takes it for proof. */
  skip(what: string, why: string): void {
    this.notApplicable++;
    console.log(`  not applicable: ${what} (${why})`);
  }

  latestChanges(): number {
    const { changes, absent } = this.world.clevera.latest!;
    return changes.length + absent.length;
  }

  latestMeaningChanges(): string[] {
    const changes = this.world.clevera.latest!.changes.filter(({ change }) => change === "meaning");
    return changes.map(({ fact, why }) => `${fact.statement} (${why})`);
  }

  /** The code of the latest commit. */
  async load(): Promise<void> {
    if (this.#code?.commit !== this.head) this.#code = await readCommit(localArchive(this.folder), this.head);
  }

  /** Whole files with some of the made-up facts in them; not those a reader holds in parts. */
  #filesWithFacts(): SourceFile[] {
    const paths = new Set(this.#code!.files.keys());
    return [...this.#code!.files.values()].filter(
      ({ path, text }) =>
        !path.includes(" (part ") &&
        !paths.has(`${path} (part 2)`) &&
        sentencesIn(text, this.#oneIn).size > 0,
    );
  }

  /** Works on the text as git has it, because the reader's copy has secrets hidden. */
  #edited(files: { path: string }[], edit: (text: string) => string): Edits {
    const edits: Edits = new Map();
    for (const { path } of files) {
      const before = this.world.git("show", `${this.head}:${path}`);
      const after = edit(before);
      if (after !== before) edits.set(path, `${after}\n`);
    }
    return edits;
  }

  editMany(edit: (text: string) => string, isFor: (path: string) => boolean = () => true): string {
    // A file near the size where it is cut into parts would be cut elsewhere after this, and rightly be read again.
    const files = this.#filesWithFacts().filter(
      ({ path, tokens }) => isFor(path) && tokens < MOST_TOKENS_TO_EDIT,
    );
    return commitWith(this.folder, this.head, this.#edited(files.slice(0, 150), edit));
  }

  /** Every number inside the made-up facts of some files goes up by one; those files get a sentence with one first. */
  changeNumbers(parent: string): string {
    const path = `${this.sourceFolder()}/replayLimits.${this.extension()}`;
    this.#limit++;
    const sentences = ["first", "second", "third", "fourth", "fifth", "sixth"].map((line) =>
      this.chosen((word) => `Teams invite ${this.#limit} people in the ${line} ${word} case`, line),
    );
    const text = sentences.map((sentence) => `show("${sentence}");\n`).join("");
    return commitWith(this.folder, parent, new Map([[path, text]]));
  }
  #limit = 4;

  /** The reader leaves out files that nothing uses, and in some apps that is where the numbers are. */
  async readsNumbers(commit: string): Promise<boolean> {
    const { files } = await readCommit(localArchive(this.folder), commit);
    return [...files.keys()].some((path) => path.includes("/replayLimits."));
  }

  removeSentences(): string {
    const files = this.#filesWithFacts().slice(0, 5);
    return commitWith(
      this.folder,
      this.head,
      new Map(files.map(({ path }) => [path, "export const nothing = 1;\n"])),
    );
  }

  /** A sentence the made-up truth takes: words are varied until it does. */
  chosen(sentence: (word: string) => string, key: string): string {
    const known = this.#chosen.get(key);
    for (const word of known
      ? [known]
      : "alpha beta gamma delta kappa sigma omega theta lambda epsilon zeta eta".split(" ")) {
      for (const more of known ? [""] : ["", ..."abcdefghijklmnopqrstuvwxyz"]) {
        const text = sentence(word + more);
        if (sentencesIn(`"${text}"`, this.#oneIn).size === 0) continue;
        this.#chosen.set(key, word + more);
        return text;
      }
    }
    throw new Error(`no sentence for ${key}`);
  }
  readonly #chosen = new Map<string, string>();

  /** The folder with the most files that have facts. */
  sourceFolder(): string {
    return this.sourceFolders()[0];
  }

  sourceFolders(): string[] {
    const count = new Map<string, number>();
    for (const { path } of this.#filesWithFacts()) {
      const folder = path.split("/").slice(0, -1).join("/");
      if (folder !== "") count.set(folder, (count.get(folder) ?? 0) + 1);
    }
    return [...count].sort((one, two) => two[1] - one[1]).map(([folder]) => folder);
  }

  extension(): string {
    const inFolder = this.#filesWithFacts().find(({ path }) => path.startsWith(`${this.sourceFolder()}/`));
    return inFolder?.path.split(".").at(-1) ?? "ts";
  }
}

async function main(): Promise<void> {
  const [clone, folder, ...rest] = process.argv.slice(2);
  const option = (name: string, or: number) =>
    Number(rest.find((part) => part.startsWith(`--${name}=`))?.split("=")[1] ?? or);
  const names = rest.filter((part) => !part.startsWith("--"));
  const replay = new Replay(resolve(clone), resolve(folder), {
    oneIn: option("one-in", 4),
    steps: option("steps", 6),
    seed: option("seed", 1),
  });
  await replay.world.open();
  try {
    await replay.goTo(replay.oldestCommit(), "first reading");
    replay.callsOfFirstReading = replay.world.models.calls;
    replay.tokensOfFirstReading = replay.world.models.inputTokens;
    replay.usdOfFirstReading = replay.world.clevera.latest?.receipt.usd ?? 0;
    for (const name of names) {
      await replay.load();
      await SCENARIOS[name](replay);
    }
    replay.expect(replay.world.models.checkerSawCode === 0, "the second model never sees code");
  } finally {
    replay.world.close();
  }
  const { runs, checks, failures, notApplicable } = replay;
  console.log(`${runs} runs, ${checks} checks, ${failures} failed, ${notApplicable} not applicable`);
  process.exitCode = replay.failures === 0 ? 0 : 1;
}

await main();
