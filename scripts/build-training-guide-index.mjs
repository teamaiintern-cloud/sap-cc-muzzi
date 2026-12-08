// Build the companion guide index for captured SAP Training content pages.
// These public URLs rewrite to static captures and are not in content/manifest.json.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, "public", "captured", "training", "pages", "content");
const outputPath = path.join(root, "backend", "data", "guide-index-training.json");
const BODY_LIMIT = 2600;

function attrValue(attrs, name) {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[2] ?? match[3] ?? match[4] ?? "").trim() : "";
}

function decodeEntities(value) {
  const named = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
    copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–",
    laquo: "«", raquo: "»",
  };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, entity) => {
    const key = entity.toLowerCase();
    if (key.startsWith("#")) {
      const code = key[1] === "x" ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return named[key] ?? whole;
  });
}

function cleanHtml(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<script\b[^>]*\/>/gi, " ")
    .replace(/[\u0000\uFEFF\u200B\u2060\u180E\u200C]/g, "");
}

function textOf(fragment) {
  return decodeEntities(fragment.replace(/<[^>]+>/g, " "))
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getMetaDescription(html) {
  const tag = html.match(/<meta\b[^>]*name=["']description["'][^>]*>/i)?.[0] ?? "";
  return decodeEntities(attrValue(tag, "content")).slice(0, 500);
}

function getHeadings(html) {
  const headings = [];
  const pattern = /<h([1-3])\b([^>]*)>([\s\S]*?)<\/h\1\s*>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const text = textOf(match[3]);
    if (!text) continue;
    headings.push({
      level: Number(match[1]),
      text: text.slice(0, 300),
      anchor: attrValue(match[2] ?? "", "id") || null,
    });
  }
  return headings.slice(0, 60);
}

const files = readdirSync(sourceDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".html"))
  .map((entry) => entry.name)
  .sort();

const pages = files.map((file) => {
  const slug = file.slice(0, -5);
  const raw = readFileSync(path.join(sourceDir, file), "utf8");
  const cleaned = cleanHtml(raw);
  const headings = getHeadings(cleaned);
  const titleTag = raw.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? "";
  const title = textOf(titleTag) || headings.find((heading) => heading.level === 1)?.text || slug;
  const description = getMetaDescription(raw);
  const body = textOf(cleaned).slice(0, BODY_LIMIT);

  return {
    key: `content/${slug}`,
    path: `/content/${slug}`,
    title: title.slice(0, 300),
    description,
    kind: "learning",
    headings,
    body,
    bodySource: "captured-training-html",
    tokenCount: `${title} ${description} ${headings.map((heading) => heading.text).join(" ")} ${body}`
      .split(/[^a-z0-9]+/i)
      .filter((token) => token.length > 1).length,
  };
});

writeFileSync(
  outputPath,
  JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), pageCount: pages.length, pages })
);
console.log(`Built training guide supplement: ${pages.length} pages`);
