/**
 * The few lines the checks need. A check is a sentence and a comparison; a wrong one is printed and fails the run.
 */
import { isDeepStrictEqual } from "node:util";

let passed = 0;
let failed = 0;

export function expect(promise: string, actual: unknown, expected: unknown): void {
  if (isDeepStrictEqual(actual, expected)) {
    passed++;
    return;
  }
  failed++;
  console.error(`NOT TRUE  ${promise}`);
  console.error(`  expected ${JSON.stringify(expected)}`);
  console.error(`  got      ${JSON.stringify(actual)?.slice(0, 2000)}`);
}

export function finish(): void {
  console.log(`${passed} checks passed, ${failed} failed.`);
  process.exitCode = failed > 0 ? 1 : 0;
}
