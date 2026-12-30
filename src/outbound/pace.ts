/**
 * How fast we ask, and how much we spend.
 *
 * Every AI account has its own limits. `Pace` starts with a few questions at a time, asks more while all goes well, and
 * slows down when the provider says so: a small account finishes slowly instead of failing. `Budget` reserves the most a
 * call can cost before the call is made, so the limit can't be passed by calls that run at the same time.
 */
import { ModelError } from "./model-error.ts";

const FIRST_AT_ONCE = 8;
const MOST_AT_ONCE = 100;
const LOOK_AGAIN_MS = 250;
const MOST_TRIES = 5;
const LONGEST_PAUSE_MS = 60_000;

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** What a provider said about its limits, in the headers of an answer. */
export interface AccountLimits {
  tokensPerMinute: number;
  tokensLeft: number;
}

export class Pace {
  #atOnce = FIRST_AT_ONCE;
  #running = 0;
  #neverLimited = true;
  #pausedUntil = 0;
  #pauses = 0;
  #slowedAt = 0;
  #account: (AccountLimits & { at: number }) | null = null;

  /** Waits until a question of this size may be sent. */
  async turn(tokens: number, mayWait: () => boolean): Promise<void> {
    while (!this.#isFree(tokens)) {
      if (!mayWait()) throw new ModelError("over");
      await wait(LOOK_AGAIN_MS);
    }
    if (!mayWait()) throw new ModelError("over");
    this.#running++;
    if (this.#account) this.#account.tokensLeft -= tokens;
  }

  leave(): void {
    this.#running--;
  }

  /** The account's own numbers, when the provider sends them. */
  heard(limits: AccountLimits | null): void {
    if (limits) this.#account = { ...limits, at: Date.now() };
  }

  wentWell(): void {
    this.#pauses = 0;
    // Doubles every round until the first limit, then grows by one a round.
    this.#atOnce = Math.min(MOST_AT_ONCE, this.#atOnce + (this.#neverLimited ? 1 : 1 / this.#atOnce));
  }

  /** `seconds`: how long the provider asks us to wait; null when it doesn't say. */
  wasLimited(seconds: number | null): void {
    const now = Date.now();
    this.#neverLimited = false;
    // Many calls hit the same limit together; that is one reason to slow down, not many.
    if (now > this.#pausedUntil && now - this.#slowedAt > 1000) {
      this.#atOnce = Math.max(1, Math.floor(this.#atOnce / 2));
      this.#slowedAt = now;
      this.#pauses++;
    }
    const pause = seconds === null ? 1000 * 2 ** this.#pauses : seconds * 1000;
    this.#pausedUntil = Math.max(this.#pausedUntil, now + Math.min(LONGEST_PAUSE_MS, pause));
  }

  #isFree(tokens: number): boolean {
    const now = Date.now();
    if (this.#running >= Math.floor(this.#atOnce) || now < this.#pausedUntil) return false;
    if (!this.#account || this.#running === 0) return true;
    const { tokensLeft, tokensPerMinute, at } = this.#account;
    return tokensLeft + ((now - at) / 60_000) * tokensPerMinute >= tokens;
  }
}

/** How one try went. */
export type Try<Answer> =
  | { answer: Answer }
  | { limited: true; seconds: number | null }
  | { failed: true; seconds?: number; isNoFault?: true };

/** Asks until there is an answer. Waiting for a rate limit doesn't count as a failure; only the run's end stops it. */
export async function persist<Answer>(
  pace: Pace,
  tokens: number,
  mayWait: () => boolean,
  attempt: () => Promise<Try<Answer>>,
): Promise<Answer> {
  for (let failures = 0; failures < MOST_TRIES;) {
    await pace.turn(tokens, mayWait);
    let outcome: Try<Answer>;
    try {
      outcome = await attempt();
    } finally {
      pace.leave();
    }
    if ("answer" in outcome) {
      pace.wentWell();
      return outcome.answer;
    }
    if ("limited" in outcome) {
      pace.wasLimited(outcome.seconds);
      continue;
    }
    // It can be asked again at once, in another way.
    if (outcome.isNoFault) continue;
    failures++;
    if (failures < MOST_TRIES) await wait((outcome.seconds ?? 2 ** failures) * 1000);
  }
  throw new ModelError("no answer");
}

export class Budget {
  spent = 0;
  readonly cap: number;
  #limit: number;
  #reserved = 0;
  #waiting: (() => void)[] = [];

  constructor(cap: number) {
    this.cap = cap;
    this.#limit = cap;
  }

  /** What may still be spent, calls that are running left out. */
  get left(): number {
    return Math.max(0, this.#limit - this.spent);
  }

  /** Leaves this share of the money for later steps. */
  keepBack(share: number): void {
    this.#limit = this.cap * (1 - share);
  }

  /** From here everything may be spent. */
  release(): void {
    this.#limit = this.cap;
    this.#wake();
  }

  /** Sets the most a call can cost aside. The function it returns takes what it did cost. */
  async reserve(most: number): Promise<(cost: number) => void> {
    while (this.spent + this.#reserved + most > this.#limit) {
      // Calls that are running may give back some of what they reserved; without any, the limit is really reached.
      if (this.#reserved === 0 || this.spent + most > this.#limit) throw new ModelError("cap");
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#reserved += most;
    return (cost) => {
      this.#reserved = Math.max(0, this.#reserved - most);
      if (this.#reserved < 1e-9) this.#reserved = 0;
      this.spent += cost;
      this.#wake();
    };
  }

  #wake(): void {
    const waiting = this.#waiting;
    this.#waiting = [];
    for (const goOn of waiting) goOn();
  }
}
