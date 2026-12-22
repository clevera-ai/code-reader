// Notes for the next update name files, so Clevera stores them locked. The key comes from the commit's tree id: whoever has the
// repository can work it out, Clevera cannot.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const keyOf = (tree, salt) => Buffer.from(hkdfSync("sha256", tree, salt, "clevera code-reader notes v1", 32));
export function seal(notes, tree) {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyOf(tree, salt), iv);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify(notes))), c.final()]);
  return `v1.${Buffer.concat([salt, iv, c.getAuthTag(), body]).toString("base64")}`;
}
/** null when it does not open: the next reading then starts from the beginning. */
export function open(sealed, tree) {
  try {
    if (!sealed.startsWith("v1.")) return null;
    const b = Buffer.from(sealed.slice(3), "base64"), d = createDecipheriv("aes-256-gcm", keyOf(tree, b.subarray(0, 16)), b.subarray(16, 28));
    d.setAuthTag(b.subarray(28, 44));
    return JSON.parse(gunzipSync(Buffer.concat([d.update(b.subarray(44)), d.final()]), { maxOutputLength: 200e6 }).toString());
  } catch { return null; }
}
