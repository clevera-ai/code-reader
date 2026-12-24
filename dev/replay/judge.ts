/** After each run: are Clevera's facts exactly the right ones for this commit, under the ids they always had? */
import { readCommit } from "../../src/fetch/snapshot.ts";
import { textOfParts, wholeFile, wholeFiles } from "../../src/fetch/large-files.ts";
import { checkFacts } from "../../src/protect/safety-check.ts";
import type { Fact, Result, Snapshot } from "../../src/types.ts";
import { localArchive } from "../local-archive.ts";
import type { FakeClevera } from "./fake-clevera.ts";
import { anchorOf, sentenceOf, truthOf, WORDINGS } from "./truth.ts";

export interface Verdict {
  facts: number;
  lost: string[];
  stale: string[];
  doubled: string[];
  /** The same thing under another id than before. */
  renamed: string[];
  falselyAbsent: string[];
  heldBack: number;
}

export class Judge {
  readonly #clevera: FakeClevera;
  readonly #folder: string;
  readonly #oneIn: number;
  readonly #ids = new Map<string, string>();
  /** Id → sentence before the latest update. */
  readonly #said = new Map<string, string>();
  #latest: Snapshot | null = null;

  constructor(clevera: FakeClevera, folder: string, oneIn: number) {
    this.#clevera = clevera;
    this.#folder = folder;
    this.#oneIn = oneIn;
  }

  async #codeOf(commit: string): Promise<Snapshot> {
    if (this.#latest?.commit !== commit) this.#latest = await readCommit(localArchive(this.#folder), commit);
    return this.#latest;
  }

  /** Facts a result calls absent although the commit still has them. */
  async falselyAbsent(result: Result): Promise<string[]> {
    const truth = truthOf(await this.#codeOf(result.commit), this.#oneIn);
    const sentences = result.absent.map(({ id }) => this.#sentence(id));
    return sentences.filter((sentence) => truth.has(anchorOf(sentence)));
  }

  /** Before an update: what is known, to compare with afterwards. */
  remember(): void {
    this.#said.clear();
    for (const [id, { presence }] of this.#clevera.facts) {
      if (presence === "present") this.#said.set(id, this.#sentence(id));
    }
  }

  /**
   * What an update tells people although nothing about it changed: new facts that no changed line shows, and known ones
   * called changed while their text is still in the code. `before`: the commit of the last complete reading.
   */
  async noise(result: Result, before: string): Promise<string[]> {
    const old = await readCommit(localArchive(this.#folder), before);
    const now = await this.#codeOf(result.commit);
    const isNews = (sentence: string) =>
      [...wholeFiles(now.files)].some((parts) => {
        const oldLines = new Set(textOfParts(wholeFile(parts[0].path, old.files)).split("\n"));
        const lines = textOfParts(parts).split("\n");
        return lines.some((line) => line.includes(sentence) && !oldLines.has(line));
      });
    return result.changes.flatMap(({ id, change, fact }) => {
      const sentence = sentenceOf(fact.statement) ?? "";
      const isNoise =
        change === "new" ? !isNews(sentence) : change === "meaning" && this.#said.get(id) === sentence;
      return isNoise ? [`${change}: ${sentence}`] : [];
    });
  }

  /** Only fair after a complete reading. */
  async judge(commit: string): Promise<Verdict> {
    const code = await this.#codeOf(commit);
    const truth = truthOf(code, this.#oneIn);
    const present = new Map<string, string[]>();
    const verdict: Verdict = {
      facts: 0,
      lost: [],
      stale: [],
      doubled: [],
      renamed: [],
      falselyAbsent: [],
      heldBack: 0,
    };
    const held = new Set<string>();
    for (const [id, { presence }] of this.#clevera.facts) {
      const sentence = this.#sentence(id);
      const anchor = anchorOf(sentence);
      if (presence === "held") held.add(anchor);
      if (presence !== "present") continue;
      verdict.facts++;
      present.set(anchor, [...(present.get(anchor) ?? []), id]);
      if (!truth.get(anchor)?.has(sentence)) verdict.stale.push(sentence);
    }
    for (const [anchor, ids] of present) {
      if (ids.length > 1) verdict.doubled.push(anchor);
      const before = this.#ids.get(anchor);
      if (before !== undefined && !ids.includes(before)) verdict.renamed.push(anchor);
    }
    const missing = [...truth.keys()].filter((anchor) => !present.has(anchor) && !held.has(anchor));
    const blocked = await this.#blocked(missing, truth, code);
    verdict.heldBack = blocked.size + held.size;
    verdict.lost = missing.filter((anchor) => !blocked.has(anchor));
    // An id is remembered while its text is in the code, and also after it left: a revert must bring the same one back.
    for (const [anchor, [id]] of present) this.#ids.set(anchor, id);
    return verdict;
  }

  /** Texts the safety check refuses are not lost: they never get to Clevera. It may refuse one wording and not another. */
  async #blocked(anchors: string[], truth: Map<string, Set<string>>, code: Snapshot): Promise<Set<string>> {
    if (anchors.length === 0) return new Set();
    const texts = anchors.flatMap((anchor) =>
      [...truth.get(anchor)!].flatMap((sentence) =>
        WORDINGS.map((wording, index) => ({
          anchor,
          id: `${index} ${sentence}`,
          statement: wording(sentence),
        })),
      ),
    );
    const { blocked } = await checkFacts(
      texts.map(({ id, statement }) => ({ id, why: "", fact: factOf(statement) })),
      code,
    );
    return new Set(texts.filter(({ id }) => blocked.has(id)).map(({ anchor }) => anchor));
  }

  #sentence(id: string): string {
    return sentenceOf(this.#clevera.facts.get(id)!.fact.statement) ?? "";
  }
}

const factOf = (statement: string): Fact => ({
  kind: "message",
  area: "App",
  screen: "",
  route: "",
  statement,
  steps: [],
  labels: [],
  values: [],
  roles: [],
  plans: [],
  needs: [],
  available: true,
  gate: "none",
});
