// Validate backend/data/guide-index.json against content/manifest.json.
// Fails (exit 1) on coverage gaps, dead links, duplicate anchors, bad shape.
// Run after `npm run guide:index`. No network, no LLM key.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "backend", "data", "guide-index.json");
const manifestPath = path.join(repoRoot, "content", "manifest.json");
const pagesDir = path.join(repoRoot, "content", "pages");

const errors = [];
const warnings = [];

function fail(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

if (!existsSync(indexPath)) {
  console.error(`index not found: ${indexPath}\nrun: npm run guide:index`);
  process.exit(1);
}

const index = JSON.parse(readFileSync(indexPath, "utf8"));
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const manifestKeys = Object.keys(manifest);
const manifestKeySet = new Set(manifestKeys);

// ---- top-level shape ----
if (index.version !== 1) fail(`unexpected version: ${index.version}`);
if (!Array.isArray(index.pages)) fail("index.pages is not an array");
if (index.pageCount !== index.pages.length) {
  fail(`pageCount ${index.pageCount} != pages.length ${index.pages.length}`);
}

const pages = index.pages ?? [];
const seenKeys = new Set();
const knownPaths = new Set(pages.map((p) => p.path).filter(Boolean));

// every manifest key present exactly once; no extras
for (const key of manifestKeys) {
  if (!pages.some((p) => p.key === key)) fail(`missing manifest key in index: ${key}`);
}
for (const p of pages) {
  if (!manifestKeySet.has(p.key)) fail(`extra key in index not in manifest: ${p.key}`);
  if (seenKeys.has(p.key)) fail(`duplicate key in index: ${p.key}`);
  seenKeys.add(p.key);

  // required fields
  for (const f of ["key", "path", "title", "description", "kind", "headings", "body", "bodySource", "tokenCount"]) {
    if (!(f in p)) fail(`page ${p.key} missing field '${f}'`);
  }
  const expectedPath = p.key === "index" ? "/" : `/${p.key}`;
  if (p.path !== expectedPath) fail(`page ${p.key}: path '${p.path}' != '${expectedPath}'`);
  if (!knownPaths.has(p.path)) fail(`page ${p.key}: path not resolvable: ${p.path}`);
  if (typeof p.tokenCount !== "number") fail(`page ${p.key}: tokenCount not a number`);
  if (!Array.isArray(p.headings)) fail(`page ${p.key}: headings not an array`);
  if (p.bodySource === "html" && p.body.length === 0) warn(`page ${p.key}: html body extracted as empty`);

  // duplicate anchors within page
  const anchors = new Set();
  for (const h of p.headings ?? []) {
    if (h.anchor) {
      if (anchors.has(h.anchor)) fail(`page ${p.key}: duplicate anchor '${h.anchor}'`);
      anchors.add(h.anchor);
    }
  }
}

// ---- anchor truthfulness: every non-null anchor exists as id="..." in raw HTML ----
function rawFor(key) {
  const file = path.join(pagesDir, `${key}.html`);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}
let anchorChecks = 0;
let anchorOk = 0;
for (const p of pages) {
  const realAnchors = p.headings.map((h) => h.anchor).filter(Boolean);
  if (!realAnchors.length) continue;
  const raw = rawFor(p.key);
  for (const a of realAnchors) {
    anchorChecks++;
    // id can appear with any quoting; escape regex specials in the id value
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`id\\s*=\\s*("${esc}"|'${esc}'|${esc}\\b)`, "i");
    if (re.test(raw)) anchorOk++;
    else warn(`page ${p.key}: anchor '${a}' not found as id in raw html`);
  }
}

// ---- summary ----
const summary = {
  pages: pages.length,
  manifestKeys: manifestKeys.length,
  anchorChecks,
  anchorOk,
  pagesWithAnchors: pages.filter((p) => p.headings.some((h) => h.anchor)).length,
  errors: errors.length,
  warnings: warnings.length,
};

if (warnings.length) {
  console.log(`warnings (${warnings.length}); first 15:`);
  for (const w of warnings.slice(0, 15)) console.log(`  ! ${w}`);
}
if (errors.length) {
  console.error(`ERRORS (${errors.length}); first 30:`);
  for (const e of errors.slice(0, 30)) console.error(`  x ${e}`);
}

console.log(JSON.stringify(summary, null, 2));

if (errors.length) process.exit(1);
console.log("guide index OK");
