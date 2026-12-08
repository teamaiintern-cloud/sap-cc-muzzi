// Build the catalog that the SAP Learning search page (/learning/search) filters
// in the browser. Captured training pages are static files, so the live
// search API is not available; this lists each captured learning item once.
//
//   node scripts/build-learning-search-index.mjs
//
// Output: public/captured/training/learning-search-index.json

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "public", "captured", "training", "pages");
const outputPath = path.join(root, "public", "captured", "training", "learning-search-index.json");

// folder (relative to pagesDir) -> content type shown on the result card
const SECTIONS = {
  "learning/certifications": "Certification",
  "learning/learning-journeys": "Learning Journey",
  "learning/products": "Product",
  "learning/live-sessions": "Live Session",
  "learning/video-playlists": "Video Playlist",
  "learning/videos": "Video",
  "learning/practice-systems": "Practice System",
  "learning/artificial-intelligence": "Learning Journey",
  course: "Course",
};

const decode = (value) =>
  value
    .replace(/&#x([\da-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const htmlFiles = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith(".html") ? [full] : [];
  });
};

const items = [];
const seen = new Set();
for (const [section, type] of Object.entries(SECTIONS)) {
  for (const file of htmlFiles(path.join(pagesDir, section))) {
    const rel = path.relative(pagesDir, file).split(path.sep).join("/").replace(/\.html$/, "");
    const url = "/" + rel.replace(/\/index$/, "");
    if (seen.has(url)) continue;
    const head = readFileSync(file, "utf8").slice(0, 200_000);
    const title = decode((head.match(/<title>([^<]*)<\/title>/i) || [, ""])[1])
      .replace(/\s*\|\s*SAP (Learning|Training)\s*$/i, "")
      .replace(/\s*\|\s*SAP\s*$/i, "");
    if (!title || /error|not found/i.test(title)) continue;
    let description = decode((head.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [, ""])[1]);
    if (/^Explore .* at SAP Learning\. Find out more!$/i.test(description)) description = "";
    seen.add(url);
    items.push({ url, title, type, description: description.slice(0, 300) });
  }
}

writeFileSync(outputPath, JSON.stringify(items));
console.log(`learning search index: ${items.length} items -> ${path.relative(root, outputPath)}`);
