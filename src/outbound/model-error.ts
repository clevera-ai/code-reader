/** Why a question to a model got no usable answer. */

export type ModelProblem =
  /** Several tries gave nothing usable. Another part may still work. */
  | "no answer"
  /** The provider doesn't accept our key, or the account has no credit. Nothing will work. */
  | "refused"
  /** The next call could go over the spending limit. */
  | "cap"
  /** The run's time is over. */
  | "over"
  /** The question is larger than the account may send in a minute. */
  | "too large";

export class ModelError extends Error {
  readonly problem: ModelProblem;

  constructor(problem: ModelProblem) {
    super(problem);
    this.name = "ModelError";
    this.problem = problem;
  }
}

export function problemOf(error: unknown): ModelProblem {
  if (error instanceof ModelError) return error.problem;
  throw error;
}
