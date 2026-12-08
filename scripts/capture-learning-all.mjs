import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright-core';

// Captures learning.sap.com pages (editorial, learning-paths, live-sessions,
// videos + directly linked utility pages) into public/captured/training/pages/learning/,
// localizes their assets, and rewrites links so navigation stays on localhost.

const chromePath = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome';

const SITE = 'https://learning.sap.com';
const PAGES_DIR = path.resolve(process.cwd(), 'public/captured/training/pages');
const LEARNING_DIR = path.join(PAGES_DIR, 'learning');
const ASSETS_DIR = path.resolve(process.cwd(), 'public/captured/training/assets/learning');
const ASSETS_ROUTE = '/captured/training/assets/learning';
const FAILURES_FILE = path.resolve(process.cwd(), 'scripts/_learning-failures.json');

const CONCURRENCY = Number(process.argv[process.argv.indexOf('--concurrency') + 1] || 6);
const LIMIT = Number(process.argv[process.argv.indexOf('--limit') + 1] || 0);

// Directly linked pages that are not in any sitemap.
const EXTRA_PATHS = [
  '/about/legal/privacy', '/account/consent-management', '/browse', '/browse/industries',
  '/browse/roles', '/courses', '/enterprise-support', '/helpcenter',
  '/helpcenter/certification-support', '/helpcenter/certification-support/practical-exam-preparation',
  '/helpcenter/certification-support/scenario-based-assessment-faqs',
  '/helpcenter/certification-support/step-by-step-guide-practical-exams',
  '/helpcenter/certification-support/system-based-assessments-faq',
  '/learning-journeys', '/learninghub-subscriptions', '/live-sessions', '/my-learning',
  '/my-learning/certifications', '/my-learning/instructor-led-training', '/my-learning/my-learning-list',
  '/my-learning/progress', '/my-learning/subscription', '/practice-systems', '/products',
  '/release-notes', '/search', '/videos', '/get-certified', '/certifications',
];

function slugFromPath(p) {
  let s = p.replace(/^\/|\/$/g, '') || 'index';
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  s = s.replace(/[^A-Za-z0-9._/-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '') || 'index';
  if (s.length > 200) {
    const hash = crypto.createHash('md5').update(s).digest('hex').slice(0, 10);
    s = `${s.slice(0, 100)}-${hash}`;
  }
  return s;
}

async function fetchUrlList() {
  const urls = new Set();
  const maps = ['editorial-pages', 'learning-paths', 'live-sessions', 'videos'];
  for (const m of maps) {
    const res = await fetch(`${SITE}/sitemap-en/${m}-sitemap.xml`);
    const xml = await res.text();
    for (const mm of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const u = mm[1].trim().replace(/&amp;/g, '&');
      urls.add(u);
    }
  }
  for (const p of EXTRA_PATHS) urls.add(SITE + p);
  return [...urls];
}

// ---------- asset localization (shared cache) ----------
const assetCache = new Map(); // remote url -> local route (or null)

function assetName(url, contentType) {
  const u = new URL(url);
  const base = u.pathname.replace(/^\/+/, '').replace(/\//g, '_') || 'index';
  const hasQuery = u.search.length > 1;
  const hash = hasQuery ? '-' + crypto.createHash('md5').update(u.search).digest('hex').slice(0, 8) : '';
  let ext = path.extname(base);
  if (!ext || hasQuery || ext.length > 6) {
    const ct = (contentType || '').split(';')[0];
    const map = { 'text/css': '.css', 'image/svg+xml': '.svg', 'image/webp': '.webp', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'font/woff2': '.woff2', 'font/woff': '.woff', 'video/mp4': '.mp4', 'application/javascript': '.js' };
    ext = map[ct] || (ext.length <= 6 ? ext : '') || '.bin';
  }
  return `${base.replace(/\.[a-z0-9]+$/i, '')}${hash}${ext}`;
}

async function downloadAsset(url) {
  if (assetCache.has(url)) return assetCache.get(url);
  const promise = (async () => {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*' } });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      const buf = Buffer.from(await res.arrayBuffer());
      const name = assetName(url, ct);
      fs.mkdirSync(ASSETS_DIR, { recursive: true });
      fs.writeFileSync(path.join(ASSETS_DIR, name), buf);
      const local = `${ASSETS_ROUTE}/${name}`;
      if (ct.includes('css') || name.endsWith('.css')) {
        await localizeCssFile(path.join(ASSETS_DIR, name), url);
      }
      return local;
    } catch { return null; }
  })();
  assetCache.set(url, promise);
  const result = await promise;
  assetCache.set(url, result);
  return result;
}

async function localizeCssFile(file, cssUrl) {
  let css = fs.readFileSync(file, 'utf8');
  const re = /url\((['"]?)([^'")]+)\1\)/g;
  const nested = new Map();
  let m;
  while ((m = re.exec(css)) !== null) {
    const raw = m[2];
    if (raw.startsWith('data:') || raw.startsWith('/captured/')) continue;
    try {
      const abs = new URL(raw, cssUrl).href;
      if (/^https?:\/\//.test(abs)) nested.set(raw, abs);
    } catch { /* ignore */ }
  }
  for (const [raw, abs] of nested) {
    const local = await downloadAsset(abs);
    if (!local) continue;
    css = css.split(`url(${raw})`).join(`url(${local})`)
      .split(`url("${raw}")`).join(`url("${local}")`)
      .split(`url('${raw}')`).join(`url('${local}')`);
  }
  fs.writeFileSync(file, css, 'utf8');
}

// ---------- page capture ----------
async function capturePage(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    try { await page.waitForSelector('#__next > *, body > div', { timeout: 12000 }); } catch { /* proceed */ }
    await page.waitForTimeout(1800);
    await page.evaluate(async () => {
      const h = document.documentElement.scrollHeight;
      for (let y = 0; y < h; y += 900) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 100)); }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(600);
    const result = await page.evaluate(() => {
      const collectShadowRoots = (node) => {
        const roots = [];
        const walk = (n) => {
          for (const c of n.querySelectorAll('*')) {
            if (c.shadowRoot) { roots.push(c.shadowRoot); walk(c.shadowRoot); }
          }
        };
        if (node.shadowRoot) { roots.push(node.shadowRoot); walk(node.shadowRoot); }
        walk(node);
        return roots;
      };
      const allRoots = collectShadowRoots(document.documentElement);
      const bodyRoots = collectShadowRoots(document.body);
      for (const root of allRoots) {
        for (const sheet of [...(root.adoptedStyleSheets || [])].reverse()) {
          let css = '';
          try { css = [...sheet.cssRules].map((r) => r.cssText).join('\n'); } catch { /* cross-origin */ }
          if (!css) continue;
          const style = document.createElement('style');
          style.textContent = css;
          root.prepend(style);
        }
      }
      const title = document.title;
      const description = document.querySelector('meta[name="description"]')?.content || '';
      const headLinks = [];
      for (const el of document.head.querySelectorAll('link[rel="stylesheet"], style')) headLinks.push(el.outerHTML);
      document.querySelectorAll('script').forEach((s) => s.remove());
      document.querySelectorAll('noscript').forEach((s) => s.remove());
      return {
        title, description, headLinks,
        bodyHtml: document.body.getHTML({ shadowRoots: bodyRoots }),
        bodyAttrs: document.body.outerHTML.match(/<body([^>]*)>/)?.[1] || '',
        finalUrl: location.href,
      };
    });
    return { requestedUrl: url, ...result };
  } finally {
    await page.close();
  }
}

// ---------- html post-processing ----------
async function processHtml(html) {
  // Absolutize _next refs so they can be localized.
  html = html.replace(/(href|src|poster)="\/_next\//g, '$1="https://learning.sap.com/_next/');
  html = html.split('https://training.sap.com/_next/').join('https://learning.sap.com/_next/');

  // _next/image optimizer URLs (also inside srcset) -> download underlying image.
  const imgRe = /(?:https:\/\/learning\.sap\.com)?\/_next\/image\?url=([^&"'\s]+)&(?:amp;)?w=\d+(?:&(?:amp;)?q=\d+)?/g;
  let m;
  const imgUrls = new Set();
  while ((m = imgRe.exec(html)) !== null) imgUrls.add(m[0]);
  for (const full of imgUrls) {
    let inner = decodeURIComponent(full.match(/url=([^&]+)/)[1]);
    if (inner.startsWith('/')) inner = SITE + inner;
    const local = await downloadAsset(inner);
    if (local) html = html.split(full).join(local);
  }

  // Collect remaining asset URLs.
  const assetUrls = new Set();
  const re = /(?:href|src|poster)="(https?:\/\/[^"]+)"|url\((['"]?)(https?:\/\/[^'")]+)\2\)/g;
  while ((m = re.exec(html)) !== null) {
    const u = m[1] || m[3];
    if (!u) continue;
    try {
      const p = new URL(u);
      if (p.hostname === 'learning.sap.com' && p.pathname.startsWith('/_next/')) assetUrls.add(u);
      else if (p.hostname.endsWith('contentstack.com')) assetUrls.add(u);
      else if (p.hostname === 'learning.sap.com' && /\.(woff2?|ttf|otf|mp4|webm|svg|png|jpe?g|webp|ico)(\?|$)/i.test(p.pathname)) assetUrls.add(u);
    } catch { /* ignore */ }
  }
  for (const u of assetUrls) {
    const local = await downloadAsset(u);
    if (local) html = html.split(u).join(local);
  }

  // Links: absolute learning.sap.com -> local /learning/...
  html = html.replace(/href="https:\/\/learning\.sap\.com(\/[^"#]*)?"/g, (whole, p) => {
    if (!p || p === '/') return 'href="/learning/index"';
    return `href="/learning${p}"`;
  });
  // Root-relative page links -> /learning/... (skip assets and already-local).
  html = html.replace(/href="\/(?!captured\/|_next\/|learning\/)([^"#]*)"/g, 'href="/learning/$1"');
  // JSON-ish url attributes used by web components.
  html = html.replace(/url&quot;:&quot;\/(?!captured\/|_next\/)([^&]*?)&quot;/g, 'url&quot;:&quot;/learning/$1&quot;');

  // Custom elements hidden without JS hydration.
  const hiddenRule = html.match(/([a-z0-9-]*ds-[a-z0-9-]*(?:,[a-z0-9-]*ds-[a-z0-9-]*)*)\{visibility:hidden\}/i);
  if (hiddenRule) {
    html = html.replace('</head>', `<style>${hiddenRule[1]}{visibility:inherit !important}</style></head>`);
  }
  return html;
}

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function writePage(slug, cap) {
  const file = path.join(LEARNING_DIR, `${slug}.html`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(cap.title)}</title>
  <meta name="description" content="${esc(cap.description)}">
  ${cap.headLinks.join('\n')}
</head>
<body${cap.bodyAttrs}>
  ${cap.bodyHtml}
</body>
</html>`;
  html = await processHtml(html);
  fs.writeFileSync(file, html, 'utf8');
}

function updateRewrites() {
  const configPath = path.resolve(process.cwd(), 'next.config.ts');
  let config = fs.readFileSync(configPath, 'utf8');
  const slugs = [];
  const walk = (dir, prefix) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name), `${prefix}${e.name}/`);
      else if (e.name.endsWith('.html')) slugs.push(prefix + e.name.replace(/\.html$/i, ''));
    }
  };
  walk(PAGES_DIR, '');
  slugs.sort();
  const lines = slugs.map((s) => `        { source: "/${s}", destination: "/captured/training/pages/${s}.html" },`).join('\n');
  const markerStart = '        // TRAINING-CAPTURE REWRITES (auto-generated)';
  const markerEnd = '        // END TRAINING-CAPTURE REWRITES';
  const block = `${markerStart}\n${lines}\n        { source: "/learning", destination: "/captured/training/pages/learning/index.html" },\n${markerEnd}`;
  const si = config.indexOf(markerStart), ei = config.indexOf(markerEnd);
  if (si >= 0 && ei > si) {
    config = config.slice(0, si) + block + config.slice(ei + markerEnd.length);
  } else {
    config = config.replace(/(beforeFiles: \[)/, `$1\n${block}\n`);
  }
  fs.writeFileSync(configPath, config, 'utf8');
  console.log(`Updated next.config.ts (${slugs.length} routes)`);
}

// Rewrite absolute learning.sap.com links in every captured page (training +
// learning) to local routes.
function rewriteGlobalLinks() {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.html')) files.push(f); } };
  walk(PAGES_DIR);
  let touched = 0;
  for (const file of files) {
    let html = fs.readFileSync(file, 'utf8');
    const orig = html;
    html = html.replace(/href="https:\/\/learning\.sap\.com(\/[^"#]*)?"/g, (whole, p) => {
      if (!p || p === '/') return 'href="/learning/index"';
      if (p.startsWith('/_next/')) return whole;
      return `href="/learning${p}"`;
    });
    if (html !== orig) { fs.writeFileSync(file, html, 'utf8'); touched++; }
  }
  console.log(`global learning.sap.com link rewrite: ${touched} pages touched`);
}

(async () => {
  let urls = await fetchUrlList();
  console.log(`${urls.length} learning.sap.com URLs to capture`);
  if (LIMIT > 0) urls = urls.slice(0, LIMIT);

  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const failures = [];
  let done = 0;
  const started = Date.now();
  const queue = [...urls];
  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length) {
        const url = queue.shift();
        try {
          const cap = await capturePage(browser, url);
          const slug = slugFromPath(new URL(url).pathname);
          await writePage(slug, cap);
          done++;
          if (done % 25 === 0) console.log(`[${done}/${urls.length}] ${slug}`);
        } catch (err) {
          failures.push(url);
          done++;
          console.log(`[${done}] FAILED ${url}: ${String(err).slice(0, 100)}`);
        }
      }
    }));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(FAILURES_FILE, JSON.stringify(failures, null, 2));
  console.log(`${failures.length} failures -> ${FAILURES_FILE}`);
  updateRewrites();
  rewriteGlobalLinks();
  console.log(`Done in ${((Date.now() - started) / 60000).toFixed(1)} min.`);
})();
