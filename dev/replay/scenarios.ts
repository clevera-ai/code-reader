/** What a repository goes through in a replay. Each starts from what the one before left, like the life of a real one. */
import { languageOf } from "../../src/select/languages.ts";
import type { RunOptions } from "./world.ts";
import { commitWith, commitWithMove } from "./commits.ts";
import { NO_FAULTS } from "./faults.ts";
import type { Replay } from "./replay.ts";

/** The reader reports every 20 seconds, 60 times as fast here; the rest is for starting it on a busy computer. */
const TIME_FOR_A_REPORT_MS = 2_000;

export const SCENARIOS: Record<string, (replay: Replay) => Promise<void>> = {
  /** Its real history, some commits at a time, with models that fail and talk nonsense now and then. */
  async history(replay) {
    replay.world.models.faults = { ...NO_FAULTS, fails: 0.03, nonsense: 0.05 };
    for (const commit of replay.realCommits()) await replay.goTo(commit, "history");
    replay.world.models.faults = NO_FAULTS;
  },

  /** Killed without warning, cancelled, and continued, again and again until it is done. */
  async killed(replay) {
    replay.world.clevera.readEverything = true;
    replay.world.models.faults = { ...NO_FAULTS, slowMs: 25 };
    const signals = ["SIGKILL", "SIGTERM", "SIGKILL", "SIGTERM"] as const;
    for (const [index, signal] of signals.entries()) {
      const killAfter = { calls: Math.ceil((index + 1) * 0.2 * replay.callsOfFirstReading), signal };
      await replay.runOnce(replay.head, { killAfter });
    }
    await replay.goTo(replay.head, "after being killed");
    replay.world.models.faults = NO_FAULTS;
  },

  /** An update that costs more than its limit: every run gets further, also when new commits come in between. */
  async overCap(replay) {
    const { clevera } = replay.world;
    const before = clevera.caps;
    // Every answer takes a lot of thinking, so that this limit is enough for a part only.
    clevera.caps = { ...before, update: 0.8 };
    replay.world.models.faults = { ...NO_FAULTS, outputTokens: 25_000 };
    const everywhere = replay.editMany((text) => `${text}\n// touched\n`);
    await replay.runOnce(everywhere);
    const { receipt } = clevera.latest!;
    if (receipt.complete && receipt.usd < clevera.caps.update) {
      replay.skip("an update over its limit", `all of this one costs $${receipt.usd}`);
    } else {
      replay.expect(receipt.not_read > 0, "this update is larger than its limit");
      replay.note(
        `over the limit: ${receipt.not_read} of ${receipt.units_total} parts left after the first run`,
      );
    }
    const more = replay.changeNumbers(everywhere);
    await replay.goTo(more, "over the limit", 40);
    replay.world.models.faults = NO_FAULTS;
    clevera.caps = before;
  },

  async formatting(replay) {
    const { models } = replay.world;
    const [calls, byName] = [models.calls, new Map(models.byName)];
    const spacesMatter = /\.(?:py|ya?ml|haml|slim|pug|coffee)$/;
    // In a file of an unknown kind, spaces may mean something, so it is read again.
    const isCode = (path: string) => languageOf(path) !== null;
    const doubled = (text: string) => text.replace(/^( +|\t+)/gm, "$1$1");
    const reformatted = replay.editMany(doubled, (path) => isCode(path) && !spacesMatter.test(path));
    const isSame = replay.world.git("diff", "--name-only", replay.head, reformatted) === "";
    if (isSame) return replay.skip("a new layout", "spaces mean something in all its files");
    await replay.goTo(reformatted, "only laid out anew");
    const made = [...models.byName].filter(([name, count]) => count !== byName.get(name));
    replay.expect(models.calls === calls, `a new layout costs no call: ${made.map(([name]) => name).join()}`);
  },

  async moves(replay) {
    const [folder] = replay.sourceFolders();
    const calls = replay.world.models.calls;
    const moved = commitWithMove(replay.folder, replay.head, `${folder}/`, `moved/deeper/${folder}/`);
    await replay.goTo(moved, `${folder} moved`);
    replay.note(`moving ${folder}: ${replay.world.models.calls - calls} calls`);
    replay.expect(replay.latestChanges() === 0, "moving files changes no fact");
  },

  async numbers(replay) {
    const changed = replay.changeNumbers(replay.head);
    if (!(await replay.readsNumbers(changed))) replay.skip("changed numbers", "nothing uses their file");
    await replay.goTo(changed, "numbers changed");
  },

  /** Text leaves the code and comes back under its old id. */
  async revert(replay) {
    const before = replay.head;
    const removed = replay.removeSentences();
    await replay.goTo(removed, "text removed");
    const gone = replay.world.clevera.latest!.absent.length;
    replay.expect(gone > 0, "removed text is reported as absent");
    // The same content as before, as a new commit.
    const reverted = replay.world.git("commit-tree", `${before}^{tree}`, "-p", removed, "-m", "Revert");
    await replay.goTo(reverted, "reverted");
  },

  /** The commit the notes belong to is gone, so all facts have to be recognised by what they say. */
  async forcePush(replay) {
    const pushed = replay.changeNumbers(replay.head);
    replay.world.goneCommits.add(replay.head);
    await replay.goTo(pushed, "force push");
  },

  /** Someone asks for a full reading. */
  async everythingAgain(replay) {
    replay.world.clevera.readEverything = true;
    const calls = replay.world.models.calls;
    await replay.goTo(replay.head, "read again");
    replay.note(`reading everything again: ${replay.world.models.calls - calls} calls`);
    const changes = replay.latestMeaningChanges();
    replay.expect(changes.length === 0, `reading again changes no meaning: ${changes.join(" | ")}`);
  },

  /** A small account: much slower, but nothing is left out. */
  async slowAccount(replay) {
    replay.world.clevera.readEverything = true;
    replay.world.models.faults = {
      ...NO_FAULTS,
      tokensPerMinute: Math.max(40_000, replay.tokensOfFirstReading / 15),
      slowMs: 5,
    };
    const end = await replay.goTo(replay.head, "small account", 1, { ownKeys: true });
    replay.note(`small account: ${replay.world.models.limited} calls turned away`);
    replay.expect(end !== null, "a small account finishes in one run");
    replay.world.models.faults = NO_FAULTS;
  },

  /** The second model is down: the reading goes on, says so, and the next run checks. */
  async checkerDown(replay) {
    const changed = replay.changeNumbers(replay.head);
    replay.world.models.faults = { ...NO_FAULTS, checkerIsDown: true };
    await replay.runOnce(changed);
    const receipt = replay.world.clevera.latest!.receipt;
    if (await replay.readsNumbers(changed)) {
      replay.expect(
        !receipt.complete && receipt.facts_unchecked > 0,
        "facts that were not checked are counted",
      );
    } else {
      replay.skip("facts nobody could check", "nothing uses the file with the changed numbers");
    }
    replay.world.models.faults = NO_FAULTS;
    await replay.goTo(changed, "checked in the next run");
  },

  /** Nobody answers at half the price: the same questions are answered at the full one, in the same run. */
  async noHalfPrice(replay) {
    const { models } = replay.world;
    for (const noHalfPrice of ["full", "forbidden"] as const) {
      const before = models.sentAway;
      const changed = replay.changeNumbers(replay.head);
      models.faults = { ...NO_FAULTS, noHalfPrice };
      await replay.goTo(changed, `half price ${noHalfPrice}`, 1);
      models.faults = NO_FAULTS;
      if (await replay.readsNumbers(changed)) {
        replay.expect(models.sentAway > before, "the reader asked at half the price first");
      } else {
        replay.skip("no answers at half the price", "nothing uses the file with the changed numbers");
      }
    }
  },

  /** GitHub is out for a moment, and passes can't be renewed at the first try. */
  async outages(replay) {
    replay.world.gitHubFails = 3;
    replay.world.clevera.passesFail = 2;
    const changed = replay.changeNumbers(replay.head);
    await replay.goTo(changed, "GitHub was out", 1);
    replay.expect(replay.world.clevera.latest!.kind === "update", "an outage never leads to a full reading");
  },

  /** Another repository to look things up in: out of reach, then there, then changed. */
  async elsewhere(replay) {
    const { world } = replay;
    const lookUpIn = "acme/core";
    const says = (text: string) => world.lastLog.includes(text);
    await replay.goTo(replay.changeNumbers(replay.head), "another repository can't be had", 6, { lookUpIn });
    replay.expect(says("Nothing could be looked up in acme/core"), "the run says what it went without");

    const core = (seats: number) =>
      commitWith(
        replay.folder,
        null,
        new Map([["core/replaySeats.php", `<?php\n$replay_seats = ${seats};\n`]]),
      );
    const first = core(5);
    world.otherHead = first;
    await replay.goTo(replay.changeNumbers(replay.head), "another repository", 6, { lookUpIn });
    replay.expect(says("Looks things up in acme/core too"), "the other repository is there");

    world.otherHead = core(6);
    world.archives.length = 0;
    await replay.goTo(replay.changeNumbers(replay.head), "it changed", 6, { lookUpIn });
    replay.expect(world.archives.includes(first), "a change there is held against what was there before");
    world.otherHead = "";
  },

  /** A menu item gets a new name in one file; a fact from another file mentions it. */
  async effects(replay) {
    const folder = replay.sourceFolder();
    const nav = `${folder}/replayMenu.${replay.extension()}`;
    const page = `${replay.sourceFolders().at(-1)!}/replayPage.${replay.extension()}`;
    const mention = replay.chosen((number) => `Open the Clients menu for step ${number} now`, "Clients");
    const added = commitWith(
      replay.folder,
      replay.head,
      new Map([
        [nav, `export const menu = ["Clients menu"];\n`],
        [page, `export const help = "${mention}";\n`],
      ]),
    );
    await replay.goTo(added, "menu added");
    const renamed = commitWith(
      replay.folder,
      added,
      new Map([[nav, `export const menu = ["Customers menu"];\n`]]),
    );
    await replay.runOnce(renamed);
    const changes = replay.world.clevera.latest!.changes;
    const isFound = changes.some(({ fact }) => fact.statement.includes("Customers menu"));
    replay.expect(
      isFound,
      `a renamed menu item changes the facts that mention it: ${replay.latestMeaningChanges().join(" | ")}`,
    );
    await replay.goTo(added, "menu renamed back");
  },

  /**
   * A shared component gives up the name of its button, and the page that uses it gives the new one. Only both together show
   * that facts from other pages, and the one about the component, are out of date.
   */
  async sharedLabel(replay) {
    const folder = replay.sourceFolder();
    const button = `${folder}/replayButton.${replay.extension()}`;
    const page = `${replay.sourceFolders().at(-1)!}/replayUser.${replay.extension()}`;
    const other = `${folder}/replayOther.${replay.extension()}`;
    const [own, mention] = ["pressing", "choosing"].map((verb) =>
      replay.chosen((word) => `Open the Column menu by ${verb} ${word} here`, verb),
    );
    const files = (buttonText: string, pageText: string) =>
      new Map([
        [button, `export const about = "${own}";\n${buttonText}`],
        [page, `import { button } from "./replayButton";\n${pageText}`],
        [other, `export const help = "${mention}";\n`],
      ]);
    const added = commitWith(
      replay.folder,
      replay.head,
      files('const name = "Column menu";\n', "button();\n"),
    );
    await replay.goTo(added, "shared button added");
    const renamed = commitWith(replay.folder, added, files("", 'button("Feed menu");\n'));
    await replay.runOnce(renamed);
    const said = replay.latestMeaningChanges();
    for (const verb of ["pressing", "choosing"])
      replay.expect(
        said.some((text) => text.includes(`Feed menu by ${verb}`)),
        `a shared button's new name reaches the fact about ${verb}: ${said.join(" | ")}`,
      );
    await replay.goTo(added, "shared button renamed back");
  },

  /** Told to stop while reading. */
  async stopped(replay) {
    const { clevera, models } = replay.world;
    clevera.readEverything = true;
    models.faults = { ...NO_FAULTS, slowMs: 40 };
    clevera.stopAtUsd = replay.usdOfFirstReading / 3;
    clevera.stoppedAfter = null;
    const startedAt = Date.now();
    const end = await replay.runOnce(replay.head);
    const isTooQuick = clevera.stoppedAfter === null && Date.now() - startedAt < TIME_FOR_A_REPORT_MS;
    const partsDone = clevera.stoppedAfter ?? 0;
    clevera.stopAtUsd = Infinity;
    if (isTooQuick) replay.skip("a stop", "the reading ends before it reports what it costs");
    else replay.expect(end.exitCode === 0 && end.log.includes("Stopped in Clevera"), "a stop ends the run");
    await replay.goTo(replay.head, "after a stop");
    if (isTooQuick || partsDone === 0) replay.skip("going on after a stop", "no part was done by then");
    else replay.expect(clevera.latest!.receipt.resumed, "the next run continues where the stopped one was");
    models.faults = NO_FAULTS;
  },

  /** A whole reading that costs more than one run may: at the end nothing is unread and no fact is unchecked. */
  async firstOverCap(replay) {
    const { clevera } = replay.world;
    const before = clevera.caps;
    clevera.readEverything = true;
    clevera.caps = { first: replay.usdOfFirstReading / 3, update: replay.usdOfFirstReading / 3 };
    await replay.runOnce(replay.head);
    replay.expect(!clevera.latest!.receipt.complete, "this reading is larger than its limit");
    await replay.goTo(replay.head, "a whole reading over the limit", 20);
    replay.expect(clevera.latest!.receipt.facts_unchecked === 0, "every fact was checked in the end");
    clevera.caps = before;
  },

  /** The run's own time limit: it ends with a result, and the next one goes on. */
  async outOfTime(replay) {
    replay.world.clevera.readEverything = true;
    replay.world.models.faults = { ...NO_FAULTS, slowMs: 60 };
    await replay.runOnce(replay.head, { minutes: 2 } satisfies RunOptions);
    replay.note(`out of time: ${JSON.stringify(replay.world.clevera.latest?.receipt.not_read)} parts left`);
    replay.world.models.faults = NO_FAULTS;
    await replay.goTo(replay.head, "after running out of time");
  },
};
