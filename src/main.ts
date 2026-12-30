/**
 * The run, top to bottom. It starts in your GitHub Actions job, reads one commit in memory, has two AI models write and
 * check facts about it, and sends Clevera those facts. `docs/HOW-IT-WORKS.md` walks through the files in this order.
 */
import { CommitGone, ReaderError } from "./errors.ts";
import { type ArchiveSource, readCommit } from "./fetch/snapshot.ts";
import { readOthers } from "./fetch/other-repositories.ts";
import { Heartbeat } from "./heartbeat.ts";
import { lockReading, openReading } from "./notes/checkpoint.ts";
import { openNotes } from "./notes/notes.ts";
import { Clevera, type Job, type Locked } from "./outbound/clevera.ts";
import { gitHubArchive, treeIdOf } from "./outbound/github.ts";
import { Keys } from "./outbound/keys.ts";
import { CHECKER, OpenAI, READER } from "./outbound/openai.ts";
import { Budget } from "./outbound/pace.ts";
import { Refused } from "./outbound/refused.ts";
import { preview } from "./preview.ts";
import { readCode } from "./read/read-code.ts";
import type { Reading } from "./read/reading.ts";
import { startReading } from "./read/start-reading.ts";
import { ProgressLine, say, sayError, summarize, warn } from "./report/log.ts";
import { makeResult } from "./report/result.ts";
import { ERRORS, missingText, resultText, skippedText } from "./report/summary.ts";
import { RunLimits } from "./run-limits.ts";
import { readSettings, type Settings } from "./settings.ts";
import type { Snapshot } from "./types.ts";

/** Ends the reading in Clevera when this run can't finish it; set once Clevera gave us one. */
let giveUp: (code: string) => Promise<void> = async () => undefined;

async function read(settings: Settings): Promise<void> {
  const startedAt = Date.now();
  const { commit, ownKeys, repositoryId, gitHubToken } = settings;
  if (repositoryId === "" || commit === "") throw new ReaderError("bad_input");

  // 1. Ask Clevera whether there is something to do, and what it knows already.
  const clevera = new Clevera(settings.server, settings.source);
  const job = await clevera.start(commit, ownKeys ? "own" : "clevera", settings.version);
  if ("skip" in job) {
    say(job.message);
    summarize(job.message);
    return;
  }
  const keys = new Keys(ownKeys ?? passesOf(job), () => clevera.passes());
  const progress = new ProgressLine();
  const limits = new RunLimits(settings.minutes);
  let budget = new Budget(job.caps.first);
  let reading: Reading | null = null;
  let treeId = "";
  /** The call that ends the reading in Clevera, once it is on its way: there is only one, and whoever comes later waits for it. */
  let ending: Promise<unknown> | null = null;
  const lock = () => (reading ? lockReading(reading, treeId) : null);
  giveUp = async (code) => {
    ending ??= clevera.failed(code, budget.spent, lock());
    await ending;
  };
  const heartbeat = new Heartbeat({
    clevera,
    progress,
    lock,
    spent: () => budget.spent,
    keepKeysFresh: () => keys.keepFresh(),
    onStopped: async (message) => {
      say(message);
      await endNow("stopped", 0);
    },
  });

  try {
    // 2. Get the code from GitHub, into memory. Secrets are hidden before anything else sees it.
    progress.set("fetching", 0, 0);
    const archive = gitHubArchive(repositoryId, gitHubToken);
    const treeIdFor = (of: string) => treeIdOf(repositoryId, of, gitHubToken);
    const snapshot = await readCommit(archive, commit);
    if (snapshot.files.size === 0) throw new ReaderError("nothing_to_read");
    const { others, missing, asBefore } = await readOthers(
      settings.lookUpIn,
      settings.lookUpToken || gitHubToken,
    );
    snapshot.others = others;
    if (others.length > 0) say(`Looks things up in ${others.map(({ name }) => name).join(", ")} too.`);
    if (missing.length > 0) warn(missingText(missing));
    treeId = await treeIdFor(commit);

    // 3. Open what earlier runs left: notes of the last finished one, and how far an unfinished one got.
    const notes = await opened(job.notes, treeIdFor, openNotes);
    const saved = await opened(job.resume, treeIdFor, openReading);
    if (job.notes && !notes) say("The last commit that was read is gone, so everything is read again.");
    const kind = notes ? job.kind : "first";
    if (kind === "update") budget = new Budget(job.caps.update);
    const oldCode = notes && notes.commit !== commit ? await oldCodeOf(archive, notes.commit) : null;

    // 4. Read, and check what was read.
    const access = { keys, budget, limits, log: () => undefined };
    const reader = new OpenAI(READER, access);
    const checker = new OpenAI(CHECKER, access);
    const start = await startReading({
      snapshot,
      limits,
      reader,
      checker,
      notes,
      saved,
      oldCode,
      oldOthers: await asBefore(notes?.others ?? {}),
      known: job.facts,
      gone: job.gone,
      onProgress: (stage, done, total) => progress.set(stage, done, total),
    });
    reading = start.reading;
    await readCode(reading, budget);
    stopWhenNothingWasRead(reading, reader.used);

    // 5. Only facts that pass the safety check leave, with the counts and the locked notes.
    const models = [reader.used ? READER.id : "", checker.used ? CHECKER.id : ""].filter(Boolean);
    const result = await makeResult(reading, {
      kind,
      resumed: start.resumed,
      treeId,
      startedAt,
      models,
      usd: budget.spent,
      secretsFoundLate: reader.secretsHidden,
    });
    heartbeat.stop();
    const sending = clevera.result(result);
    ending = sending;
    const { url } = await sending.catch((error: unknown) => {
      ending = null;
      throw error;
    });
    const lines = resultText(result, limits.cause);
    for (const line of lines) say(line);
    if (!result.receipt.complete) warn(lines.slice(2).join(" "));
    summarize(
      `### Clevera read this commit\n\n${lines.join("\n\n")}\n\n[Review the facts in Clevera](${url})\n\n${skippedText(reading.plan)}`,
    );
  } finally {
    heartbeat.stop();
  }
}

/** The code as it was at the last reading. Null when GitHub doesn't hand it over; the notes alone are enough then. */
async function oldCodeOf(archive: ArchiveSource, commit: string): Promise<Snapshot | null> {
  try {
    return await readCommit(archive, commit);
  } catch (error) {
    if (!(error instanceof CommitGone) && !(error instanceof ReaderError)) throw error;
    say(
      "The code of the last commit could not be had. Changed files are found by their hashes and read in full.",
    );
    return null;
  }
}

function passesOf(job: Job) {
  if (job.passes) return job.passes;
  throw new Refused("no_passes", "Clevera gave this run no AI access. Run the workflow again later.");
}

/** Null when there is nothing, when its commit is gone, or when it is of another version. Any other failure ends the run. */
async function opened<Content>(
  locked: Locked | null,
  treeIdFor: (commit: string) => Promise<string>,
  open: (sealed: string, treeId: string) => Content | null,
): Promise<Content | null> {
  if (!locked) return null;
  try {
    return open(locked.sealed, await treeIdFor(locked.commit));
  } catch (error) {
    if (error instanceof CommitGone) return null;
    throw error;
  }
}

/** A run that got no answer at all has failed; one that read a part has a result. */
function stopWhenNothingWasRead(reading: Reading, readerAnswered: boolean): void {
  const { cause } = reading.limits;
  const isAnythingRead = [...reading.units.values()].some(({ state }) => state === "read");
  if (cause === null || (isAnythingRead && readerAnswered)) return;
  if (cause === "provider") throw new ReaderError("model_unavailable");
  if (cause === "cap" && !readerAnswered) throw new ReaderError("cap_reached");
}

async function endNow(code: string, exitCode: number): Promise<never> {
  // Whatever Clevera answers, the run ends here; what it got to was saved a minute ago at most.
  await giveUp(code).catch(() => undefined);
  process.exit(exitCode);
}

async function explain(error: unknown): Promise<void> {
  // Our own words and a code only: the text of an error could quote source code.
  const code = codeOf(error);
  const text = error instanceof Refused ? error.message : ERRORS[code as keyof typeof ERRORS];
  sayError(code, text);
  if (code === "internal" && error instanceof Error) say(placesIn(error));
  summarize(`### Clevera could not finish\n\n${text} (\`${code}\`)`);
  process.exitCode = 1;
  await giveUp(error instanceof Refused ? "internal" : code).catch(() => undefined);
}

function codeOf(error: unknown): string {
  if (error instanceof ReaderError || error instanceof Refused) return error.code;
  // An older commit may be gone. When it is the one to read, GitHub says so too if the run may not see the repository.
  return error instanceof CommitGone ? "fetch_refused" : "internal";
}

/** Where in this reader it went wrong, without the error's own words. */
const placesIn = (error: Error): string =>
  (error.stack ?? "")
    .replace(error.message, "")
    .split("\n")
    .filter((line) => line.trimStart().startsWith("at "))
    .join("\n");

// GitHub sends these when someone cancels the run, or its time limit is near. There are some seconds to save the work.
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void endNow("stopped", 1));
// An error nobody waited for. Node would print its words, which could quote source code.
for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (error: unknown) => void explain(error).finally(() => process.exit(1)));
}

try {
  const settings = readSettings(process.env);
  await (settings.preview ? preview(settings) : read(settings));
} catch (error) {
  await explain(error);
}
