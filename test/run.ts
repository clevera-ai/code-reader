/** All checks without a network or an AI: `npm test`. Each file proves one of the promises in the README. */
import { checkArchive } from "./archive.ts";
import { checkConnections } from "./connections.ts";
import { finish } from "./expect.ts";
import { checkProof } from "./proof.ts";
import { checkSafety } from "./safety.ts";
import { checkSeal } from "./seal.ts";
import { checkSecrets } from "./secrets.ts";
import { checkSelection } from "./selection.ts";
import { checkUnits } from "./units.ts";
import { checkUpdates } from "./updates.ts";
import { checkWording } from "./wording.ts";

checkConnections();
await checkArchive();
await checkSelection();
await checkWording();
await checkUnits();
await checkUpdates();
await checkProof();
checkSecrets();
await checkSafety();
checkSeal();
finish();
