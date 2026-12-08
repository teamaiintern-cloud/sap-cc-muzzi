// Point every link to an SAP website at this local clone. Safe to re-run.
//
//   node scripts/localize-all-links.mjs            # rewrite the files
//   node scripts/localize-all-links.mjs --dry-run  # only report
//
// Covers the captured sap.com pages (content/pages) and the captured
// training / learning pages (public/captured/training/pages). Links whose
// page is cloned go straight to it. Links to SAP pages that are not cloned
// still stay on localhost: they get a local address, and the catch-all route
// shows a "not in the local copy" page there instead of leaving the site.
// Links to other companies' sites (YouTube, LinkedIn, ...) are left alone.

import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const dryRun = process.argv.includes("--dry-run");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "content/manifest.json"), "utf8"));
const keys = new Set(Object.keys(manifest));

// Training / learning pages are served by beforeFiles rewrites.
const trainingSources = new Set(
  [...fs.readFileSync(path.join(root, "next.config.ts"), "utf8").matchAll(/source: "([^"]+)", destination: "\/captured\/training\//g)].map((m) => m[1]),
);

// App routes with their own page.tsx (no dynamic segments).
const appRoutes = new Set(["/"]);
(function walk(dir, rel) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (e.name.startsWith("[") || e.name.startsWith("(") || e.name.startsWith("_")) continue;
    const r = `${rel}/${e.name}`;
    if (fs.existsSync(path.join(dir, e.name, "page.tsx"))) appRoutes.add(r);
    walk(path.join(dir, e.name), r);
  }
})(path.join(root, "src/app"), "");

const regions = new Set([...keys].filter((k) => /^[a-z-]+\/index$/.test(k)).map((k) => k.split("/")[0]));

const strip = (p) => p.replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
const noExt = (p) => p.replace(/\.(html?|htm)$/i, "").replace(/(^|\/)index$/, "");

/** Local path when the page exists in this clone, else undefined. */
function existing(localPath) {
  const p = strip(localPath);
  if (appRoutes.has(`/${p}`) || (p === "" && appRoutes.has("/"))) return `/${p}`;
  if (trainingSources.has(`/${p}`)) return `/${p}`;
  if (keys.has(p) || keys.has(`${p}/index`)) return `/${p}`;
  // Country sites fall back to the global page (see [...slug]/page.tsx).
  const [first, ...rest] = p.split("/");
  if (regions.has(first) && rest.length) {
    const g = rest.join("/");
    if (keys.has(g) || keys.has(`${g}/index`)) return `/${p}`;
  }
  return undefined;
}

const SAP_HOST = /(^|\.)(sap\.com|sap|sap\.cn|sapjam\.com|concur\.com|signavio\.com|ariba\.com|successfactors\.com|leanix\.net|hana\.ondemand\.com|sapinsights\.eu\.qualtrics\.com)$/i;

/** Map an absolute SAP URL to [localPath, cloned?]. */
export function localize(u) {
  const host = u.hostname.toLowerCase().replace(/^sap\.com$/, "www.sap.com");
  const p = strip(noExt(decodeURIComponent(u.pathname)));
  const tryAll = (...cands) => {
    for (const c of cands) if (c !== undefined) { const hit = existing(c); if (hit) return [hit, true]; }
    return undefined;
  };
  let hit;
  switch (host) {
    case "www.sap.com":
      hit = tryAll(p, p.replace(/^corporate\/en\//, ""));
      break;
    case "training.sap.com":
      hit = p === "" ? tryAll("learninghub", "index") : tryAll(p, `learning/${p}`);
      break;
    case "learning.sap.com":
      hit = tryAll(p ? `learning/${p}` : "learning");
      break;
    case "community.sap.com":
      hit = p === "" ? tryAll("community") : tryAll(p, `community/${p}`);
      break;
    case "pages.community.sap.com":
      hit = p === "" ? tryAll("community") : tryAll(`community/${p}`, p === "resources-legal" ? "community/help/legal-resources" : undefined, p === "resources/event-organizer" ? "community/events/event-organizer" : undefined);
      break;
    case "support.sap.com":
      hit = p === "" || p === "en" ? tryAll("support") : tryAll(`support/${p}`);
      break;
    case "help.sap.com":
      hit = p === "" ? tryAll("help") : tryAll(`help/${p}`, p.startsWith("docs") ? "help/docs" : undefined);
      break;
    case "me.sap.com":
      hit = tryAll("sap-for-me");
      break;
    case "accounts.sap.com":
      hit = tryAll("login");
      break;
  }
  if (hit) return hit;
  // Not cloned: keep it on localhost all the same.
  const local = host === "www.sap.com" ? `/${p}` : `/${host}${p ? `/${p}` : ""}`;
  return [local, false];
}

function rewriteUrl(raw, stats) {
  const decoded = raw.replace(/&amp;/g, "&").trim();
  let u;
  try {
    if (/^\/\//.test(decoded)) u = new URL(`https:${decoded}`);
    else if (/^https?:\/\//i.test(decoded)) u = new URL(decoded);
    else return raw;
  } catch {
    return raw;
  }
  if (!SAP_HOST.test(u.hostname)) return raw;
  const [local, cloned] = localize(u);
  stats[cloned ? "cloned" : "notCloned"]++;
  if (!cloned) stats.missing.set(`${u.hostname}${u.pathname}`, (stats.missing.get(`${u.hostname}${u.pathname}`) ?? 0) + 1);
  return local + (u.hash || "");
}

// Only navigation: <a>/<area> links and <form> targets. Stylesheets, scripts
// and images (<link href>, src=...) are resources, not links, and stay put.
const TAG = /<(a|area|form)\b[^>]*>/gi;
const ATTR = /(\s(?:href|action|data-href)\s*=\s*)(["'])([^"']*)\2/gi;

export function localizeHtml(html, stats) {
  return html.replace(TAG, (tag) =>
    tag.replace(ATTR, (m, pre, q, val) => {
      const next = rewriteUrl(val, stats);
      return next === val ? m : `${pre}${q}${next}${q}`;
    }),
  );
}

// Windows can briefly lock a file another process (dev server, antivirus) is
// reading. Retry a few times, then report it instead of stopping the run.
function writeWithRetry(file, text, stats) {
  for (let i = 0; i < 6; i++) {
    try {
      fs.writeFileSync(file, text);
      return;
    } catch (err) {
      if (i === 5) {
        (stats.failed ??= []).push(`${path.relative(root, file)}: ${err.code}`);
        return;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * (i + 1));
    }
  }
}

function* walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.html?$/i.test(e.name)) yield p;
  }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("localize-all-links.mjs")) {
  const stats = { files: 0, changed: 0, cloned: 0, notCloned: 0, missing: new Map() };
  for (const dir of ["content/pages", "public/captured/training/pages"]) {
    for (const file of walk(path.join(root, dir))) {
      stats.files++;
      const html = fs.readFileSync(file, "utf8");
      const out = localizeHtml(html, stats);
      if (out !== html) {
        stats.changed++;
        if (!dryRun) writeWithRetry(file, out, stats);
      }
    }
  }
  console.log(`${dryRun ? "[dry run] " : ""}files ${stats.files}, changed ${stats.changed}`);
  console.log(`SAP links -> cloned local page: ${stats.cloned}; -> local "not in copy" page: ${stats.notCloned}`);
  const top = [...stats.missing].sort((a, b) => b[1] - a[1]);
  console.log(`distinct SAP pages not cloned: ${top.length}`);
  if (stats.failed?.length) console.log(`could not write ${stats.failed.length} files:\n  ${stats.failed.join("\n  ")}`);
  for (const [u, c] of top.slice(0, 40)) console.log(String(c).padStart(7), u);
}
