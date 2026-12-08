// Replace lazy-image placeholders that captured pages kept instead of the
// picture (tabs, tiles, cards that were off-screen during capture).
//
// sap.com renders those images from the section's AEM model
// (data-model=".../*.model.json"). For each section this lines up the
// section's image slots with the model's images, in document order:
//   - an image that did load is an anchor (matched by its /dam/ file name)
//   - a placeholder takes the next model image after the last anchor
//   - a section that repeats its images (e.g. tabs rendered for desktop and
//     again for phones) wraps around once
//
//   node scripts/fill-placeholder-images.mjs plan  <out.json>
//   (fetch each model on www.sap.com; save { url: { seq: [image urls] } })
//   node scripts/fill-placeholder-images.mjs apply <models.json> [--dry]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "content", "pages");
const [mode, file, flag] = process.argv.slice(2);
const dry = flag === "--dry";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const PLACEHOLDER_WRAPPER = /\bImage__placeholderWrapper--bvUrM\b/;
const IMAGE_WRAPPER = /^Image__wrapper--g1IpI$/;
const EMPTY = "<div></div>";

const htmlFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? htmlFiles(full) : e.name.endsWith(".html") ? [full] : [];
  });

// "/dam/.../name.jpg/_jcr_content/renditions/..." -> "/dam/.../name.jpg"
export const damKey = (url) => {
  const m = String(url).toLowerCase().match(/\/dam\/.*?\.(?:jpe?g|png|svg|gif|webp)/);
  return m ? m[0] : null;
};

// Sections with their image slots in document order:
//   { kind: "real", key }                       an image that loaded
//   { kind: "placeholder", start, end }         the placeholder wrapper's inner HTML range
//   { kind: "empty", start }                    an Image wrapper holding only <div></div>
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
        if (stack[i].tag === tag) {
          const open = stack[i];
          stack.length = i;
          if (open.slot) open.slot.end = m.index; // inner HTML ends here
          break;
        }
      }
      continue;
    }
    const model = (attrs.match(/\bdata-model="([^"]*\.model\.json[^"]*)"/) || [])[1];
    let section = null;
    if (model) {
      section = { model, slots: [] };
      out.push(section);
    }
    const owner = section ?? [...stack].reverse().find((s) => s.section)?.section;
    const cls = (attrs.match(/\bclass="([^"]*)"/) || [, ""])[1];
    const after = m.index + whole.length;
    let slot = null;
    if (owner) {
      if (tag === "div" && PLACEHOLDER_WRAPPER.test(cls)) {
        slot = { kind: "placeholder", tagStart: m.index, start: after, end: -1, cls };
        owner.slots.push(slot);
      } else if (tag === "div" && IMAGE_WRAPPER.test(cls.trim()) && html.startsWith(EMPTY, after)) {
        owner.slots.push({ kind: "empty", start: after });
      } else if (tag === "img") {
        const src = (attrs.match(/\bsrc="([^"]*)"/) || [, ""])[1];
        const key = damKey(src);
        if (key && !/placeholder/i.test(cls)) owner.slots.push({ kind: "real", key });
      }
    }
    if (!VOID.has(tag) && !whole.endsWith("/>")) stack.push({ tag, section, slot });
  }
  return out.filter((s) => s.slots.some((x) => x.kind !== "real"));
}

// Line up slots with the model's image sequence. Returns [slot, url][] or null.
function align(slots, seq) {
  if (!seq.length) return null;
  const keys = seq.map(damKey);
  const pairs = [];
  let j = 0;
  let wraps = 0;
  for (const slot of slots) {
    if (slot.kind === "real") {
      const k = keys.indexOf(slot.key, j);
      if (k >= 0) j = k + 1;
      else {
        const again = keys.indexOf(slot.key);
        if (again >= 0 && again < j) { j = again + 1; wraps++; }
      }
      continue;
    }
    if (j >= seq.length) { j = 0; wraps++; }
    if (wraps > 1) return null;
    pairs.push([slot, seq[j++]]);
  }
  return pairs;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const abs = (u) => (/^https?:/.test(u) ? u : `https://www.sap.com${u}`);
const imgTag = (url) => `<img class="captured-filled-image" src="${esc(abs(url))}" alt="" loading="lazy">`;

if (mode === "plan") {
  const models = new Set();
  let pages = 0, slots = 0;
  for (const f of htmlFiles(pagesDir)) {
    const found = sections(fs.readFileSync(f, "utf8"));
    if (!found.length) continue;
    pages++;
    for (const s of found) {
      models.add(s.model);
      slots += s.slots.filter((x) => x.kind !== "real").length;
    }
  }
  fs.writeFileSync(file, JSON.stringify([...models]));
  console.log(JSON.stringify({ pages, slots, models: models.size }));
} else if (mode === "apply") {
  const models = JSON.parse(fs.readFileSync(file, "utf8"));
  const stats = { pagesChanged: 0, filled: 0, skippedNoModel: 0, skippedNoMatch: 0 };
  for (const f of htmlFiles(pagesDir)) {
    let html = fs.readFileSync(f, "utf8");
    const edits = [];
    for (const s of sections(html)) {
      const missing = s.slots.filter((x) => x.kind !== "real").length;
      const data = models[s.model];
      if (!data) { stats.skippedNoModel += missing; continue; }
      const pairs = align(s.slots, data.seq || []);
      if (!pairs) { stats.skippedNoMatch += missing; continue; }
      for (const [slot, url] of pairs) {
        if (slot.kind === "placeholder" && slot.end > slot.start) {
          // Drop the placeholder class from the wrapper and put the image in.
          const openTag = html.slice(slot.tagStart, slot.start);
          edits.push({ at: slot.tagStart, len: slot.end - slot.tagStart, text: openTag.replace(/\s*Image__placeholderWrapper--bvUrM/, "") + `<div>${imgTag(url)}</div>` });
        } else if (slot.kind === "empty") {
          edits.push({ at: slot.start, len: EMPTY.length, text: `<div>${imgTag(url)}</div>` });
        }
      }
    }
    if (!edits.length) continue;
    edits.sort((a, b) => b.at - a.at);
    for (const e of edits) html = html.slice(0, e.at) + e.text + html.slice(e.at + e.len);
    if (!dry) fs.writeFileSync(f, html);
    else if (stats.pagesChanged < 5) console.log("would change", path.relative(root, f), edits.length);
    stats.pagesChanged++;
    stats.filled += edits.length;
  }
  console.log(JSON.stringify(stats));
} else {
  console.error("usage: fill-placeholder-images.mjs plan <out.json> | apply <models.json> [--dry]");
  process.exit(1);
}
