/**
 * Every 20 seconds: tells Clevera how far the run is, renews the AI passes in time, and once a minute saves how far the
 * reading got. Clevera takes a run that is silent for ten minutes to be dead.
 */
import type { Clevera } from "./outbound/clevera.ts";
import { Refused } from "./outbound/refused.ts";
import type { ProgressLine } from "./report/log.ts";

const EVERY_MS = 20_000;
const CHECKPOINT_EVERY_MS = 60_000;

export interface HeartbeatParts {
  clevera: Clevera;
  progress: ProgressLine;
  spent(): number;
  keepKeysFresh(): Promise<boolean>;
  /** The reading so far, locked. Null: nothing to save yet, or too large to save. */
  lock(): string | null;
  /** Clevera ended the reading. */
  onStopped(message: string): Promise<void>;
}

export class Heartbeat {
  readonly #heart: HeartbeatParts;
  readonly #timer: NodeJS.Timeout;
  #savedAt = Date.now();
  #savedAtStep = "";
  #isBeating = false;
  #isStopped = false;

  constructor(heart: HeartbeatParts) {
    this.#heart = heart;
    this.#timer = setInterval(() => void this.#beat(), EVERY_MS);
    void this.#beat();
  }

  stop(): void {
    this.#isStopped = true;
    clearInterval(this.#timer);
  }

  async #beat(): Promise<void> {
    // A slow answer must not pile up calls.
    if (this.#isBeating) return;
    this.#isBeating = true;
    const { clevera, progress, spent } = this.#heart;
    try {
      await this.#heart.keepKeysFresh();
      const { stop } = await clevera.progress(progress.stage, progress.done, progress.total, spent());
      if (this.#isStopped) return;
      if (stop) await this.#heart.onStopped("Stopped in Clevera.");
      else await this.#save();
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      // No answer this time is no harm: the next beat comes in 20 seconds. That the reading is over is final.
      if (error.code === "reading_over" && !this.#isStopped) await this.#heart.onStopped(error.message);
    } finally {
      this.#isBeating = false;
    }
  }

  async #save(): Promise<void> {
    const { progress, clevera } = this.#heart;
    const step = `${progress.stage} ${progress.done}`;
    if (Date.now() - this.#savedAt < CHECKPOINT_EVERY_MS || step === this.#savedAtStep) return;
    const sealed = this.#heart.lock();
    if (sealed === null) return;
    await clevera.checkpoint(sealed);
    this.#savedAt = Date.now();
    this.#savedAtStep = step;
  }
}
