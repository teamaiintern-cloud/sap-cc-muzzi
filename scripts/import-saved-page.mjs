// Import a page saved from sap.com with Chrome's "Save page as > Webpage,
// Complete" (an .html file plus its "<name>_files" folder) into the page store,
// in the same shape as a live capture (scripts/ingest-live-capture.mjs), so it
// shares stylesheets and behaviour with the other country versions of the page.
//
//   node scripts/import-saved-page.mjs <saved.html> <url> <slug> [<slug> ...]
//
//   <url>   the sap.com address the page was saved from (links and images
//           resolve against it), e.g. https://www.sap.com/mena/index.html
//   <slug>  page-store keys to write, e.g. index mena/index
//
// Images: Chrome rewrites <img src> to the local "_files" copy but keeps the
// sap.com addresses in <source srcset>. Each <img> gets its full-resolution
// sap.com address back from its own <picture>; any other "_files" asset is
// copied to public/captured/saved/<first slug>/.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import os from "node:os";
import crypto from "node:crypto";

const [file, pageUrl, ...slugs] = process.argv.slice(2);
if (!file || !pageUrl || !slugs.length) {
  console.error("Usage: node scripts/import-saved-page.mjs <saved.html> <url> <slug> [<slug> ...]");
  process.exit(1);
}

const root = process.cwd();
const styleDir = path.join(root, "public/captured/styles/live");
const html = fs.readFileSync(file, "utf8");
const filesDirName = path.basename(file).replace(/\.html?$/i, "_files");
const filesDir = path.join(path.dirname(file), filesDirName);
const assetDir = path.join(root, "public/captured/saved", slugs[0]);

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const pick = (re) => decode(html.match(re)?.[1] ?? "");

const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i).trim();
const description = pick(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i);
const bodyClass = pick(/<body[^>]*\sclass="([^"]*)"/i);
const mainClass = pick(/<main[^>]*\sclass="([^"]*)"/i);

const mainStart = html.search(/<main\b[^>]*>/i);
const mainEnd = html.lastIndexOf("</main>");
if (mainStart < 0 || mainEnd < 0) throw new Error("No <main> in the saved page");
let main = html.slice(html.indexOf(">", mainStart) + 1, mainEnd);

// The largest sap.com rendition listed for a <picture>.
function bestSource(picture) {
  let best = null;
  for (const m of picture.matchAll(/<source\b[^>]*>/gi)) {
    const srcset = m[0].match(/srcset="([^"]+)"/i)?.[1];
    if (!srcset || srcset.includes(filesDirName)) continue;
    const width = Number(m[0].match(/data-width="(\d+)"/i)?.[1] ?? 0);
    const url = decode(srcset.split(",")[0].trim().split(/\s+/)[0]);
    if (!best || width > best.width) best = { url, width };
  }
  return best?.url;
}

let fromSap = 0;
main = main.replace(/<picture\b[\s\S]*?<\/picture>/gi, (picture) => {
  const best = bestSource(picture);
  if (!best) return picture;
  return picture.replace(/(<img\b[^>]*\ssrc=")([^"]*)"/i, (whole, start, src) => {
    if (!src.includes(filesDirName)) return whole;
    fromSap += 1;
    return `${start}${best.replace(/&/g, "&amp;")}"`;
  });
});

// Anything else still pointing at the "_files" folder: copy it locally.
let copied = 0;
const localAsset = (ref) => {
  const name = decodeURIComponent(ref.split(`${filesDirName}/`)[1] ?? "").split(/[?#]/)[0];
  const src = path.join(filesDir, name);
  if (!name || !fs.existsSync(src)) return null;
  fs.mkdirSync(assetDir, { recursive: true });
  const safe = name.replace(/[^\w.-]/g, "_");
  fs.copyFileSync(src, path.join(assetDir, safe));
  copied += 1;
  return `/captured/saved/${slugs[0]}/${safe}`;
};
main = main.replace(/(\s(?:src|poster|href|data-src)=")([^"]*?)"/gi, (whole, start, ref) => {
  if (!ref.includes(filesDirName)) return whole;
  const local = localAsset(decode(ref));
  return local ? `${start}${local}"` : whole;
});
main = main.replace(/(\s(?:srcset|data-srcset)=")([^"]*?)"/gi, (whole, start, value) => {
  if (!value.includes(filesDirName)) return whole;
  const parts = value.split(",").map((part) => {
    const [u, ...rest] = part.trim().split(/\s+/);
    return u.includes(filesDirName) ? [localAsset(decode(u)) ?? u, ...rest].join(" ") : part.trim();
  });
  return `${start}${parts.join(", ")}"`;
});

// A video the visitor had already started is saved as a frozen player whose
// source is a dead blob: URL. Keep only the <udex-media-player> element (its
// source attribute is the real video); the page builds a fresh player.
main = main.replace(/(<udex-media-player\b[^>]*>)[\s\S]*?(<\/udex-media-player>)/gi, "$1$2");

// Page state left over from the visitor who saved the page: FAQ accordions
// they opened (sap.com loads them closed) and attributes browser extensions
// add to form controls.
main = main
  .replace(/class="AccordionItemCommon__active--[\w-]+"/g, 'class=""')
  .replace(/(class="AccordionItemCommon__opener--[\w-]+"[^>]*?)aria-expanded="true"/g, '$1aria-expanded="false"')
  .replace(/\s(fdprocessedid|data-gr-[\w-]+|data-lt-[\w-]+)="[^"]*"/g, "")
  // Sizes sap.com's scripts computed for the saver's screen width (equal-
  // height image boxes, image placeholders); without them the CSS fits any width.
  .replace(/(<div class="VisualContent__[^"]*") style="min-height:\s*[\d.]+px;?"/g, "$1")
  .replace(/(<img class="Image__placeholder[^"]*"[^>]*?) style="width:\s*[\d.]+px;\s*height:\s*[\d.]+px;?"/g, "$1");

// Stylesheets, in document order. sap.com's own bundles are already shared
// in public/captured/styles/live; others are saved from the "_files" copy.
const sheets = [];
const css = {};
for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/gi)) {
  const href = decode(m[0].match(/href="([^"]+)"/i)?.[1] ?? "");
  const name = decodeURIComponent(href.split("/").pop() ?? "").split(/[?#]/)[0];
  if (!name.endsWith(".css") || /^(sa|tracking|analytics)\.css$/.test(name)) continue;
  const safe = name.replace(/[^\w.-]/g, "_");
  if (fs.existsSync(path.join(styleDir, safe))) sheets.push(name);
  else if (href.includes(filesDirName) && fs.existsSync(path.join(filesDir, name))) {
    sheets.push(name);
    css[name] = fs.readFileSync(path.join(filesDir, name), "utf8");
  }
}

// Document-level styles SAP's scripts add at runtime: theme variables, the 72
// font, and the styles of its web components (the secondary navigation and
// breadcrumbs, the media player...). A saved page holds them as <style> tags
// outside <main>; each becomes a shared, content-hashed doc-*.css file, the
// same naming a live capture uses.
const docSheets = [];
const docCss = {};
const outsideMain = html.slice(0, mainStart) + html.slice(mainEnd);
for (const m of outsideMain.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
  const text = m[1].trim();
  // Skip tracking/consent widgets' styles; keep everything sap.com renders with.
  if (!text || /truste|onetrust|qualtrics|\.QSI|#hs-|vjs-styles-(defaults|dimensions)/i.test(text.slice(0, 400))) continue;
  // Styles browser extensions inject into the saver's page (antivirus,
  // password managers, writing tools) are not part of sap.com.
  if (/mcafee|norton|avast|kaspersky|grammarly|lastpass|dashlane|bitwarden|1password|honey|chrome-extension:|moz-extension:/i.test(text)) continue;
  const name = `doc-${crypto.createHash("sha1").update(text).digest("hex").slice(0, 8)}.css`;
  if (!docCss[name]) {
    docSheets.push(name);
    docCss[name] = text;
  }
}

const capture = {
  url: pageUrl,
  title,
  description,
  main,
  beforeMain: "",
  bodyClass,
  mainClass,
  sheets,
  css,
  sheetUrls: Object.fromEntries(Object.keys(css).map((n) => [n, pageUrl])),
  docSheets,
  docCss,
};

const tmp = path.join(os.tmpdir(), `saved-page-${Date.now()}.txt`);
fs.writeFileSync(
  tmp,
  slugs.map((slug) => `LIVECAPTURE_START${JSON.stringify({ ...capture, slug })}LIVECAPTURE_END`).join(""),
  "utf8"
);
try {
  execFileSync(process.execPath, [path.join(root, "scripts/ingest-live-capture.mjs"), tmp], { stdio: "inherit" });
} finally {
  fs.rmSync(tmp, { force: true });
}
console.log(
  `${title}: main ${main.length} chars, ${sheets.length} stylesheets (+${docSheets.length} runtime), ` +
    `${fromSap} images back to sap.com full size, ${copied} assets copied locally`
);
