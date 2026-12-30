/** What can go wrong at the scripted models. */
export interface Faults {
  /** Share of calls that end in a server error. */
  fails: number;
  /** Share of answers that are not what was asked for. */
  nonsense: number;
  /** Milliseconds of this computer's time an answer takes. */
  slowMs: number;
  /** Of the reader's own (faster) minutes; 0 for no limit. */
  tokensPerMinute: number;
  checkerIsDown: boolean;
  /** What a question at half the price meets: no room for it, or an account that can't have it. */
  noHalfPrice: "full" | "forbidden" | null;
  /** What the reading model says an answer took, thinking included; 0 for the length of the answer. */
  outputTokens: number;
}

export const NO_FAULTS: Faults = {
  fails: 0,
  nonsense: 0,
  slowMs: 0,
  tokensPerMinute: 0,
  checkerIsDown: false,
  noHalfPrice: null,
  outputTokens: 0,
};
