/**
 * The AI keys of this run: the customer's own, or Clevera's temporary passes. A pass lasts an hour at most, so new ones are
 * asked for before the old ones end; when that fails it is tried again, every time the run reports to Clevera.
 */
export interface Passes {
  openai: { token: string; expires_at: number };
  anthropic: { token: string; expires_at: number };
}

export interface OwnKeys {
  openai: string;
  anthropic: string;
}

const RENEW_BEFORE_MS = 5 * 60_000;

/** Keeps a value out of the run's log, should anything ever print it. */
export function mask(secret: string): void {
  if (process.env.GITHUB_ACTIONS) process.stdout.write(`::add-mask::${secret}\n`);
}

export class Keys {
  readonly areOwn: boolean;
  openai: string;
  anthropic: string;
  #endsAt = Infinity;
  #renewing: Promise<void> | null = null;
  readonly #renew: () => Promise<Passes>;

  constructor(keys: OwnKeys | Passes, renew: () => Promise<Passes>) {
    this.#renew = renew;
    if (typeof keys.openai === "string") {
      const own = keys as OwnKeys;
      this.areOwn = true;
      this.openai = own.openai;
      this.anthropic = own.anthropic;
      mask(own.openai);
      mask(own.anthropic);
    } else {
      this.areOwn = false;
      this.openai = "";
      this.anthropic = "";
      this.#take(keys as Passes);
    }
  }

  /** Gets new passes when the old ones end soon. False: it was needed and didn't work this time. */
  async keepFresh(): Promise<boolean> {
    if (this.areOwn || this.#endsAt - Date.now() > RENEW_BEFORE_MS) return true;
    this.#renewing ??= this.#renew()
      .then((passes) => this.#take(passes))
      .finally(() => (this.#renewing = null));
    try {
      await this.#renewing;
      return true;
    } catch {
      // The caller comes back in some seconds, and the old passes work until they end.
      return false;
    }
  }

  #take(passes: Passes): void {
    mask(passes.openai.token);
    mask(passes.anthropic.token);
    this.openai = passes.openai.token;
    this.anthropic = passes.anthropic.token;
    this.#endsAt = Math.min(passes.openai.expires_at, passes.anthropic.expires_at) * 1000;
  }
}
