/**
 * The shape of every answer a model may give. The providers are asked to keep to it, and `fits` checks that they did: an
 * answer that doesn't fit is asked again and never used.
 */
import type { Fact } from "../types.ts";

export type Schema =
  | { type: "string"; enum?: readonly string[] }
  | { type: "boolean" }
  | { type: "array"; items: Schema }
  | { type: "object"; additionalProperties: false; required: string[]; properties: Record<string, Schema> };

const text: Schema = { type: "string" };
const yesOrNo: Schema = { type: "boolean" };
const list = (items: Schema): Schema => ({ type: "array", items });
const oneOf = (...values: string[]): Schema => ({ type: "string", enum: values });
const object = (properties: Record<string, Schema>): Schema => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});

const FACT = object({
  kind: oneOf("task", "screen", "action", "field", "limit", "permission", "message", "setting"),
  area: text,
  screen: text,
  route: text,
  statement: text,
  steps: list(text),
  labels: list(text),
  values: list(object({ name: text, value: text })),
  roles: list(text),
  plans: list(text),
  needs: list(text),
  available: yesOrNo,
  gate: oneOf("none", "flag", "plan", "role", "unknown"),
  files: list(text),
});

/** A fact as a model writes it: with the files it rests on, which stay in the run. */
export type WrittenFact = Fact & { files: string[] };

/** Something a customer comes to do, as a reader lists it: one of `controls` finishes it. */
export interface WrittenTask {
  does: string;
  controls: string[];
  fact: WrittenFact;
}
const TASKS = list(object({ does: text, controls: list(text), fact: FACT }));

/** Known facts go to a model as `f1`, `f2`…; its answers use the same short names. */
export type Verdict = "same" | "wording" | "meaning" | "absent";

export interface PlanAnswer {
  product: string;
  shared: string[];
  skip: { path: string; reason: string }[];
  look_inside: string[];
}
export const PLAN = object({
  product: text,
  shared: list(text),
  skip: list(object({ path: text, reason: text })),
  look_inside: list(text),
});

/** Tasks come first, so that nothing else is written before they are all there. */
export interface WrittenAnswer {
  tasks: WrittenTask[];
  facts: WrittenFact[];
}
export const WRITTEN = object({ tasks: TASKS, facts: list(FACT) });

/** Things come first: what isn't listed is easily passed over. */
export interface DetailsAnswer {
  things: { name: string; told_by: string }[];
  facts: WrittenFact[];
}
export const DETAILS = object({
  things: list(object({ name: text, told_by: text })),
  facts: list(FACT),
});

export interface TasksAgainAnswer {
  tasks: { ref: string; fact: WrittenFact }[];
}
export const TASKS_AGAIN = object({ tasks: list(object({ ref: text, fact: FACT })) });

export interface VerdictsAnswer {
  known: { ref: string; verdict: Verdict; why: string; changed_line: string; now: WrittenFact[] }[];
  facts: WrittenFact[];
}
/** `now` holds one fact when it reads differently now, else nothing. `changed_line` is the line of the change that did it. */
export const VERDICTS = object({
  known: list(
    object({
      ref: text,
      verdict: oneOf("same", "wording", "meaning", "absent"),
      why: text,
      changed_line: text,
      now: list(FACT),
    }),
  ),
  facts: list(FACT),
});

export interface AddedAnswer {
  facts: { changed_line: string; fact: WrittenFact }[];
}
/** What a change brought, each with the line that brought it. */
export const ADDED = object({ facts: list(object({ changed_line: text, fact: FACT })) });

export interface CorrectionsAnswer {
  drop: { ref: string; why: string }[];
  fix: { ref: string; fact: WrittenFact }[];
}
export const CORRECTIONS = object({
  drop: list(object({ ref: text, why: text })),
  fix: list(object({ ref: text, fact: FACT })),
});

export interface WeighedAnswer {
  keep_old: string[];
}
export const WEIGHED = object({ keep_old: list(text) });

export interface RulesAnswer {
  rules: { what: string; rule: string; files: string[] }[];
}
export const RULES = object({ rules: list(object({ what: text, rule: text, files: list(text) })) });

export interface ExistingAnswer {
  things: { what: string; is_there: boolean; rule: string; files: string[] }[];
  look_up: string[];
}
export const EXISTING = object({
  things: list(object({ what: text, is_there: yesOrNo, rule: text, files: list(text) })),
  look_up: list(text),
});

export interface RepeatsAnswer {
  /** `lost`: what a customer would lose if only the other one were kept. */
  facts: { ref: string; same_as: string; lost: string }[];
  better: { ref: string; fact: WrittenFact }[];
  conflicts: { refs: string[]; question: string }[];
}
/** Every fact gets an entry: a list of repeats only names those that caught the eye. */
export const REPEATS = object({
  facts: list(object({ ref: text, same_as: text, lost: text })),
  better: list(object({ ref: text, fact: FACT })),
  conflicts: list(object({ refs: list(text), question: text })),
});

export interface Proof {
  ref: string;
  /** Lines of the code, copied. Those that aren't in it prove nothing. */
  decided_by: string;
  met_at: string;
  /** Of a fact with steps: the control that finishes it. */
  finished_by: { controls: string[]; line: string };
  /** Every condition in the way. All but the obvious ones become the fact's `roles`, `plans` and `needs`. */
  needs: { kind: "role" | "plan" | "need" | "obvious"; what: string; line: string }[];
  /** Of a part that several screens or kinds of thing share: those the fact names, each with the line that puts it there. */
  there_for: { what: string; line: string }[];
  /** In an update: the lines by which the change gets to a customer, from the changed one to what they meet. */
  way: string[];
  /** Of a corrected fact: what it doesn't say any more, with the changed line that made it false. */
  gone: { what: string; line: string }[];
  result: "right" | "fix" | "drop" | "look_up";
  look_up: string[];
  fact: WrittenFact[];
}
export interface ProofsAnswer {
  proofs: Proof[];
}
export const PROOFS = object({
  proofs: list(
    object({
      ref: text,
      decided_by: text,
      met_at: text,
      finished_by: object({ controls: list(text), line: text }),
      needs: list(object({ kind: oneOf("role", "plan", "need", "obvious"), what: text, line: text })),
      there_for: list(object({ what: text, line: text })),
      way: list(text),
      gone: list(object({ what: text, line: text })),
      result: oneOf("right", "fix", "drop", "look_up"),
      look_up: list(text),
      fact: list(FACT),
    }),
  ),
});

export interface JoinedAnswer {
  covered: { ref: string; by: string }[];
  join: { refs: string[]; fact: WrittenFact }[];
}
export const JOINED = object({
  covered: list(object({ ref: text, by: text })),
  join: list(object({ refs: list(text), fact: FACT })),
});

export interface ReviewAnswer {
  tasks: WrittenTask[];
  facts: WrittenFact[];
  drop: { ref: string; why: string }[];
}
export const REVIEW = object({
  tasks: TASKS,
  facts: list(FACT),
  drop: list(object({ ref: text, why: text })),
});

export interface MatchesAnswer {
  matches: { ref: string; same_as: string; verdict: "same" | "adds" | "meaning"; why: string }[];
}
export const MATCHES = object({
  matches: list(object({ ref: text, same_as: text, verdict: oneOf("same", "adds", "meaning"), why: text })),
});

export interface AreasAnswer {
  place: { ref: string; area: string }[];
}
export const AREAS = object({ place: list(object({ ref: text, area: text })) });

export interface CheckAnswer {
  drop: { ref: string; why: string; better: string }[];
  ask: { ref: string; question: string }[];
  tasks: { fact: WrittenFact; from: string[]; instead_of: string[] }[];
}
export const CHECK = object({
  drop: list(object({ ref: text, why: text, better: text })),
  ask: list(object({ ref: text, question: text })),
  tasks: list(object({ fact: FACT, from: list(text), instead_of: list(text) })),
});

export interface EffectsAnswer {
  facts: string[];
}
export const EFFECTS = object({ facts: list(text) });

/** Is this value exactly what the schema asks for? */
export function fits(schema: Schema, value: unknown): boolean {
  switch (schema.type) {
    case "string":
      return typeof value === "string" && (!schema.enum || schema.enum.includes(value));
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value) && value.every((item) => fits(schema.items, item));
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
      const fields = value as Record<string, unknown>;
      return schema.required.every((name) => fits(schema.properties[name], fields[name]));
    }
  }
}
