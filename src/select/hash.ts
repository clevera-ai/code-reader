import { createHash } from "node:crypto";

/** Tells whether a text is still the same. No text, no hash. */
export function shortHash(text: string): string {
  return text === "" ? "" : createHash("sha256").update(text).digest("hex").slice(0, 16);
}
