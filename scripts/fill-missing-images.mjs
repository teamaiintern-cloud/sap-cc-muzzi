// Fill image slots that captured pages left empty.
//
// sap.com server-renders some images (SVG graphics, partner/customer logos)
// as an empty <div> and loads them in the browser from the section's AEM
// model (data-model=".../*.model.json"). The capture kept the empty <div>.
//
//   node scripts/fill-missing-images.mjs plan  <out.json>
//       -> lists every section (model URL) that has an empty image slot
//   (fetch each model URL on www.sap.com and save { url: model JSON } )
//   node scripts/fill-missing-images.mjs apply <models.json>
//       -> fills the slots with <img> from the model's image items, in order
//
// Pages are only changed where a section's image count matches its model.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "content", "pages");
const [mode, file, flag] = process.argv.slice(2);
const dry = flag === "--dry";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const WRAPPER = /\bImageContent__imageWrapper--uhUpV\b/;
const EMPTY_AFTER = "<div></div>";

const htmlFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? htmlFiles(full) : e.name.endsWith(".html") ? [full] : [];
  });

// Every data-model section in a page with the image wrappers inside it (in
// document order). A wrapper belongs to its nearest enclosing section.
function sections(html) {
  const out = [];
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let m;
  while ((m = re.exec(html))) {
    const [whole, closing, rawTag, attrs] = m;
    const tag = rawTag.toLowerCase();
    if (!closing && (tag === "script" || tag === "style")) {
      const end = html.indexOf(`</${tag}`, re.lastIndex);
      re.lastIndex = end < 0 ? html.length : end;
      continue;
    }
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) { stack.length = i; break; }
      }
      continue;
    }
    const model = (attrs.match(/\bdata-model="([^"]+\.model\.json)"/) || [])[1];
    let section = null;
    if (model) {
      section = { model, wrappers: [] };
      out.push(section);
    }
    const cls = (attrs.match(/\bclass="([^"]*)"/) || [, ""])[1];
    if (WRAPPER.test(cls)) {
      const owner = [...stack].reverse().find((s) => s.section)?.section ?? section;
      const end = m.index + whole.length;
      if (owner) owner.wrappers.push({ end, empty: html.startsWith(EMPTY_AFTER, end), cls });
    }
    if (!VOID.has(tag) && !whole.endsWith("/>")) stack.push({ tag, section });
  }
  return out.filter((s) => s.wrappers.length);
}

// Visual items of a model, in order: objects carrying the image itself
// (imageFileName), not the lightbox slides nested under them.
function modelImages(json) {
  const items = [];
  const walk = (node, inSlides) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, inSlides));
    if (!inSlides && typeof node.imageFileName === "string" && node.imageFileName.includes("/dam/")) {
      const slide = Array.isArray(node.slidesMap) ? node.slidesMap[0] : null;
      items.push({ src: node.imageFileName, alt: node.alt || "", full: slide?.mappedLink || "" });
    }
    for (const [key, value] of Object.entries(node)) walk(value, inSlides || key === "slidesMap");
  };
  walk(json, false);
  return items;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const abs = (u) => (/^https?:/.test(u) ? u : `https://www.sap.com${u}`);

if (mode === "plan") {
  const models = new Set();
  let pages = 0, empty = 0;
  for (const f of htmlFiles(pagesDir)) {
    const found = sections(fs.readFileSync(f, "utf8")).filter((s) => s.wrappers.some((w) => w.empty));
    if (!found.length) continue;
    pages++;
    for (const s of found) {
      models.add(s.model);
      empty += s.wrappers.filter((w) => w.empty).length;
    }
  }
  fs.writeFileSync(file, JSON.stringify([...models]));
  console.log(JSON.stringify({ pages, emptySlots: empty, models: models.size }));
} else if (mode === "apply") {
  const models = JSON.parse(fs.readFileSync(file, "utf8"));
  const stats = { pagesChanged: 0, filled: 0, skippedMismatch: 0, skippedNoModel: 0 };
  for (const f of htmlFiles(pagesDir)) {
    let html = fs.readFileSync(f, "utf8");
    const found = sections(html).filter((s) => s.wrappers.some((w) => w.empty));
    if (!found.length) continue;
    const edits = [];
    for (const s of found) {
      const json = models[s.model];
      if (!json) { stats.skippedNoModel += s.wrappers.filter((w) => w.empty).length; continue; }
      const images = modelImages(json);
      if (images.length !== s.wrappers.length) { stats.skippedMismatch += s.wrappers.filter((w) => w.empty).length; continue; }
      s.wrappers.forEach((w, i) => {
        if (!w.empty) return;
        const img = images[i];
        const full = img.full ? ` data-full-src="${esc(abs(img.full))}"` : "";
        edits.push({
          at: w.end,
          text: `<div><img class="ImageContent__image--Oh4_3" src="${esc(abs(img.src))}" alt="${esc(img.alt)}" loading="lazy"${full}></div>`,
        });
      });
    }
    if (!edits.length) continue;
    edits.sort((a, b) => b.at - a.at);
    for (const e of edits) html = html.slice(0, e.at) + e.text + html.slice(e.at + EMPTY_AFTER.length);
    if (!dry) fs.writeFileSync(f, html);
    else if (stats.pagesChanged < 5) console.log("would change", path.relative(root, f), edits.length);
    stats.pagesChanged++;
    stats.filled += edits.length;
  }
  console.log(JSON.stringify(stats));
} else {
  console.error("usage: fill-missing-images.mjs plan <out.json> | apply <models.json>");
  process.exit(1);
}
