/**
 * Everything that is sent to Clevera, in one file. There are six calls. Facts and counts go in the clear; what names files
 * (`sealed`) is locked before it gets here. No call takes source code.
 */
import type { KnownFact, Result } from "../types.ts";
import { identityFor } from "./github-identity.ts";
import type { Passes } from "./keys.ts";
import { wait } from "./pace.ts";
import { Refused } from "./refused.ts";

const MOST_TRIES = 5;
const LONGEST_ANSWER_MS = 120_000;
const PROTOCOL = 2;
/** Clevera takes no more than this for `sealed`. */
export const MOST_SEALED_CHARACTERS = 8 * 1024 * 1024;

/** Notes or a checkpoint of an earlier run: locked with the commit it belongs to. */
export interface Locked {
  commit: string;
  sealed: string;
}

export interface Job {
  reading: string;
  /** "first": read everything, whatever is known already. */
  kind: "first" | "update";
  /** Most dollars this reading may cost. */
  caps: { first: number; update: number };
  passes: Passes | null;
  url: string;
  facts: KnownFact[];
  /** The latest facts that left the code. A reading without notes knows of them only from here. */
  gone: KnownFact[];
  /** Of the last finished reading. */
  notes: Locked | null;
  /** Of a reading that didn't finish. */
  resume: Locked | null;
}

export type Stage = "fetching" | "choosing" | "reading" | "checking";

export class Clevera {
  readonly #origin: string;
  readonly #source: string;
  #reading = "";

  constructor(server: string, source: string) {
    const address = new URL(server);
    const isThisMachine = address.hostname === "localhost" || address.hostname === "127.0.0.1";
    if (address.protocol !== "https:" && !isThisMachine) {
      throw new Refused("bad_server", "The server address must use https.");
    }
    this.#origin = address.origin;
    this.#source = source;
  }

  async start(
    commit: string,
    keys: "own" | "clevera",
    version: string,
  ): Promise<Job | { skip: string; message: string }> {
    const answer = await this.#call("start", { commit, keys, version, protocol: PROTOCOL });
    if ("skip" in answer) return answer as { skip: string; message: string };
    const job = answer as unknown as Job;
    this.#reading = job.reading;
    return job;
  }

  async passes(): Promise<Passes> {
    const answer = await this.#call("passes", {}, 1);
    return answer.passes as Passes;
  }

  /** `stop`: someone stopped the reading in Clevera, or its limit is used up. */
  async progress(stage: Stage, done: number, total: number, usd: number): Promise<{ stop: boolean }> {
    const answer = await this.#call("progress", { stage, done, total, usd }, 1);
    return { stop: answer.stop === true };
  }

  async checkpoint(sealed: string): Promise<void> {
    await this.#call("checkpoint", { sealed }, 1);
  }

  async result(result: Result): Promise<{ url: string; waiting: number }> {
    const answer = await this.#call("result", { result });
    return answer as unknown as { url: string; waiting: number };
  }

  /** `sealed`: how far the reading got, for the next run; null when nothing was read. */
  async failed(code: string, usd: number, sealed: string | null): Promise<void> {
    await this.#call("failed", sealed === null ? { code, usd } : { code, usd, sealed }, 2);
  }

  async #call(name: string, fields: object, tries = MOST_TRIES): Promise<Record<string, unknown>> {
    const reading = name === "start" ? {} : { reading: this.#reading };
    const body = JSON.stringify({ source: this.#source, ...reading, ...fields });
    for (let tried = 1; ; tried++) {
      // Clevera accepts each identity once, so every try gets a new one.
      const { status, answer } = await this.#send(name, body, await identityFor(this.#origin));
      if (status === 200 && answer) return answer;
      const mayHelpToAskAgain =
        status === 0 || status === 429 || status >= 500 || (status === 200 && !answer);
      if (!mayHelpToAskAgain || tried >= tries) {
        const code = typeof answer?.error === "string" ? answer.error : "no_answer";
        const message = typeof answer?.message === "string" ? answer.message : "Clevera did not answer.";
        throw new Refused(code, message);
      }
      await wait(Math.min(30_000, 1000 * 2 ** tried));
    }
  }

  /** Status 0: no connection, or no answer in time. */
  async #send(
    name: string,
    body: string,
    identity: string,
  ): Promise<{ status: number; answer: Record<string, unknown> | null }> {
    let status = 0;
    try {
      const response = await fetch(`${this.#origin}/api/code-reader/v1/${name}`, {
        method: "POST",
        // A redirect could hand our identity to another server.
        redirect: "error",
        headers: {
          authorization: `Bearer ${identity}`,
          "content-type": "application/json",
          accept: "application/json",
          "user-agent": "clevera-code-reader",
        },
        body,
        signal: AbortSignal.timeout(LONGEST_ANSWER_MS),
      });
      status = response.status;
      return { status, answer: (await response.json()) as Record<string, unknown> };
    } catch {
      // Reported by the status: `#call` decides whether to ask again.
      return { status, answer: null };
    }
  }
}
