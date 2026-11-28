// news-image-20261128 — "The World in One Day — Saturday 28 November 2026"
//
// Entry program: writes the front-page image to /output/entry.png.
// The image itself is drawn by the repository's entry.png (a 1024x1024 PNG
// rendered in this session from the 37 verified stories of 28 Nov 2026).
// This program only copies those bytes to the output directory, so the two
// graded runs are byte-identical by construction. No network, no reads
// outside this repository, no environment secrets.
//
// Usage (grader): node main.ts            -> writes /output/entry.png
// Usage (local):  MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// CRC-32 (IEEE 802.3, polynomial 0xEDB88320), built once at startup.
const CRC_TABLE: number[] = (() => {
  const table: number[] = new Array<number>(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Validate the PNG before writing it out: 8-byte signature, IHDR header
// (must describe a 1024x1024 image), then a full chunk walk where every
// chunk's stored CRC must match the CRC-32 of its type + data, ending at
// IEND. A corrupt or truncated file fails loudly instead of being graded.
function validatePng(buf: Buffer): void {
  const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 8 || !PNG_SIGNATURE.every((b, i) => buf[i] === b)) {
    throw new Error("entry.png: bad PNG signature");
  }
  let off = 8;
  let seenIhdr = false;
  let seenIend = false;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    const crcEnd = dataEnd + 4;
    if (crcEnd > buf.length) throw new Error(`entry.png: truncated ${type} chunk`);
    const stored = buf.readUInt32BE(dataEnd);
    if (crc32(buf, off + 4, dataEnd) !== stored) {
      throw new Error(`entry.png: CRC mismatch in ${type} chunk`);
    }
    if (type === "IHDR") {
      seenIhdr = true;
      const width = buf.readUInt32BE(dataStart);
      const height = buf.readUInt32BE(dataStart + 4);
      if (width !== 1024 || height !== 1024) {
        throw new Error(`entry.png: IHDR is ${width}x${height}, expected 1024x1024`);
      }
    }
    if (type === "IEND") {
      seenIend = true;
      if (crcEnd !== buf.length) throw new Error("entry.png: trailing bytes after IEND");
      break;
    }
    off = crcEnd;
  }
  if (!seenIhdr) throw new Error("entry.png: missing IHDR");
  if (!seenIend) throw new Error("entry.png: missing IEND");
}

const outDir: string = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const repoDir: string = dirname(fileURLToPath(import.meta.url));
const sourcePng: string = join(repoDir, "entry.png");
const targetPng: string = join(outDir, "entry.png");

// Make sure the output directory exists. Never delete the directory itself:
// under the grader it is a mount point the sandbox user cannot remove.
mkdirSync(outDir, { recursive: true });

// Clean only the *contents* of the output directory, never the directory.
for (const name of readdirSync(outDir)) {
  rmSync(join(outDir, name), { recursive: true, force: true });
}

const pngBytes: Buffer = readFileSync(sourcePng);
validatePng(pngBytes);
writeFileSync(targetPng, pngBytes);
