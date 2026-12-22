/** All checks without a network or an AI: `npm test`. Each file proves one of the promises in the README. */
import { finish } from "./expect.ts";
import { checkSafety } from "./safety.ts";
import { checkSecrets } from "./secrets.ts";

checkSecrets();
await checkSafety();
finish();
