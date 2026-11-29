import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] ?? process.env.OUTPUT_DIR ?? "/output";
const srcPath = join(__dirname, "entry.png");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC-32 (IEEE 802.3) table.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function fail(msg) {
  throw new Error(msg);
}

const png = readFileSync(srcPath);
if (png.length < 8 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) {
  fail("entry.png: bad PNG signature");
}
if (png.length < 33) {
  fail("entry.png: too short for IHDR");
}

// Pin the entry to the exact verified v3 render: any other bytes mean a
// stale or corrupted asset was packaged, and must fail loudly, not serve.
const EXPECTED_SHA256 = "14d8b53401dc0b6c2b01a09db624a1aa57f7294553ba0e31dfa3e93787c54f7e";
const EXPECTED_BYTES = 215909;
if (png.length !== EXPECTED_BYTES) {
  fail(`entry.png: expected ${EXPECTED_BYTES} bytes, got ${png.length}`);
}
if (createHash("sha256").update(png).digest("hex") !== EXPECTED_SHA256) {
  fail("entry.png: sha256 does not match the verified v3 render");
}

let offset = 8;
let sawIHDR = false;
let sawIEND = false;
while (offset + 8 <= png.length) {
  const length = png.readUInt32BE(offset);
  const type = png.toString("latin1", offset + 4, offset + 8);
  const dataStart = offset + 8;
  const dataEnd = dataStart + length;
  const crcEnd = dataEnd + 4;
  if (crcEnd > png.length) {
    fail(`entry.png: chunk ${type} truncated`);
  }
  const storedCrc = png.readUInt32BE(dataEnd);
  const computed = crc32(png.subarray(offset + 4, dataEnd));
  if (storedCrc !== computed) {
    fail(`entry.png: CRC mismatch in ${type}`);
  }
  if (type === "IHDR") {
    if (sawIHDR) {
      fail("entry.png: duplicate IHDR");
    }
    sawIHDR = true;
    const width = png.readUInt32BE(dataStart);
    const height = png.readUInt32BE(dataStart + 4);
    const bitDepth = png[dataStart + 8];
    const colorType = png[dataStart + 9];
    if (width !== 1024 || height !== 1024) {
      fail(`entry.png: expected 1024x1024, got ${width}x${height}`);
    }
    if (bitDepth !== 8) {
      fail(`entry.png: expected bitDepth 8, got ${bitDepth}`);
    }
    if (colorType !== 2 && colorType !== 6) {
      fail(`entry.png: expected colorType 2 or 6, got ${colorType}`);
    }
  }
  if (type === "IEND") {
    sawIEND = true;
    offset = crcEnd;
    break;
  }
  offset = crcEnd;
}
if (!sawIHDR) {
  fail("entry.png: missing IHDR");
}
if (!sawIEND) {
  fail("entry.png: missing IEND");
}
if (offset !== png.length) {
  fail("entry.png: trailing bytes after IEND");
}

mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir)) {
  rmSync(join(outDir, entry), { recursive: true, force: true });
}
writeFileSync(join(outDir, "entry.png"), png);
console.log(
  `wrote ${join(outDir, "entry.png")} (${png.length} bytes, sha256 ${createHash("sha256").update(png).digest("hex")})`,
);
