/**
 * When a run has to stop. Reading ends at the time limit, at the spending limit, or when a provider is out of reach; what
 * was read by then is still checked and sent, so some time is kept back for that. Nothing here ends the process.
 */

export type StopCause = "time" | "cap" | "provider";

const MINUTE = 60_000;
/** Kept back for checking and sending what was read. */
const FINISHING_SHARE = 0.12;

export class RunLimits {
  /** Why reading stopped early; null while it goes on, and when everything was read. */
  cause: StopCause | null = null;
  readonly #readUntil: number;
  readonly #finishUntil: number;
  readonly #halfTime: number;
  #finishing = false;

  constructor(minutes: number) {
    this.#finishUntil = Date.now() + minutes * MINUTE;
    this.#readUntil = this.#finishUntil - minutes * MINUTE * FINISHING_SHARE;
    this.#halfTime = (Date.now() + this.#readUntil) / 2;
  }

  /** False in the second half of the reading: from there a slow answer could cost a part of the code its turn. */
  get hasTime(): boolean {
    return Date.now() < this.#halfTime;
  }

  /** The first cause is the one that is reported. */
  stopReading(cause: StopCause): void {
    this.cause ??= cause;
  }

  /** True when no new part may be started. */
  get readingIsOver(): boolean {
    if (Date.now() >= this.#readUntil) this.stopReading("time");
    return this.cause !== null;
  }

  /** Reading is done; from here the time that was kept back may be used. */
  startFinishing(): void {
    this.#finishing = true;
  }

  /** May a call to a model still start, or wait for its turn? */
  mayCall(): boolean {
    return this.#finishing ? Date.now() < this.#finishUntil : !this.readingIsOver;
  }
}
