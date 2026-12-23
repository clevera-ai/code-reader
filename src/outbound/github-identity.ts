/**
 * Asks GitHub for a signed statement of which repository, branch and workflow is running. It is made out to one server
 * only, lives for minutes, and is what Clevera accepts instead of a shared password.
 */
import { mask } from "./keys.ts";
import { wait } from "./pace.ts";
import { Refused } from "./refused.ts";

const MOST_TRIES = 4;

export async function identityFor(server: string): Promise<string> {
  const address = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const token = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!address || !token) {
    throw new Refused(
      "no_identity",
      "GitHub gave this run no identity. The workflow file needs `id-token: write` under `permissions`.",
    );
  }
  for (let tried = 1; tried <= MOST_TRIES; tried++) {
    try {
      const response = await fetch(`${address}&audience=${encodeURIComponent(server)}`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) {
        const { value } = (await response.json()) as { value: string };
        mask(value);
        return value;
      }
    } catch {
      // A network failure is tried again like any other bad answer.
    }
    if (tried < MOST_TRIES) await wait(1000 * 2 ** tried);
  }
  throw new Refused("no_identity", "GitHub did not confirm this run's identity. Run the workflow again.");
}
