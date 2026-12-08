import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const chromePath = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome';

const urls = process.argv.slice(2);
if (!urls.length) {
  console.error('Usage: node scripts/capture-training.mjs <url> [<url> ...]');
  process.exit(1);
}

const SITE = 'https://training.sap.com';
const CDN = 'https://cdn.training.sap.com';
const PAGES_DIR = path.resolve(process.cwd(), 'public/captured/training/pages');

function slugFromUrl(url) {
  const u = new URL(url);
  let p = u.pathname.replace(/^\/|\/$/g, '');
  p = p.replace(/\.html$/i, '');
  return p || 'index';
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

function rewriteUrls(html, capturedSlugs) {
  const rewriteAttr = (html, attr) => {
    const re = new RegExp(`\\s${attr}="([^"]*)"`, 'g');
    return html.replace(re, (whole, value) => {
      // Absolute training.sap.com URLs
      if (value.startsWith('https://training.sap.com/') || value.startsWith('http://training.sap.com/')) {
        const u = new URL(value);
        const p = u.pathname.replace(/^\/|\/$/g, '').replace(/\.html$/i, '');
        if (capturedSlugs.has(p)) {
          return ` ${attr}="/${p}${u.search}${u.hash}"`;
        }
        return whole; // keep remote absolute
      }
      // Protocol-relative
      if (value.startsWith('//training.sap.com/')) {
        const rest = value.slice('//training.sap.com'.length);
        const u = new URL(`https://training.sap.com${rest}`);
        const p = u.pathname.replace(/^\/|\/$/g, '').replace(/\.html$/i, '');
        if (capturedSlugs.has(p)) {
          return ` ${attr}="/${p}${u.search}${u.hash}"`;
        }
        return ` ${attr}="https://training.sap.com${rest}"`;
      }
      // Root-relative
      if (value.startsWith('/')) {
        // Assets
        if (value.startsWith('/build/')) {
          return ` ${attr}="${SITE}${value}"`;
        }
        if (value.startsWith('/cdn/')) {
          return ` ${attr}="${CDN}${value}"`;
        }
        const u = new URL(`https://training.sap.com${value}`);
        const p = u.pathname.replace(/^\/|\/$/g, '').replace(/\.html$/i, '');
        if (capturedSlugs.has(p)) {
          return ` ${attr}="/${p}${u.search}${u.hash}"`;
        }
        // Uncaptured internal training link -> remote to avoid 404
        return ` ${attr}="${SITE}${value}"`;
      }
      return whole;
    });
  };

  return rewriteAttr(rewriteAttr(html, 'href'), 'src');
}

function rewriteFormActions(html, capturedSlugs) {
  return html.replace(/\saction="([^"]*)"/g, (whole, value) => {
    if (value === '/search') {
      return ` action="${SITE}/search"`;
    }
    if (value.startsWith('/')) {
      const p = value.replace(/^\/|\/$/g, '').replace(/\.html$/i, '');
      if (capturedSlugs.has(p)) return whole;
      return ` action="${SITE}${value}"`;
    }
    return whole;
  });
}

function processHtml(html, capturedSlugs) {
  html = removeScripts(html);
  html = rewriteUrls(html, capturedSlugs);
  html = rewriteFormActions(html, capturedSlugs);
  return html;
}

async function capturePage(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    console.log('Capturing', url);
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });

    // Some pages redirect to add locale/country query params. Wait until the URL
    // is stable for a couple of seconds before capturing.
    let lastUrl = page.url();
    let stable = 0;
    while (stable < 3) {
      await page.waitForTimeout(1000);
      const current = page.url();
      if (current === lastUrl) {
        stable += 1;
      } else {
        lastUrl = current;
        stable = 0;
      }
    }

    try {
      await page.waitForSelector('#app-root-content > *, .page-header, #app-root-footer > *, #app-root-events > *', { timeout: 20000 });
    } catch {
      // fall through
    }
    await page.waitForTimeout(3000);

    try {
      await page.waitForSelector('.search__results, .search-result, .event-listing, .list-item, [data-testid="list-item-delivery"]', { timeout: 15000 });
      await page.waitForTimeout(2000);
    } catch {
      // ignore
    }

    await page.evaluate(async () => {
      const h = document.documentElement.scrollHeight;
      for (let y = 0; y < h; y += 600) {
        window.scrollTo(0, y);
        await new Promise(r => setTimeout(r, 200));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(1500);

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

      // Move body-level stylesheets to the head so they load before rendering.
      const bodyLinks = [];
      for (const el of document.body.querySelectorAll('link[rel="stylesheet"]')) {
        bodyLinks.push(el.outerHTML);
        el.remove();
      }

      document.querySelector('.loader')?.remove();
      document.querySelectorAll('script').forEach((s) => s.remove());
      document.querySelectorAll('noscript').forEach((s) => s.remove());

      // Shadow roots may use adoptedStyleSheets, which getHTML() does not
      // serialize. Convert each adopted stylesheet into an inline <style>.
      for (const root of allRoots) {
        for (const sheet of [...(root.adoptedStyleSheets || [])].reverse()) {
          let css = '';
          try {
            css = [...sheet.cssRules].map((r) => r.cssText).join('\n');
          } catch {}
          if (!css) continue;
          const style = document.createElement('style');
          style.textContent = css;
          root.prepend(style);
        }
      }

      // Without JS, captured header menus stay open. Add shadow-DOM CSS to keep
      // dropdowns closed by default and reveal them on hover/focus.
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

      return { title, description, headLinks: [...headLinks, ...bodyLinks], bodyHtml };
    });

    return { url, ...result };
  } finally {
    await page.close();
  }
}

function writeStaticPage(slug, title, description, headLinks, bodyHtml, capturedSlugs) {
  const file = path.join(PAGES_DIR, `${slug}.html`);
  ensureDir(path.dirname(file));

  const processedHead = processHtml(headLinks.join('\n'), capturedSlugs);
  const processedBody = processHtml(bodyHtml, capturedSlugs);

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
  console.log('Wrote static page', slug);
}

function updateRewrites(capturedSlugs) {
  const configPath = path.resolve(process.cwd(), 'next.config.ts');
  let config = fs.readFileSync(configPath, 'utf8');

  const rewriteLines = [...capturedSlugs]
    .sort()
    .map((slug) => `        { source: "/${slug}", destination: "/captured/training/pages/${slug}.html" },`)
    .join('\n');

  const markerStart = '        // TRAINING-CAPTURE REWRITES (auto-generated)';
  const markerEnd = '        // END TRAINING-CAPTURE REWRITES';

  const newBlock = `${markerStart}\n${rewriteLines}\n${markerEnd}`;

  if (config.includes(markerStart)) {
    config = config.replace(new RegExp(`${markerStart}[\\s\\S]*?${markerEnd}`, 'm'), newBlock);
  } else {
    config = config.replace(
      /(beforeFiles: \[)/,
      `$1\n${newBlock}\n`
    );
  }

  fs.writeFileSync(configPath, config, 'utf8');
  console.log('Updated next.config.ts rewrites');
}

function existingCapturedSlugs() {
  if (!fs.existsSync(PAGES_DIR)) return new Set();
  const slugs = new Set();
  for (const file of fs.readdirSync(PAGES_DIR, { recursive: true })) {
    if (typeof file !== 'string' || !file.endsWith('.html')) continue;
    const rel = file.replace(/\\/g, '/');
    slugs.add(rel.replace(/\.html$/i, ''));
  }
  return slugs;
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  try {
    const captures = [];
    for (const url of urls) {
      captures.push(await capturePage(browser, url));
    }

    const capturedSlugs = new Set([
      ...existingCapturedSlugs(),
      ...captures.map((c) => slugFromUrl(c.url)),
    ]);
    console.log('Captured slugs:', [...capturedSlugs].sort());

    for (const cap of captures) {
      const slug = slugFromUrl(cap.url);
      writeStaticPage(slug, cap.title, cap.description, cap.headLinks, cap.bodyHtml, capturedSlugs);
    }

    updateRewrites(capturedSlugs);

    console.log('Done.');
  } finally {
    await browser.close();
  }
})();
