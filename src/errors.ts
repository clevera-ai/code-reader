/**
 * The named reasons a run can end early. The name is all that is ever sent or shown: an error never quotes source code.
 */

export type StopReason =
  "bad_input" | "fetch_refused" | "too_large" | "nothing_to_read" | "cap_reached" | "model_unavailable";

export class ReaderError extends Error {
  readonly code: StopReason;

  constructor(code: StopReason) {
    super(code);
    this.name = "ReaderError";
    this.code = code;
  }
}

/** GitHub no longer has this commit (after a force push). Only a 404 or 422 may say so; a brief outage never does. */
export class CommitGone extends Error {
  constructor() {
    super("commit_gone");
    this.name = "CommitGone";
  }
}
