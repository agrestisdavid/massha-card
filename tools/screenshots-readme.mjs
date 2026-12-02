#!/usr/bin/env node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { takeScreenshots } from "./screenshot.mjs";

// Keep the PNG's scanline filters and metadata; recompress only the lossless image data.
function optimize(png) {
  const chunks = [], compressed = [];
  for (let i = 8; i < png.length;) {
    const end = i + 12 + png.readUInt32BE(i);
    const chunk = png.subarray(i, end);
    if (chunk.toString("ascii", 4, 8) === "IDAT") compressed.push(chunk.subarray(8, -4));
    else chunks.push(chunk);
    i = end;
  }
  const data = deflateSync(inflateSync(Buffer.concat(compressed)), { level: 9 });
  const idat = Buffer.alloc(data.length + 12);
  idat.writeUInt32BE(data.length);
  idat.write("IDAT", 4);
  data.copy(idat, 8);
  idat.writeUInt32BE(crc32(idat.subarray(4, -4)), idat.length - 4);
  const optimized = Buffer.concat([png.subarray(0, 8), ...chunks.slice(0, -1), idat, chunks.at(-1)]);
  return optimized.length < png.length ? optimized : png;
}

const images = [
  ["wide-discover-dark", "discover", "1600x1000", "dark"],
  ["wide-search-light", "search", "1600x1000", "light"],
  ["wide-player-dark", "player", "1600x1000", "dark"],
  ["wide-speakers-light", "speakers", "1600x1000", "light"],
  ["tablet-album-dark", "album", "1024x768", "dark"],
  ["phone-discover-light", "discover", "390x844", "light"],
  ["phone-player-dark", "player", "390x844", "dark"],
];
const out = mkdtempSync(join(tmpdir(), "massha-readme-"));
const directory = new URL("../docs/images/", import.meta.url);
try {
  mkdirSync(directory, { recursive: true });
  for (const [name, scenario, sizes, themes] of images) {
    const [file] = await takeScreenshots({ scenario, sizes, themes, query: "queue=full", lang: "en", "card-width": "full", height: "fill", stable: "1", scale: "1", out });
    writeFileSync(new URL(name + ".png", directory), optimize(readFileSync(file)));
    console.log(`docs/images/${name}.png`);
  }
} finally { rmSync(out, { recursive: true, force: true }); }
