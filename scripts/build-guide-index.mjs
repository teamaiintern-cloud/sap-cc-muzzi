// Build the AI-guide retrieval index from the local content store.
//
// Reads content/manifest.json + content/pages/<key>.html (never modifies them)
// and writes a compact, self-contained index for the FastAPI guide service:
//   backend/data/guide-index.json        -> per-page metadata + text + headings
//   backend/data/guide-index.meta.json   -> build stats
//
// No network, no LLM key. Run: `node scripts/build-guide-index.mjs`
// or `npm run guide:index`. Safe to re-run; output is deterministic per input.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const contentDir = path.join(repoRoot, "content");
const pagesDir = path.join(contentDir, "pages");
const manifestPath = path.join(contentDir, "manifest.json");

const outDir = path.join(repoRoot, "backend", "data");
const outIndexPath = path.join(outDir, "guide-index.json");
const outMetaPath = path.join(outDir, "guide-index.meta.json");

const INDEX_VERSION = 1;
const BODY_LIMIT = 1200; // trimmed plain-text body kept per page

// ---------------------------------------------------------------------------
// Small stopword list (retrieval noise). Mirrors backend tokenizer.
// ---------------------------------------------------------------------------
const STOPWORDS = new Set(
  (
    "a an and are as at be but by for from has have he in is it its of on or she " +
    "that the this to was were will with you your i we our not no do does did can " +
    "could would should about into over under than then them they there here when " +
    "what which who whom whose how why all any both each more most other some such " +
    "nor so if up out off also just only own same too very s t can will"
  ).split(/\s+/)
);

// ---------------------------------------------------------------------------
// HTML helpers (no dependencies; regex-based, defensive)
// ---------------------------------------------------------------------------
function stripNoise(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<script\b[^>]*\/>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, " ");
}

const ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  copy: "\u00A9", reg: "\u00AE", trade: "\u2122", hellip: "\u2026",
  mdash: "\u2014", ndash: "\u2013", laquo: "\u00AB", raquo: "\u00BB",
};

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, ent) => {
    const key = ent.toLowerCase();
    if (key[0] === "#") {
      try {
        const code = key[1] === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
      } catch { /* ignore */ }
      return m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, key) ? ENTITIES[key] : m;
  });
}

function textOf(htmlFragment) {
  return decodeEntities(htmlFragment.replace(/<[^>]+>/g, " "))
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function attrValue(attrs, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = attrs.match(re);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
}

function tokenCount(text) {
  let n = 0;
  for (const tok of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (tok && tok.length > 1 && !STOPWORDS.has(tok)) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Section + heading extraction with a tiny <section> stack.
// ---------------------------------------------------------------------------
const ELEM_RE = /<section\b([^>]*)>|<\/section\s*>|<h([1-3])\b([^>]*)>([\s\S]*?)<\/h\2\s*>/gi;

function extractHeadings(html) {
  const headings = [];
  const sectionStack = []; // id|null
  ELEM_RE.lastIndex = 0;
  let m;
  while ((m = ELEM_RE.exec(html)) !== null) {
    if (m[0].toLowerCase().startsWith("<section")) {
      const id = attrValue(m[1] || "", "id");
      sectionStack.push(id || null);
    } else if (m[0].startsWith("</")) {
      sectionStack.pop();
    } else if (m[2]) {
      const level = Number(m[2]);
      const inner = textOf(m[4] || "");
      if (!inner) continue;
      const headingId = attrValue(m[3] || "", "id");
      let sectionAnchor = null;
      for (let i = sectionStack.length - 1; i >= 0; i--) {
        if (sectionStack[i]) { sectionAnchor = sectionStack[i]; break; }
      }
      headings.push({
        level,
        text: inner.slice(0, 300),
        anchor: headingId || sectionAnchor || null,
      });
    }
  }
  // de-duplicate identical text+anchor entries that sometimes repeat in captures
  const seen = new Set();
  const filtered = headings.filter((h) => {
    const key = `${h.level}|${h.anchor || ""}|${h.text.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // An anchor should scroll to one place. Many FAQ items share a parent
  // <section id="faq">; only the first heading keeps the anchor, the rest
  // keep their text (scroll falls back to text matching).
  const usedAnchors = new Set();
  for (const h of filtered) {
    if (!h.anchor) continue;
    if (usedAnchors.has(h.anchor)) h.anchor = null;
    else usedAnchors.add(h.anchor);
  }
  return filtered;
}

// ---------------------------------------------------------------------------
// Kind inference for light retrieval weighting.
// ---------------------------------------------------------------------------
function inferKind(key) {
  const k = key.toLowerCase();
  if (k === "index") return "home";
  if (k.startsWith("t5/") || k === "community" || k.startsWith("community/")) return "community";
  if (k.startsWith("support/") || k.startsWith("help/")) return "support";
  if (k.startsWith("learning") || k.startsWith("training-certification") || k.includes("learning")) return "learning";
  if (k.startsWith("industries")) return "industry";
  if (k.startsWith("products")) return "product";
  if (k.startsWith("mena") || k.startsWith("mena-ar")) return k.startsWith("mena-ar") ? "product-ar" : "product";
  if (k.startsWith("about") || k.startsWith("investors") || k.startsWith("news")) return "company";
  return "other";
}

function pagePathForKey(key) {
  return key === "index" ? "/" : `/${key}`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const started = Date.now();
  if (!existsSync(manifestPath)) {
    console.error(`manifest not found: ${manifestPath}`);
    process.exit(1);
  }
  const manifestRaw = JSON.parse(readFileSync(manifestPath, "utf8"));
  const keys = Object.keys(manifestRaw);
  const warnings = [];

  const pages = [];
  let bodyMissing = 0;

  for (const key of keys) {
    const meta = manifestRaw[key] || {};
    const title = String(meta.title ?? key).trim();
    const description = String(meta.description ?? "").trim();
    const file = path.join(pagesDir, `${key}.html`);

    let rawHtml = "";
    let body = "";
    let headings = [];
    let bodySource = "none";
    if (existsSync(file)) {
      try {
        rawHtml = await readFile(file, "utf8");
        // strip zero-width / formatting chars like src/data/pages.ts does
        rawHtml = rawHtml
          .replace(/\u0000/g, "").replace(/\uFEFF/g, "").replace(/\u200B/g, "")
          .replace(/\u2060/g, "").replace(/\u180E/g, "").replace(/\u200C/g, "");
        const cleaned = stripNoise(rawHtml);
        headings = extractHeadings(cleaned);
        body = textOf(cleaned).slice(0, BODY_LIMIT);
        bodySource = "html";
      } catch (err) {
        warnings.push(`failed reading ${key}: ${err.message}`);
      }
    } else {
      bodyMissing++;
      warnings.push(`no html file for manifest key: ${key}`);
    }

    pages.push({
      key,
      path: pagePathForKey(key),
      title,
      description,
      kind: inferKind(key),
      headings,
      body,
      bodySource,
      tokenCount: tokenCount(`${title} ${description} ${headings.map((h) => h.text).join(" ")} ${body}`),
    });
  }

  // stable ordering for reproducible output
  pages.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const index = {
    version: INDEX_VERSION,
    generatedAt: new Date().toISOString(),
    source: {
      manifestPath: "content/manifest.json",
      pagesDir: "content/pages",
      manifestCount: keys.length,
      bodyLimit: BODY_LIMIT,
    },
    pageCount: pages.length,
    pages,
  };

  mkdirSync(outDir, { recursive: true });
  writeFileSync(outIndexPath, JSON.stringify(index));
  const indexBytes = statSync(outIndexPath).size;

  const meta = {
    version: INDEX_VERSION,
    generatedAt: index.generatedAt,
    pageCount: pages.length,
    manifestCount: keys.length,
    bodyMissing,
    headingsTotal: pages.reduce((n, p) => n + p.headings.length, 0),
    pagesWithSectionAnchors: pages.filter((p) => p.headings.some((h) => h.anchor)).length,
    indexBytes,
    buildMs: Date.now() - started,
    warningsCount: warnings.length,
    indexPath: path.relative(repoRoot, outIndexPath),
  };
  writeFileSync(outMetaPath, JSON.stringify(meta, null, 2));

  console.log("guide index built");
  console.log(JSON.stringify(meta, null, 2));
  if (warnings.length) {
    console.log(`warnings (${warnings.length}); first 10:`);
    for (const w of warnings.slice(0, 10)) console.log(`  - ${w}`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
