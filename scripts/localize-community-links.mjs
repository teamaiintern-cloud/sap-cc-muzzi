// Rewrite absolute / cross-app links inside cloned community pages to local
// routes when the target is part of the local clone. Safe to re-run.
//
//   node scripts/localize-community-links.mjs [slugPrefix ...]
//
// Default prefixes: community/, t5/.
// - pages.community.sap.com/topics/X   -> /community/topics/X  (+ /community/topics)
// - pages.community.sap.com/<X>        -> /community/<X> (when cloned)
// - community.sap.com/t5/X             -> /t5/X (when cloned)
// - community.sap.com/<X>              -> local when cloned (/community or /t5 kept)
// On community pages, bare /topics/X   -> /community/topics/X, /topics -> /community/topics.

import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pagesDir = path.join(root, "content/pages");
const manifestFile = path.join(root, "content/manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const keys = new Set(Object.keys(manifest));

const prefixes = process.argv.slice(2);
const targetPrefixes = prefixes.length ? prefixes : ["community/", "t5/"];

const has = (key) => keys.has(key) || keys.has(`${key}/index`);
const strip = (p) => p.replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/index$/, "");
const noHtml = (p) => p.replace(/\.html?$/i, "");

function localTargetFor(originPath, rest, host) {
  const p = strip(noHtml(rest));
  if (!p) {
    if (host === "pages.community.sap.com" && has("community")) return "/community";
    if (host === "community.sap.com") return has("community") ? "/" : "/";
    return null;
  }
  // pages.community.sap.com topics hub/subpages
  if (host === "pages.community.sap.com" && p.startsWith("topics")) {
    if (p === "topics") return has("community/topics") ? "/community/topics" : null;
    const sub = `community/${p}`.toLowerCase();
    return has(sub) ? `/${sub}` : null;
  }
  // pages.community.sap.com resource pages mapped to cloned community pages
  if (host === "pages.community.sap.com") {
    if (p === "resources/event-organizer" || p === "resources/event-organizer/index") return has("community/events/event-organizer") ? "/community/events/event-organizer" : null;
    if (p === "resources-legal" || p === "resources/legal-resources") return has("community/help/legal-resources") ? "/community/help/legal-resources" : null;
  }
  // pages.community.sap.com other resource pages -> /community/<p>
  if (host === "pages.community.sap.com") {
    const comm = p.startsWith("community/") ? p : `community/${p}`;
    if (has(comm)) return `/${comm}`;
    if (has(p)) return `/${p}`;
    return null;
  }
  // community.sap.com (LIA + t5)
  if (host === "community.sap.com") {
    if (has(p)) return `/${p}`;
    return null;
  }
  return null;
}

function rewrite(html) {
  let out = html;
  // absolute community links
  out = out.replace(
    /href="(https?:)?\/\/(pages\.community\.sap\.com|community\.sap\.com)([^"#?]*)([?#][^"]*)?"/gi,
    (whole, _proto, host, rest, suffix) => {
      const local = localTargetFor(host, rest, host);
      return local ? `href="${local}${suffix || ""}"` : whole;
    }
  );
  return out;
}

function rewriteBareTopics(html) {
  // on community pages, bare /topics/X -> /community/topics/X
  let out = html.replace(/href="\/topics\/([^"#?]+)([?#][^"]*)?"/g, (whole, sub, suffix) => {
    const key = `community/topics/${strip(sub).toLowerCase()}`;
    return has(key) ? `href="/${key}${suffix || ""}"` : whole;
  });
  out = out.replace(/href="\/topics([?#][^"]*)?"/g, (whole, suffix) =>
    has("community/topics") ? `href="/community/topics${suffix || ""}"` : whole
  );
  return out;
}

// rewrite absolute SAP URLs inside `sub-items="..."` JSON (UDEX masthead menus).
function rewriteSubItems(html) {
  return html.replace(/(sub-items=")([^"]*)(")/g, (w, pre, val, post) => {
    let v = val;
    v = v.replace(/https?:\/\/(www\.)?sap\.com(?![a-z0-9.-])/gi, "/");
    v = v.replace(/https?:\/\/community\.sap\.com/gi, "");
    v = v.replace(/https?:\/\/pages\.community\.sap\.com\/topics/gi, "/community/topics");
    v = v.replace(/https?:\/\/pages\.community\.sap\.com/gi, "/community");
    v = v.replace(/https?:\/\/groups\.community\.sap\.com/gi, "");
    v = v.replace(/https?:\/\/[a-z0-9.-]+\.sap\.com[^&"]*/gi, "");
    v = v.replace(/(?<=[&"])url&quot;:&quot;\//gi, 'url&quot;:&quot;');
    return pre + v + post;
  });
}

// community.sap.com masthead names -> local cloned sections (where we have them)
const MASTHEAD_NAMES = {
  "Groups": "/t5/groups/ct-p/groups",
  "Developers": "/t5/developers/ct-p/developers",
  "Products and Technology": "/t5/products-and-technology/ct-p/products",
  "Events": "/t5/events/ct-p/events",
  "Partners": "/community/resources/partners",
  "Topic Pages": "/community/topics",
  "Topics": "/community/topics",
};
function rewriteMastheadNames(html) {
  let out = html;
  for (const [name, dest] of Object.entries(MASTHEAD_NAMES)) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // <udex-masthead-item ... name ... href=...> (order-independent via lookahead)
    out = out.replace(
      new RegExp("(<udex-masthead-item\\b(?=[^>]*?(?:accessible-name|label)=\"" + esc + "\")[^>]*?\\bhref=\")[^\"]*(\")", "gi"),
      `$1${dest}$2`
    );
    // inner shadow <a class="udex-masthead-item" ... aria-label=... href=...>
    out = out.replace(
      new RegExp("(<a\\b(?=[^>]*?aria-label=\"" + esc + "\")[^>]*?\\bhref=\")[^\"]*(\")", "gi"),
      `$1${dest}$2`
    );
    // convert inner <button aria-label=NAME ...>..</button> into a navigable <a href=DEST>
    out = out.replace(
      new RegExp("<button\\b(?=[^>]*?aria-label=\"" + esc + "\")([^>]*?)>([\\s\\S]*?)</button>", "gi"),
      `<a href="${dest}"$1>$2</a>`
    );
  }
  return out;
}

let changedPages = 0;
for (const key of keys) {
  if (!targetPrefixes.some((p) => key === p.replace(/\/$/, "") || key.startsWith(p))) continue;
  const file = path.join(pagesDir, `${key}.html`);
  if (!fs.existsSync(file)) continue;
  const before = fs.readFileSync(file, "utf8");
  let after = rewrite(before);
  if (key.startsWith("community/")) after = rewriteBareTopics(after);
  after = rewriteSapLinks(after);
  after = rewriteSubItems(after);
  after = rewriteMastheadNames(after);
  if (after !== before) { fs.writeFileSync(file, after, "utf8"); changedPages++; }
}
console.log(`community pages updated: ${changedPages}`);



// --- sap.com official web -> local -----------------------------------------
// On community pages, nothing should send the visitor to sap.com / www.sap.com
// / other *.sap.com hosts. SAP-logo + home links go to local "/"; product/page
// links go to the local clone when present, otherwise local home. Only <a>
// (and masthead home-url / button hrefs) are touched -- <link> CSS is left.

function rewriteSapLinks(html) {
  let out = html;
  // masthead SAP home
  out = out.replace(/home-url="(https?:\/\/(?:www\.)?sap\.com[^"]*)"/gi, 'home-url="/"');
  out = out.replace(/home-url="(https?:\/\/(?:www\.)?www\.sap\.com[^"]*)"/gi, 'home-url="/"');
  // <a ... href="https://sap.com..." ...>  (not <link>)
  const re = /(<(a|udex-button|udex-link|udex-masthead-item)\b[^>]*?\bhref=")(https?:\/\/([a-z0-9.-]*\.)?sap\.com[^"]*?)(")/gi;
  out = out.replace(re, (whole, pre, tag, url, _sub, post) => {

    let u;
    try { u = new URL(url); } catch { return `${pre}/${post}`; }
    const host = u.hostname.toLowerCase();
    const key = strip(noHtml(u.pathname || ""));
    // auth/logout/social actions on community are not content pages
    if (/page\.logoutpage|oidcss|disableautocomplete|login/.test(u.pathname) || /page\.logoutpage|oidcss/.test(u.search)) return `${pre}/${post}`;
    if (!key) return `${pre}/${post}`;
    // community hosts
    if (host === "community.sap.com" || host.endsWith(".community.sap.com")) {
      if (has(key)) return `${pre}/${key}${u.search || ""}${u.hash || ""}${post}`;
      return `${pre}/${post}`;
    }
    if (host === "pages.community.sap.com") {
      // handled earlier; nothing here
      return whole;
    }
    // www.sap.com / sap.com product+page links -> local clone or home
    if (host === "sap.com" || host === "www.sap.com") {
      if (has(key)) return `${pre}/${key}${u.search || ""}${u.hash || ""}${post}`;
      if (has(`${key}/index`)) return `${pre}/${key}${post}`;
      return `${pre}/${post}`;
    }
    // any other *.sap.com official sub-site -> local home
    return `${pre}/${post}`;
  });
  return out;
}
