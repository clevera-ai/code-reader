/** `preview: true`: lists what would be read, in the run's own summary. Asks nobody but GitHub and sends nothing. */
import { readCommit } from "./fetch/snapshot.ts";
import { gitHubArchive } from "./outbound/github.ts";
import { say, summarize } from "./report/log.ts";
import { previewText } from "./report/summary.ts";
import { countFiles } from "./report/result.ts";
import type { Settings } from "./settings.ts";

export async function preview(settings: Settings): Promise<void> {
  const snapshot = await readCommit(
    gitHubArchive(settings.repositoryId, settings.gitHubToken),
    settings.commit,
  );
  const files = [...snapshot.files.keys()].toSorted();
  const leftOut = new Map<string, number>();
  for (const { reason } of snapshot.leftOut) leftOut.set(reason, (leftOut.get(reason) ?? 0) + 1);
  const total = countFiles([...files, ...snapshot.leftOut.map(({ path }) => path)]);
  // Never at the start of a line: GitHub would take a file called `::error::…` for a command.
  for (const file of files) say(`- ${file}`);
  const about = snapshot.about.map(({ path }) => path).join(", ");
  if (about !== "") say(`Only asked what the app includes and what not: ${about}`);
  say(`${files.length} of ${total} files would be read. Nothing was sent anywhere.`);
  summarize(previewText(files, total, leftOut, snapshot.secretsHidden));
}
