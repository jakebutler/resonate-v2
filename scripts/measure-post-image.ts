// Run each mode in a fresh process; fixture creation is intentionally separate.
import sharp from "sharp";
import { readFile, writeFile } from "node:fs/promises";
import { inspectPostImage } from "../convex/postMediaActions";
async function main() {
const [mode, path, format = "png", width = "20000", height = "300"] = process.argv.slice(2);
if (mode === "create") {
  const image = sharp({ create: { width: Number(width), height: Number(height), channels: 4, background: { r: 60, g: 120, b: 30, alpha: 0.5 } } }).withMetadata({ orientation: 6 });
  const bytes = format === "webp" ? await image.webp().toBuffer() : format === "jpeg-progressive" ? await image.toColourspace("cmyk").jpeg({ progressive: true }).toBuffer() : format === "png-interlaced" ? await image.toColourspace("rgb16").png({ progressive: true }).toBuffer() : format === "jpeg" ? await image.toColourspace("cmyk").jpeg().toBuffer() : await image.toColourspace("rgb16").png().toBuffer();
  await writeFile(path, process.argv.includes("--pad") ? Buffer.concat([bytes, Buffer.alloc(10_000_000 - bytes.length)]) : bytes);
} else {
  const file = await readFile(path);
  const blob = new Blob([file]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const metadata = await inspectPostImage(bytes);
  console.log(JSON.stringify({ format, inputBytes: bytes.length, width: metadata.width, height: metadata.height, peakMiB: process.resourceUsage().maxRSS / 1024 }));
}

}
void main();
