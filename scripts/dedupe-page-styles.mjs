// Keeps each repeated <style> block of the captured pages once.
//
//   node scripts/dedupe-page-styles.mjs
//
// A block used by two or more pages moves to content/page-styles.json and the
// page keeps <!--style:HASH--> in its place. src/lib/page-styles.ts puts the
// block back when the page is served, so the HTML the browser gets is the
// same as before. Safe to run again after new pages are captured: markers
// already in place are kept, new repeated blocks are added.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const contentDir = path.resolve(process.cwd(), "content");
const pagesDir = path.join(contentDir, "pages");
const stylesFile = path.join(contentDir, "page-styles.json");
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const MIN_LENGTH = 200;

function pageFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(full);
    return entry.name.endsWith(".html") ? [full] : [];
  });
}

const hashOf = (block) => crypto.createHash("sha256").update(block).digest("hex").slice(0, 16);

const files = pageFiles(pagesDir);
const styles = fs.existsSync(stylesFile) ? JSON.parse(fs.readFileSync(stylesFile, "utf8")) : {};

// Pass 1: count how many pages use each block.
const uses = new Map();
for (const file of files) {
  const seen = new Set();
  for (const block of fs.readFileSync(file, "utf8").match(STYLE_BLOCK) || []) {
    if (block.length < MIN_LENGTH || seen.has(block)) continue;
    seen.add(block);
    uses.set(block, (uses.get(block) || 0) + 1);
  }
}

// Pass 2: replace blocks that more than one page uses.
let before = 0;
let after = 0;
for (const file of files) {
  const html = fs.readFileSync(file, "utf8");
  const next = html.replace(STYLE_BLOCK, (block) => {
    if (block.length < MIN_LENGTH || (uses.get(block) || 0) < 2) return block;
    const hash = hashOf(block);
    if (styles[hash] !== undefined && styles[hash] !== block) {
      throw new Error(`Hash collision for ${hash} in ${file}`);
    }
    styles[hash] = block;
    return `<!--style:${hash}-->`;
  });
  before += Buffer.byteLength(html);
  after += Buffer.byteLength(next);
  if (next !== html) fs.writeFileSync(file, next, "utf8");
}

const sorted = Object.fromEntries(Object.keys(styles).sort().map((key) => [key, styles[key]]));
fs.writeFileSync(stylesFile, JSON.stringify(sorted), "utf8");
const mb = (bytes) => (bytes / 1e6).toFixed(1);
console.log(
  `${files.length} pages: ${mb(before)} MB -> ${mb(after)} MB, ` +
    `${Object.keys(sorted).length} shared blocks in content/page-styles.json ` +
    `(${mb(fs.statSync(stylesFile).size)} MB)`,
);
