/**
 * Clevera's side of the agreement, in memory: starts readings, keeps notes and checkpoints, checks every result and merges
 * it. Anything the reader sends that breaks the agreement is written down in `problems`.
 */
import { isSameText } from "../../src/read/fact-text.ts";
import type { Fact, KnownFact, Result } from "../../src/types.ts";

interface Stored {
  fact: Fact;
  presence: "present" | "held" | "gone";
}

interface Reading {
  id: string;
  kind: "first" | "update";
  commit: string;
  status: "running" | "ready" | "failed";
}

type Answer = { status: number; body: unknown };

const FACT_ID = /^fct_[0-9a-f]{12}$/;
const MOST_CHARACTERS = 8 * 1024 * 1024;
const STAGES = ["fetching", "choosing", "reading", "checking"];

export class FakeClevera {
  readonly facts = new Map<string, Stored>();
  readonly problems: string[] = [];
  caps = { first: 50, update: 5 };
  /** The next reading reads everything, as when someone asks for that in Clevera. */
  readEverything = false;
  /** Answers "stop" once a reading is this far. */
  stopAtUsd = Infinity;
  /** How many parts were done when it said so; null when it never had to. */
  stoppedAfter: number | null = null;
  /** The next so many calls for new passes fail. */
  passesFail = 0;
  passesGiven = 0;
  /** Of the passes, in the reader's own time. */
  now: () => number = Date.now;
  latest: Result | null = null;
  checkpoints = 0;
  lastFailure = "";
  #notes: { commit: string; sealed: string; complete: boolean } | null = null;
  #checkpoint: { commit: string; sealed: string; kind: string } | null = null;
  #reading: Reading | null = null;
  #count = 0;
  readonly #identities = new Set<string>();

  answer(name: string, identity: string, body: Record<string, never>): Answer {
    if (this.#identities.has(identity)) this.problems.push(`${name}: an identity was used twice`);
    this.#identities.add(identity);
    if (name === "start") return this.#start(body);
    const reading = this.#reading;
    if (!reading || body.reading !== reading.id) return refuse(409, "reading_over");
    if (name === "failed") return this.#failed(reading, body);
    if (name === "progress") return this.#progress(reading, body);
    if (reading.status !== "running") return refuse(409, "reading_over");
    if (name === "checkpoint") {
      this.checkpoints++;
      return this.#keep(reading, body.sealed);
    }
    if (name === "passes") {
      if (this.passesFail-- > 0) return refuse(503, "not_available");
      return { status: 200, body: { passes: this.#passes() } };
    }
    if (name === "result") return this.#result(reading, body.result as unknown as Result);
    this.problems.push(`unknown call ${name}`);
    return refuse(404, "unknown");
  }

  /** What an hour of silence does: a run that was killed is over. */
  runDied(): void {
    if (this.#reading?.status === "running") this.#reading.status = "failed";
  }

  #start(body: Record<string, unknown>): Answer {
    if (body.protocol !== 2) return { status: 200, body: { skip: "reader_too_old", message: "Too old." } };
    if (this.#reading?.status === "running") return { status: 200, body: { skip: "busy", message: "Busy." } };
    const commit = String(body.commit);
    if (!this.readEverything && this.#notes?.commit === commit && this.#notes.complete) {
      return { status: 200, body: { skip: "up_to_date", message: "Clevera has already read this version." } };
    }
    const kind = this.#notes && !this.readEverything ? "update" : "first";
    this.#reading = { id: `cfr_${++this.#count}`, kind, commit, status: "running" };
    const facts = [...this.facts].filter(([, { presence }]) => presence !== "gone");
    const gone = [...this.facts].filter(([, { presence }]) => presence === "gone").slice(-1000);
    const checkpoint = this.#checkpoint;
    const isUsable = checkpoint && (kind === "update" || checkpoint.kind === "first");
    return {
      status: 200,
      body: {
        reading: this.#reading.id,
        kind,
        caps: this.caps,
        url: "https://clevera.invalid/facts",
        passes: body.keys === "own" ? null : this.#passes(),
        facts: facts.map(([id, { fact }]): KnownFact => ({ id, ...fact })),
        gone: gone.map(([id, { fact }]): KnownFact => ({ id, ...fact })),
        notes: kind === "update" ? { commit: this.#notes!.commit, sealed: this.#notes!.sealed } : null,
        resume: isUsable ? { commit: checkpoint.commit, sealed: checkpoint.sealed } : null,
      },
    };
  }

  #passes(): unknown {
    this.passesGiven++;
    const pass = { token: `pass-${this.passesGiven}`, expires_at: Math.floor(this.now() / 1000) + 3600 };
    return { openai: pass };
  }

  #progress(reading: Reading, body: Record<string, unknown>): Answer {
    if (!STAGES.includes(String(body.stage))) this.problems.push(`unknown stage ${body.stage}`);
    const isStopped = Number(body.usd) >= this.stopAtUsd;
    if (isStopped) {
      reading.status = "failed";
      this.stoppedAfter = body.stage === "checking" ? Infinity : Number(body.done);
    }
    return { status: 200, body: { stop: reading.status !== "running" } };
  }

  #keep(reading: Reading, sealed: unknown): Answer {
    if (typeof sealed !== "string" || sealed.length > MOST_CHARACTERS || /\s/.test(sealed)) {
      this.problems.push("a checkpoint that is not one");
      return refuse(422, "bad_result");
    }
    this.#checkpoint = { commit: reading.commit, sealed, kind: reading.kind };
    return { status: 200, body: {} };
  }

  #failed(reading: Reading, body: Record<string, unknown>): Answer {
    this.lastFailure = String(body.code);
    if (reading.status !== "ready" && body.sealed !== undefined) this.#keep(reading, body.sealed);
    if (reading.status === "running") reading.status = "failed";
    return { status: 200, body: {} };
  }

  #result(reading: Reading, result: Result): Answer {
    const problem = this.#problemWith(reading, result);
    if (problem) {
      this.problems.push(problem);
      reading.status = "failed";
      return refuse(422, "bad_result");
    }
    this.#merge(result);
    this.#notes = { commit: reading.commit, sealed: result.sealed, complete: result.receipt.complete };
    this.#checkpoint = null;
    this.latest = result;
    reading.status = "ready";
    if (reading.kind === "first") this.readEverything = false;
    return { status: 200, body: { url: "https://clevera.invalid/facts", waiting: result.changes.length } };
  }

  #problemWith(reading: Reading, result: Result): string | null {
    const { changes, same, absent, held, receipt } = result;
    if (result.commit !== reading.commit) return "the result is of another commit";
    if (result.kind === "update" && reading.kind === "first") return "a full reading came back as an update";
    const ids = [
      ...changes.map(({ id }) => id),
      ...same,
      ...absent.map(({ id }) => id),
      ...held.map(({ id }) => id),
    ];
    if (ids.some((id) => !FACT_ID.test(id))) return "an id has the wrong form";
    if (new Set(ids).size !== ids.length) return "a fact is in two lists";
    if (changes.length > 20_000 || JSON.stringify(result).length > 16_000_000)
      return "the result is too large";
    if (JSON.stringify(receipt).includes("/")) return "the receipt names a path";
    for (const { id, change, why, fact } of changes) {
      const known = this.facts.get(id);
      if (!known && change !== "new") return "a change of a fact nobody knows";
      if (known && known.presence !== "gone" && change === "new") return "a known fact came as new";
      if (why.length > 200 || fact.statement === "" || fact.statement.length > 400)
        return "a text is too long or empty";
      if ("files" in fact || "unit" in fact) return "a fact says which files it comes from";
    }
    const unknown = [...same, ...absent.map(({ id }) => id), ...held.map(({ id }) => id)].find(
      (id) => !this.facts.has(id),
    );
    return unknown ? "a list names a fact nobody knows" : null;
  }

  /** A new id with exactly the text of a fact that is gone, absent or not mentioned is that fact. */
  #recognize(result: Result): void {
    const mentioned = new Set([...result.same, ...result.held.map(({ id }) => id)]);
    for (const { id } of result.changes) mentioned.add(id);
    for (const { id, change, fact } of result.changes) {
      if (change !== "new" || this.facts.has(id)) continue;
      const same = [...this.facts].find(
        ([old, stored]) => !mentioned.has(old) && isSameText(stored.fact, fact),
      );
      if (same) this.facts.delete(same[0]);
    }
  }

  #merge(result: Result): void {
    this.#recognize(result);
    for (const { id, fact } of result.changes) this.facts.set(id, { fact, presence: "present" });
    for (const id of result.same) this.facts.get(id)!.presence = "present";
    for (const { id } of result.held) this.facts.get(id)!.presence = "held";
    for (const { id } of result.absent) {
      const stored = this.facts.get(id);
      if (stored) stored.presence = "gone";
    }
  }
}

const refuse = (status: number, error: string): Answer => ({ status, body: { error, message: error } });
