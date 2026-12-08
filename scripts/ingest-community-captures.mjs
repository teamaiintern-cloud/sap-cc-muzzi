// Ingests captures taken from community.sap.com (LIA pages) and
// pages.community.sap.com (Next.js + UDEX web components).
//
//   node scripts/ingest-community-captures.mjs <capture.json> [...]
//
// Each capture file is the JSON saved from the in-browser capture helper:
//   { slug, url, title, description, body, shadowCss, links, styles }
// LIA pages are stored inside their .lia-page wrapper; resource pages get the
// three localized Next.js stylesheets, their document <style> tags and the
// #__next / #page wrappers the live page has.

import fs from "node:fs";
import path from "node:path";
import { writePages } from "./lib/page-store.mjs";

const root = process.cwd();
const communityStyleDir = path.join(root, "public/captured/styles/community");
fs.mkdirSync(communityStyleDir, { recursive: true });

const LIA_LINKS = [
  "https://community.sap.com/skins/2061141/b7edf49b5577a545e15abe53775466ad/sapglow.css",
  "https://community.sap.com/html/@F29E03718864DE2E89353DC9E96C0CEF/assets/prism-kh.css",
  "https://contextualnavigation.api.community.sap.com/static/1.47.5/cxs-designsystem/cxs-designsystem.css",
];

// Local copies of pages.community's three Next.js stylesheets (the same files
// the existing /community/help/* captures use).
const RESOURCE_LINKS = [
  "/assets/event-organizer-base.css",
  "/assets/event-organizer-grid.css",
  "/assets/event-organizer-components.css",
];

// pages.community builds its stylesheets per release. Shared chunks keep their
// hashes, but the page-specific component chunk changes between routes (the
// topics list styles are not in the event-organizer chunk). Use the capture's
// own <link> list when its files were saved under public/assets/community.
function resourceLinks(capture) {
  if (!capture.links?.length) return RESOURCE_LINKS;
  return capture.links.map((href) => {
    try {
      const name = new URL(href).pathname.split("/").pop();
      if (fs.existsSync(path.join(root, "public/assets/community", name))) {
        return `/assets/community/${name}`;
      }
    } catch {
      // Keep non-URL entries (already-local paths) as-is.
    }
    return href;
  });
}

function fixCssUrls(css, baseUrl) {
  return css.replace(/url\((['"]?)([^'")]+)\1\)/g, (whole, quote, ref) => {
    if (/^(data:|https?:|blob:|#)/i.test(ref)) return whole;
    try {
      return `url(${quote}${new URL(ref, baseUrl).href}${quote})`;
    } catch {
      return whole;
    }
  });
}

function saveShadowCss(shadowCss, baseUrl) {
  for (const [name, css] of Object.entries(shadowCss || {})) {
    const file = path.join(communityStyleDir, name.replace(/[^\w.-]/g, "_"));
    fs.writeFileSync(file, fixCssUrls(css, baseUrl), "utf8");
  }
}

function liaBody(capture) {
  const body = capture.body
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "");
  const links = (capture.links?.length ? capture.links : LIA_LINKS)
    .map((href) => `<link rel="stylesheet" href="${href}">`)
    .join("\n");
  return `${links}\n<div class="lia-page">\n${body}\n</div>`;
}

function resourceBody(capture) {
  const links = resourceLinks(capture)
    .map((href) => `<link rel="stylesheet" href="${href}">`)
    .join("\n");
  const styles = (capture.styles || [])
    .filter((text) => text && text.trim())
    .map((text) => `<style>${fixCssUrls(text, capture.url)}</style>`)
    .join("\n");
  // Keep serialized shadow roots inert until React has hydrated. Native
  // declarative shadow DOM (shadowrootmode) is expanded by the HTML parser,
  // which changes the DOM before hydration and makes React report a mismatch
  // in Next's metadata Suspense boundary. ShadowRootHydrator attaches
  // data-shadowrootmode templates in an effect instead.
  const body = capture.body.replace(
    /<template\b([^>]*?)\sshadowrootmode=/g,
    "<template$1 data-shadowrootmode="
  );
  return (
    `${links}\n${styles}\n` +
    `<div id="__next">\n<div id="page" data-contenttype="resource_page">\n` +
    `${body}\n</div>\n</div>`
  );
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: node scripts/ingest-community-captures.mjs <capture.json> [...]");
  process.exit(1);
}

const pages = {};
for (const file of files) {
  const capture = JSON.parse(fs.readFileSync(file, "utf8"));
  const { slug } = capture;
  if (!slug) throw new Error(`Capture ${file} has no slug`);
  saveShadowCss(capture.shadowCss, capture.url);
  const isResource = slug === "community" || slug.startsWith("community/");
  pages[slug] = {
    title: capture.title,
    description: capture.description || "",
    body: isResource ? resourceBody(capture) : liaBody(capture),
  };
}

const manifest = writePages(pages);
for (const slug of Object.keys(pages)) {
  const file = path.join(root, "content/pages", `${slug}.html`);
  console.log(
    `${slug}: ${fs.statSync(file).size} bytes, title ${JSON.stringify(manifest[slug].title)}`
  );
}
