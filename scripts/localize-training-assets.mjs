import fs from 'node:fs';
import path from 'node:path';

// Localizes remote assets referenced by the captured training pages:
// images, fonts, and CSS (plus url(...) references inside CSS) are downloaded
// into public/captured/training/assets/... and the page files are rewritten
// to point at the local copies.

const PAGES_DIR = path.resolve(process.cwd(), 'public/captured/training/pages');
const ASSETS_DIR = path.resolve(process.cwd(), 'public/captured/training/assets');
const ASSETS_ROUTE = '/captured/training/assets';

const ASSET_HOSTS = ['training.sap.com', 'cdn.training.sap.com', 'cdn.udex.services.sap.com'];
const ASSET_EXT = /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|otf|css)(\?|#|$)/i;

const CONCURRENCY = 10;

function listHtmlFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.html')) files.push(full);
    }
  };
  walk(PAGES_DIR);
  return files;
}

function collectAssetUrls(files) {
  const urls = new Set();
  const urlRe = /(?:href|src)="(https?:\/\/[^"]+|\/[^"]+)"|url\((['"]?)(https?:\/\/[^'")]+|\/[^'")]+)\2\)/g;
  for (const file of files) {
    const html = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = urlRe.exec(html)) !== null) {
      const raw = m[1] || m[3];
      if (!raw) continue;
      if (raw.startsWith('/captured/') || raw.includes('captured_training_assets')) continue;
      const absolute = raw.startsWith('/') ? `https://training.sap.com${raw}` : raw;
      try {
        const u = new URL(absolute);
        if (u.pathname.startsWith('/captured/')) continue;
        if (ASSET_HOSTS.includes(u.hostname) && ASSET_EXT.test(u.pathname)) {
          urls.add(u.origin + u.pathname);
        }
      } catch { /* ignore */ }
    }
  }
  return [...urls];
}

function hostDir(hostname) {
  if (hostname === 'training.sap.com') return 't';
  if (hostname === 'cdn.training.sap.com') return 'cdn';
  return hostname.replace(/\./g, '-');
}

function localPathFor(url) {
  const u = new URL(url);
  const clean = u.pathname.replace(/^\/+/, '').replace(/\//g, '_');
  return path.join(ASSETS_DIR, hostDir(u.hostname), clean);
}

function routeFor(url) {
  const u = new URL(url);
  const clean = u.pathname.replace(/^\/+/, '').replace(/\//g, '_');
  return `${ASSETS_ROUTE}/${hostDir(u.hostname)}/${clean}`;
}

async function download(url) {
  const dest = localPathFor(url);
  if (fs.existsSync(dest)) return { url, status: 'cached' };
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) return { url, status: `http ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    return { url, status: 'ok', size: buf.length, isCss: url.endsWith('.css') };
  } catch (err) {
    return { url, status: `error ${String(err).slice(0, 80)}` };
  }
}

function rewriteFiles(files, urlMap) {
  // Longest URLs first so prefixes don't shadow longer matches.
  const entries = [...urlMap.entries()].sort((a, b) => b[0].length - a[0].length);
  for (const file of files) {
    let html = fs.readFileSync(file, 'utf8');
    let changed = false;
    for (const [remote, local] of entries) {
      if (html.includes(remote)) {
        html = html.split(remote).join(local);
        changed = true;
      }
    }
    // Root-relative asset paths that were never made absolute.
    for (const [remote, local] of entries) {
      const rel = new URL(remote).pathname;
      if (rel.startsWith('/build/') || rel.startsWith('/img/') || rel.startsWith('/cdn/') || rel.startsWith('/assets/')) {
        if (html.includes(`"${rel}"`)) {
          html = html.split(`"${rel}"`).join(`"${local}"`);
          changed = true;
        }
      }
    }
    if (changed) fs.writeFileSync(file, html, 'utf8');
  }
}

async function rewriteCssFiles() {
  // CSS may reference fonts/images via url(...) — localize those too.
  const cssFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.css')) cssFiles.push(full);
    }
  };
  if (fs.existsSync(ASSETS_DIR)) walk(ASSETS_DIR);

  const extra = new Set();
  const urlRe = /url\((['"]?)(https?:\/\/[^'")]+|\/[^'")]+)\1\)/g;
  for (const file of cssFiles) {
    const css = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = urlRe.exec(css)) !== null) {
      const raw = m[2];
      if (raw.startsWith('/captured/') || raw.includes('captured_training_assets')) continue;
      const absolute = raw.startsWith('/') ? `https://training.sap.com${raw}` : raw;
      try {
        const u = new URL(absolute);
        if (u.pathname.startsWith('/captured/')) continue;
        if (ASSET_HOSTS.includes(u.hostname) && ASSET_EXT.test(u.pathname)) {
          extra.add(u.origin + u.pathname);
        }
      } catch { /* ignore */ }
    }
  }

  const newUrls = [...extra].filter((u) => !fs.existsSync(localPathFor(u)));
  const results = [];
  if (newUrls.length > 0) {
    console.log(`Downloading ${newUrls.length} extra assets referenced from CSS...`);
    const queue = [...newUrls];
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0) {
        results.push(await download(queue.shift()));
      }
    }));
  }

  // Rewrite every referenced URL that exists on disk, not just new downloads.
  const urlMap = new Map(
    [...extra].filter((u) => fs.existsSync(localPathFor(u))).map((u) => [u, routeFor(u)])
  );
  for (const file of cssFiles) {
    let css = fs.readFileSync(file, 'utf8');
    let changed = false;
    for (const [remote, local] of urlMap) {
      if (css.includes(remote)) {
        css = css.split(remote).join(local);
        changed = true;
      }
      const rel = new URL(remote).pathname;
      // Covers url(/x), url("/x"), url(/x#iefix) etc.
      if (css.includes(rel)) {
        css = css.split(rel).join(local);
        changed = true;
      }
    }
    if (changed) fs.writeFileSync(file, css, 'utf8');
  }
  return results;
}

(async () => {
  const files = listHtmlFiles();
  console.log(`${files.length} captured pages found`);

  const urls = collectAssetUrls(files);
  console.log(`${urls.length} unique asset URLs found in pages`);

  const results = [];
  const queue = [...urls];
  let n = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length > 0) {
      const r = await download(queue.shift());
      results.push(r);
      n += 1;
      if (n % 100 === 0) console.log(`  ${n}/${urls.length} downloaded`);
    }
  }));

  const ok = results.filter((r) => r.status === 'ok' || r.status === 'cached');
  const bad = results.filter((r) => r.status !== 'ok' && r.status !== 'cached');
  console.log(`Downloaded ${ok.length}, failed ${bad.length}`);
  for (const b of bad.slice(0, 20)) console.log(`  FAIL ${b.url}: ${b.status}`);

  const urlMap = new Map(ok.map((r) => [r.url, routeFor(r.url)]));
  rewriteFiles(files, urlMap);
  console.log('Pages rewritten to local assets');

  await rewriteCssFiles();
  console.log('Done.');
})();
