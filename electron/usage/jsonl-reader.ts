import { open } from "node:fs/promises";

const chunkBytes = 1024 * 1024;
/** A line longer than this is skipped without being held in memory. */
const maxLineBytes = 32 * 1024 * 1024;
const newline = 0x0a;

/**
 * Reads a JSONL file from `offset` to its end and calls `onLine` with each parsed line that
 * contains one of `markers`. Lines are tested as bytes first, so the large lines of a transcript
 * are never decoded. The file is opened read-only.
 *
 * Returns the offset after the last complete line, so the next scan of a grown file resumes there.
 */
export async function readJsonlFrom(
  path: string,
  offset: number,
  markers: string[],
  onLine: (value: unknown) => void,
): Promise<number> {
  const needles = markers.map((marker) => Buffer.from(marker));
  const handle = await open(path, "r");
  try {
    const chunk = Buffer.allocUnsafe(chunkBytes);
    let carry: Buffer | null = null;
    let dropping = false;
    let position = offset;
    let consumed = offset;

    /** True when the line carried a marker and parsed. */
    const emit = (line: Buffer): boolean => {
      if (!line.length || !needles.some((needle) => line.includes(needle))) return false;
      let value: unknown;
      try {
        value = JSON.parse(line.toString("utf8"));
      } catch {
        return false;
      }
      onLine(value);
      return true;
    };

    for (;;) {
      const { bytesRead } = await handle.read(chunk, 0, chunkBytes, position);
      if (bytesRead === 0) break;
      let start = 0;
      for (;;) {
        const end = chunk.indexOf(newline, start);
        if (end === -1 || end >= bytesRead) break;
        if (dropping) {
          dropping = false;
        } else {
          emit(carry ? Buffer.concat([carry, chunk.subarray(start, end)]) : chunk.subarray(start, end));
        }
        carry = null;
        start = end + 1;
        consumed = position + start;
      }
      if (start < bytesRead && !dropping) {
        const rest = Buffer.from(chunk.subarray(start, bytesRead));
        carry = carry ? Buffer.concat([carry, rest]) : rest;
        if (carry.length > maxLineBytes) {
          carry = null;
          dropping = true;
        }
      }
      position += bytesRead;
    }
    // A last line without a newline counts once it is complete JSON. Anything else may be half
    // written, so it is read again by the next scan.
    if (carry && emit(carry)) consumed = position;
    return consumed;
  } finally {
    await handle.close();
  }
}
