// main.ts — news-image-20261128 v2 entrypoint.
//
// Reads the baked front-page PNG that sits next to this file, validates its
// bytes (PNG signature, IHDR 1024x1024, CRC-32 over every chunk), then
// writes the validated bytes to the output directory (default /output).
// No network, no randomness, no timestamps: two runs are byte-identical.

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "entry.png");
const OUT_DIR = process.env.OUT_DIR ?? "/output";
const OUT_FILE = join(OUT_DIR, "entry.png");

const PNG_SIG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

// CRC-32 (IEEE 802.3) table, built once at startup.
const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function fail(msg: string): never {
  console.error(`main.ts: ${msg}`);
  process.exit(1);
}

function main(): void {
  const bytes = readFileSync(SRC);
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(PNG_SIG)) {
    fail("entry.png: bad PNG signature");
  }
  // Walk chunks: length(4) + type(4) + data + crc(4).
  let off = 8;
  let sawIhdr = false;
  let sawIend = false;
  let endOff = 0;
  while (off + 12 <= bytes.length) {
    const len = bytes.readUInt32BE(off);
    const type = bytes.toString("latin1", off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    const crcOff = dataEnd;
    if (dataEnd + 4 > bytes.length) {
      fail(`entry.png: truncated chunk ${type}`);
    }
    const stored = bytes.readUInt32BE(crcOff);
    const computed = crc32(bytes, off + 4, dataEnd);
    if (stored !== computed) {
      fail(`entry.png: CRC mismatch in ${type} chunk`);
    }
    if (type === "IHDR") {
      sawIhdr = true;
      const w = bytes.readUInt32BE(dataStart);
      const h = bytes.readUInt32BE(dataStart + 4);
      if (w !== 1024 || h !== 1024) {
        fail(`entry.png: IHDR is ${w}x${h}, want 1024x1024`);
      }
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
        fail(`entry.png: unexpected IHDR bitDepth=${bitDepth} colorType=${colorType}`);
      }
    }
    if (type === "IEND") {
      sawIend = true;
      endOff = crcOff + 4;
      break;
    }
    off = crcOff + 4;
  }
  if (!sawIhdr) fail("entry.png: no IHDR chunk");
  if (!sawIend) fail("entry.png: no IEND chunk");
  if (endOff !== bytes.length) {
    fail(`entry.png: ${bytes.length - endOff} trailing bytes after IEND`);
  }
  // Clean only the CONTENTS of the output dir, never the dir itself:
  // /output is a mount point the grader cannot delete.
  mkdirSync(OUT_DIR, { recursive: true });
  for (const name of readdirSync(OUT_DIR)) {
    rmSync(join(OUT_DIR, name), { recursive: true, force: true });
  }
  writeFileSync(OUT_FILE, bytes);
  console.log(`wrote ${OUT_FILE} (${bytes.length} bytes)`);
}

main();
