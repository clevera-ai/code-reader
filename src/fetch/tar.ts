/**
 * Reads a tar archive while it arrives, one entry at a time and in memory only. Nothing is unpacked to disk, and an entry
 * the caller does not ask for is passed over without being kept.
 */

export interface ArchiveEntry {
  path: string;
  size: number;
  /** A link points somewhere else and is never followed. */
  kind: "file" | "folder" | "link";
  /** The content. Ask before going on to the next entry; what was not asked for is gone. */
  read(): Promise<Buffer>;
}

/** The archive stopped in the middle or is not a tar. Fetching it again may help. */
export class BrokenArchive extends Error {
  constructor() {
    super("broken_archive");
    this.name = "BrokenArchive";
  }
}

/** Tar works in blocks: a header of one block, then the content, filled up to a whole block. */
const BLOCK = 512;
/** Names and comments come as entries of their own. None is near this size in a real archive. */
const LARGEST_EXTRA_HEADER = 1_000_000;

export async function* entriesOf(stream: AsyncIterable<Buffer>): AsyncGenerator<ArchiveEntry> {
  const bytes = new ByteReader(stream);
  let longPath: string | null = null;
  let longSize: number | null = null;

  while (true) {
    const header = await bytes.take(BLOCK);
    // An empty block marks the end.
    if (header.every((byte) => byte === 0)) return;

    const type = textAt(header, 156, 1) || "0";
    const size = longSize ?? numberAt(header, 124, 12);
    if (!Number.isSafeInteger(size) || size < 0) throw new BrokenArchive();
    const paddedSize = Math.ceil(size / BLOCK) * BLOCK;

    // `x` and `L` hold a name or size too long for the header of the entry after them; `g` holds a comment.
    if (type === "x" || type === "L" || type === "g") {
      if (size > LARGEST_EXTRA_HEADER) throw new BrokenArchive();
      const content = (await bytes.take(paddedSize)).subarray(0, size);
      if (type === "L") longPath = untilZero(content.toString("utf8"));
      if (type === "x") {
        const extra = extraFields(content);
        longPath = extra.get("path") ?? longPath;
        longSize = extra.has("size") ? Number(extra.get("size")) : null;
      }
      continue;
    }

    const folder = textAt(header, 345, 155);
    const path = longPath ?? (folder ? `${folder}/` : "") + textAt(header, 0, 100);
    longPath = null;
    longSize = null;

    let isRead = false;
    yield {
      path,
      size,
      kind: type === "0" || type === "7" ? "file" : type === "5" ? "folder" : "link",
      read: async () => {
        isRead = true;
        return (await bytes.take(paddedSize)).subarray(0, size);
      },
    };
    if (!isRead) await bytes.skip(paddedSize);
  }
}

function untilZero(text: string): string {
  const zero = text.indexOf("\0");
  return zero < 0 ? text : text.slice(0, zero);
}

function textAt(header: Buffer, start: number, length: number): string {
  return untilZero(header.toString("utf8", start, start + length));
}

/** Written as octal text, or for very large files as a plain number with the first bit set. */
function numberAt(header: Buffer, start: number, length: number): number {
  if (header[start]! & 0x80) return header.readUIntBE(start + length - 6, 6);
  const text = textAt(header, start, length).trim();
  if (!/^[0-7]+$/.test(text)) throw new BrokenArchive();
  return parseInt(text, 8);
}

/** Lines such as `30 path=some/long/path\n`; the number is the length of the whole line in bytes. */
function extraFields(content: Buffer): Map<string, string> {
  const fields = new Map<string, string>();
  let position = 0;
  while (position < content.length) {
    const space = content.indexOf(" ", position);
    const length = Number(content.toString("utf8", position, space));
    if (space < 0 || !Number.isInteger(length) || length <= 0) break;
    const line = content.toString("utf8", space + 1, position + length - 1);
    const equals = line.indexOf("=");
    fields.set(line.slice(0, equals), line.slice(equals + 1));
    position += length;
  }
  return fields;
}

/** Hands out exactly as many bytes as asked for, whatever pieces they arrive in. */
class ByteReader {
  private readonly pieces: AsyncIterator<Buffer>;
  private current: Buffer = Buffer.alloc(0);

  constructor(stream: AsyncIterable<Buffer>) {
    this.pieces = stream[Symbol.asyncIterator]();
  }

  async take(length: number): Promise<Buffer> {
    if (this.current.length < length) {
      const pieces = [this.current];
      let available = this.current.length;
      while (available < length) {
        const piece = await this.next();
        pieces.push(piece);
        available += piece.length;
      }
      this.current = Buffer.concat(pieces, available);
    }
    const taken = this.current.subarray(0, length);
    this.current = this.current.subarray(length);
    return taken;
  }

  async skip(length: number): Promise<void> {
    let left = length;
    while (left > this.current.length) {
      left -= this.current.length;
      this.current = await this.next();
    }
    this.current = this.current.subarray(left);
  }

  private async next(): Promise<Buffer> {
    const { value, done } = await this.pieces.next();
    if (done) throw new BrokenArchive();
    return value;
  }
}
