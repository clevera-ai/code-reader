/**
 * Locks what a run remembers. The notes name files, so Clevera stores them encrypted. The key is made from the id of the
 * commit's file tree: whoever has the repository can work it out, Clevera cannot.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const FORMAT = "v2.";
const PURPOSE = "clevera code-reader notes v2";
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** Notes of the largest repositories stay far below this; it stops a file made to unpack without end. */
const MOST_UNPACKED_BYTES = 400_000_000;

function keyFor(treeId: string, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", treeId, salt, PURPOSE, 32));
}

export function seal(value: unknown, treeId: string): string {
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyFor(treeId, salt), nonce);
  const packed = gzipSync(JSON.stringify(value));
  const locked = Buffer.concat([cipher.update(packed), cipher.final()]);
  return FORMAT + Buffer.concat([salt, nonce, cipher.getAuthTag(), locked]).toString("base64");
}

/** Null when it can't be opened: made for another commit, damaged, or by another version. The caller then does without. */
export function open(sealed: string, treeId: string): unknown {
  if (!sealed.startsWith(FORMAT)) return null;
  const bytes = Buffer.from(sealed.slice(FORMAT.length), "base64");
  const nonceStart = SALT_BYTES;
  const tagStart = nonceStart + NONCE_BYTES;
  const lockedStart = tagStart + TAG_BYTES;
  if (bytes.length <= lockedStart) return null;
  try {
    const key = keyFor(treeId, bytes.subarray(0, nonceStart));
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(nonceStart, tagStart));
    decipher.setAuthTag(bytes.subarray(tagStart, lockedStart));
    const packed = Buffer.concat([decipher.update(bytes.subarray(lockedStart)), decipher.final()]);
    return JSON.parse(gunzipSync(packed, { maxOutputLength: MOST_UNPACKED_BYTES }).toString());
  } catch {
    // A wrong key and damaged bytes look the same here, and both mean the same to the caller.
    return null;
  }
}
