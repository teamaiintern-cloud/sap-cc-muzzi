import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright-core';

const chromePath = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome';

const SITE = 'https://training.sap.com';
const CDN = 'https://cdn.training.sap.com';
const SITEMAP_URL = `${SITE}/sitemap/sitemap.xml`;
const PAGES_DIR = path.resolve(process.cwd(), 'public/captured/training/pages');
const FAILURES_FILE = path.resolve(process.cwd(), 'scripts/_capture-failures.json');

const args = process.argv.slice(2);
function argValue(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
}
const LIMIT = Number(argValue('--limit', '0')) || 0;
const CONCURRENCY = Number(argValue('--concurrency', '6')) || 6;
const RETRY_ONLY = args.includes('--retry-failures');
const URL_ARGS = args.filter((a) => a.startsWith('http'));

function slugFromUrl(url) {
  const u = new URL(url);
  let p = u.pathname.replace(/^\/|\/$/g, '');
  p = p.replace(/\.html$/i, '');
  p = p || 'index';
  try { p = decodeURIComponent(p); } catch { /* keep raw */ }
  p = p.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  p = p.replace(/[^A-Za-z0-9._/-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '') || 'index';
  // Windows paths cap at ~260 chars; shorten extreme slugs deterministically.
  if (p.length > 120) {
    const hash = crypto.createHash('md5').update(p).digest('hex').slice(0, 10);
    p = `${p.slice(0, 100)}-${hash}`;
  }
  return p;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function removeScripts(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');
}

// Case-insensitive lookup: live links sometimes use a different case than the
// canonical URL we captured (e.g. /content/3toRun-... vs /content/3torun-...).
function makeSlugLookup(slugs) {
  const map = new Map();
  for (const s of slugs) map.set(s.toLowerCase(), s);
  return map;
}

function rewriteUrls(html, slugLookup) {
  const rewriteAttr = (html, attr) => {
    const re = new RegExp(`\\s${attr}="([^"]*)"`, 'g');
    return html.replace(re, (whole, value) => {
      const toLocal = (pathname, suffix) => {
        let p = pathname.replace(/^\/|\/$/g, '').replace(/\.html$/i, '');
        try { p = decodeURIComponent(p); } catch { /* keep raw */ }
        p = p.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
        p = p.replace(/[^A-Za-z0-9._/-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
        if (p.length > 120) {
          const hash = crypto.createHash('md5').update(p).digest('hex').slice(0, 10);
          p = `${p.slice(0, 100)}-${hash}`;
        }
        const hit = slugLookup.get(p.toLowerCase());
        if (hit) return ` ${attr}="/${hit}${suffix}"`;
        return null;
      };
      if (value.startsWith('https://training.sap.com/') || value.startsWith('http://training.sap.com/')) {
        const u = new URL(value);
        return toLocal(u.pathname, `${u.search}${u.hash}`) ?? whole;
      }
      if (value.startsWith('//training.sap.com/')) {
        const rest = value.slice('//training.sap.com'.length);
        const u = new URL(`${SITE}${rest}`);
        return toLocal(u.pathname, `${u.search}${u.hash}`) ?? ` ${attr}="${SITE}${rest}"`;
      }
      if (value.startsWith('/')) {
        if (value.startsWith('/build/')) return ` ${attr}="${SITE}${value}"`;
        if (value.startsWith('/cdn/')) return ` ${attr}="${CDN}${value}"`;
        const u = new URL(`${SITE}${value}`);
        return toLocal(u.pathname, `${u.search}${u.hash}`) ?? ` ${attr}="${SITE}${value}"`;
      }
      return whole;
    });
  };
  return rewriteAttr(rewriteAttr(html, 'href'), 'src');
}

function rewriteFormActions(html, slugLookup) {
  return html.replace(/\saction="([^"]*)"/g, (whole, value) => {
    if (value.startsWith('/')) {
      const p = value.replace(/^\/|\/$/g, '').replace(/\.html$/i, '');
      if (slugLookup.has(p.toLowerCase())) return whole;
      return ` action="${SITE}${value}"`;
    }
    return whole;
  });
}

function processHtml(html, slugLookup) {
  html = removeScripts(html);
  html = rewriteUrls(html, slugLookup);
  html = rewriteFormActions(html, slugLookup);
  return html;
}

async function fetchSitemapUrls() {
  console.log('Fetching sitemap...');
  const res = await fetch(SITEMAP_URL);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1].trim()
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&'));
  console.log(`Sitemap lists ${urls.length} URLs`);
  return urls;
}

function existingCapturedSlugs() {
  if (!fs.existsSync(PAGES_DIR)) return [];
  const slugs = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith('.html')) slugs.push(prefix + entry.name.replace(/\.html$/i, ''));
    }
  };
  walk(PAGES_DIR, '');
  return slugs;
}

async function capturePage(browser, url, slow = false) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto(url, { waitUntil: slow ? 'networkidle' : 'domcontentloaded', timeout: 60000 });

    // Wait for the SPA to render its content.
    try {
      await page.waitForSelector('#app-root-content > *, .page-header, #app-root-footer > *, #app-root-events > *', { timeout: slow ? 25000 : 12000 });
    } catch { /* capture whatever rendered */ }
    await page.waitForTimeout(slow ? 3000 : 1200);

    // Trigger lazy-loaded images.
    await page.evaluate(async () => {
      const h = document.documentElement.scrollHeight;
      for (let y = 0; y < h; y += 800) {
        window.scrollTo(0, y);
        await new Promise(r => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(slow ? 1500 : 600);

    const result = await page.evaluate(() => {
      const collectShadowRoots = (node) => {
        const roots = [];
        const walk = (n) => {
          for (const c of n.querySelectorAll('*')) {
            if (c.shadowRoot) {
              roots.push(c.shadowRoot);
              walk(c.shadowRoot);
            }
          }
        };
        if (node.shadowRoot) {
          roots.push(node.shadowRoot);
          walk(node.shadowRoot);
        }
        walk(node);
        return roots;
      };

      const allRoots = collectShadowRoots(document.documentElement);
      const bodyRoots = collectShadowRoots(document.body);

      const title = document.title;
      const description = document.querySelector('meta[name="description"]')?.content || '';

      const headLinks = [];
      for (const el of document.head.querySelectorAll('link[rel="stylesheet"], style')) {
        headLinks.push(el.outerHTML);
      }
      const bodyLinks = [];
      for (const el of document.body.querySelectorAll('link[rel="stylesheet"]')) {
        bodyLinks.push(el.outerHTML);
        el.remove();
      }

      document.querySelector('.loader')?.remove();
      document.querySelectorAll('script').forEach((s) => s.remove());
      document.querySelectorAll('noscript').forEach((s) => s.remove());

      // Inline adoptedStyleSheets so shadow-DOM components keep their styling.
      for (const root of allRoots) {
        for (const sheet of [...(root.adoptedStyleSheets || [])].reverse()) {
          let css = '';
          try {
            css = [...sheet.cssRules].map((r) => r.cssText).join('\n');
          } catch { /* cross-origin sheet */ }
          if (!css) continue;
          const style = document.createElement('style');
          style.textContent = css;
          root.prepend(style);
        }
      }

      // Keep header dropdowns closed by default without JS; open on hover.
      const dropdownCss = `
        .submenu-list, .submenu-list--explore { display: none !important; }
        .has-submenu-wrapper:hover .submenu-list,
        .has-submenu-wrapper:focus-within .submenu-list,
        .has-submenu-wrapper:hover .submenu-list--explore,
        .has-submenu-wrapper:focus-within .submenu-list--explore { display: block !important; }
      `;
      for (const root of allRoots) {
        if (!root.querySelector('.submenu-list')) continue;
        const style = document.createElement('style');
        style.textContent = dropdownCss;
        root.prepend(style);
      }

      const bodyHtml = document.body.getHTML({ shadowRoots: bodyRoots });
      return { title, description, headLinks: [...headLinks, ...bodyLinks], bodyHtml, finalUrl: location.href };
    });

    return { requestedUrl: url, ...result };
  } finally {
    await page.close();
  }
}

function writeStaticPage(slug, title, description, headLinks, bodyHtml, slugLookup) {
  const file = path.join(PAGES_DIR, `${slug}.html`);
  ensureDir(path.dirname(file));

  // Remove any stale file for the same slug in different letter case.
  const dir = path.dirname(file);
  const base = path.basename(file).toLowerCase();
  for (const entry of fs.readdirSync(dir)) {
    if (entry.toLowerCase() === base && entry !== path.basename(file)) {
      fs.rmSync(path.join(dir, entry));
    }
  }

  const processedHead = processHtml(headLinks.join('\n'), slugLookup);
  const processedBody = processHtml(bodyHtml, slugLookup);

  const full = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  ${processedHead}
</head>
<body>
  ${processedBody}
</body>
</html>`;

  fs.writeFileSync(file, full, 'utf8');
}

function updateRewrites() {
  const configPath = path.resolve(process.cwd(), 'next.config.ts');
  let config = fs.readFileSync(configPath, 'utf8');

  const slugs = existingCapturedSlugs().sort();
  const rewriteLines = slugs
    .map((slug) => `        { source: "/${slug}", destination: "/captured/training/pages/${slug}.html" },`)
    .join('\n');

  const markerStart = '        // TRAINING-CAPTURE REWRITES (auto-generated)';
  const markerEnd = '        // END TRAINING-CAPTURE REWRITES';
  const newBlock = `${markerStart}\n${rewriteLines}\n${markerEnd}`;

  if (config.includes(markerStart)) {
    const startIdx = config.indexOf(markerStart);
    const endIdx = config.indexOf(markerEnd);
    config = config.slice(0, startIdx) + newBlock + config.slice(endIdx + markerEnd.length);
  } else {
    config = config.replace(/(beforeFiles: \[)/, `$1\n${newBlock}\n`);
  }

  fs.writeFileSync(configPath, config, 'utf8');
  console.log(`Updated next.config.ts rewrites (${slugs.length} routes)`);
}

(async () => {
  const sitemapUrls = RETRY_ONLY ? [] : await fetchSitemapUrls();
  const existing = existingCapturedSlugs();
  const allSlugs = new Set(existing.map((s) => s.toLowerCase()));
  for (const u of sitemapUrls) allSlugs.add(slugFromUrl(u).toLowerCase());
  const slugLookup = makeSlugLookup([...allSlugs, ...existing]);

  let queue = sitemapUrls;
  if (URL_ARGS.length > 0) {
    queue = URL_ARGS;
  } else if (RETRY_ONLY) {
    queue = JSON.parse(fs.readFileSync(FAILURES_FILE, 'utf8'));
  } else if (LIMIT > 0) {
    queue = queue.slice(0, LIMIT);
  }

  console.log(`Capturing ${queue.length} pages with concurrency ${CONCURRENCY}...`);
  const started = Date.now();
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });

  const failures = [];
  let done = 0;

  const worker = async () => {
    while (queue.length > 0) {
      const url = queue.shift();
      const t0 = Date.now();
      try {
        const cap = await capturePage(browser, url, RETRY_ONLY);
        // Canonical slug from the final landed URL, so redirects collapse.
        const slug = slugFromUrl(cap.finalUrl || url);
        slugLookup.set(slug.toLowerCase(), slug);
        writeStaticPage(slug, cap.title, cap.description, cap.headLinks, cap.bodyHtml, slugLookup);
        // The live site redirects this URL elsewhere — keep a local copy under
        // the requested path too so links to it still resolve.
        const requestedSlug = slugFromUrl(url);
        if (requestedSlug !== slug) {
          writeStaticPage(requestedSlug, cap.title, cap.description, cap.headLinks, cap.bodyHtml, slugLookup);
        }
        done += 1;
        console.log(`[${done}] ${slug} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      } catch (err) {
        failures.push(url);
        done += 1;
        console.log(`[${done}] FAILED ${url}: ${String(err).slice(0, 160)}`);
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

    if (failures.length > 0 && !RETRY_ONLY) {
      fs.writeFileSync(FAILURES_FILE, JSON.stringify(failures, null, 2));
      console.log(`${failures.length} failures written to ${FAILURES_FILE} — rerun with --retry-failures`);
    } else if (RETRY_ONLY) {
      fs.writeFileSync(FAILURES_FILE, JSON.stringify(failures, null, 2));
      console.log(`Retry pass done, ${failures.length} still failing`);
    }

    updateRewrites();
    console.log(`Done in ${((Date.now() - started) / 60000).toFixed(1)} min. ${done} pages processed.`);
  } finally {
    await browser.close();
  }
})();
