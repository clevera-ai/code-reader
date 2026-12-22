/**
 * Loaded before `src/main.ts` in a replay. The reader runs as it is; only what is outside of it is replaced: every
 * connection goes to a server on this computer, and the clock runs faster so that waiting for a minute takes a second.
 */
import { createRequire, syncBuiltinESMExports } from "node:module";

const server = process.env.REPLAY_SERVER!;
const speed = Number(process.env.REPLAY_SPEED ?? 60);

const realFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const address = new URL(input instanceof Request ? input.url : String(input));
  const to = `${server}/${address.hostname}${address.pathname}${address.search}`;
  // A signal with a real minute in it would outlast the replay, but calls to this computer don't hang.
  return realFetch(to, { ...options, redirect: options?.redirect ?? "manual" });
};

const realNow = Date.now.bind(Date);
const startedAt = realNow();
Date.now = () => startedAt + (realNow() - startedAt) * speed;

const realTimeout = globalThis.setTimeout;
const realInterval = globalThis.setInterval;
const quickTimeout = (work: () => void, ms = 0, ...rest: unknown[]) =>
  realTimeout(work, ms / speed, ...(rest as []));
const quickInterval = (work: () => void, ms = 0) => realInterval(work, ms / speed);
globalThis.setTimeout = Object.assign(quickTimeout, { __promisify__: realTimeout.__promisify__ }) as never;
globalThis.setInterval = quickInterval as never;
const timers = createRequire(import.meta.url)("node:timers/promises") as {
  setTimeout: (ms?: number) => Promise<void>;
};
timers.setTimeout = (ms = 0) => new Promise((resolve) => void realTimeout(resolve, ms / speed));
syncBuiltinESMExports();
