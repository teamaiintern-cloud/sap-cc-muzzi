import { chromium } from 'playwright-core';

// End-to-end pipeline check: starts at the homepage, walks into the training
// section, then crawls every internal link reachable from the key training
// pages and verifies each returns 200 on localhost.

const chromePath = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome';
const LOCAL = 'http://localhost:3001';

const SEED_PAGES = [
  '/',
  '/content/sap-learning-class-in-person-virtual',
  '/training-course-schedule',
  '/content/sap-training-catalog',
  '/content/3torun-request-training-schedule',
  '/content/sap-classroom-virtual-learners-choice',
  '/training-locations',
  '/index',
  '/learning/index',
  '/learning/certifications',
  '/learning/get-certified',
  '/learning/browse',
  '/learning/practice-systems',
  '/learning/live-sessions',
  '/learning/learning-journeys',
  '/learning/courses',
  '/learning/videos',
  '/learning/my-learning',
];

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  // ---- Step 1: homepage -> Learning menu -> training page (real clicks) ----
  console.log('=== Step 1: Homepage navigation ===');
  await page.goto(LOCAL + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const homeOk = (await page.title()).length > 0;
  console.log(`homepage loads: ${homeOk ? 'PASS' : 'FAIL'} (${await page.title()})`);

  const learningBtn = page.locator('button', { hasText: 'Learning' }).first();
  await learningBtn.click();
  await page.waitForTimeout(1000);
  const mlLink = page.locator('a[href="/content/sap-learning-class-in-person-virtual"]').first();
  const menuOk = await mlLink.count() > 0;
  console.log(`Learning menu shows SAP Learning Class link: ${menuOk ? 'PASS' : 'FAIL'}`);
  if (menuOk) {
    await mlLink.click();
    await page.waitForTimeout(2000);
    console.log(`lands on training page: ${page.url().includes('/content/sap-learning-class-in-person-virtual') ? 'PASS' : 'FAIL'} (${page.url()})`);
  }

  // ---- Step 2: collect every internal link from the seed training pages ----
  console.log('\n=== Step 2: Collecting internal links from training pages ===');
  const links = new Set();
  for (const seed of SEED_PAGES) {
    try {
      await page.goto(LOCAL + seed, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(600);
      const hrefs = await page.evaluate(() =>
        [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))
      );
      for (const h of hrefs) {
        if (!h || !h.startsWith('/')) continue;
        if (h.startsWith('/captured/') || h.startsWith('/_next')) continue;
        links.add(h.split('#')[0]);
      }
      console.log(`  ${seed}: ${hrefs.length} links`);
    } catch (err) {
      console.log(`  ${seed}: LOAD FAIL ${String(err).slice(0, 60)}`);
    }
  }
  console.log(`unique internal links to verify: ${links.size}`);

  // ---- Step 3: HTTP-check every collected link ----
  console.log('\n=== Step 3: Verifying all links return 200 ===');
  const broken = [];
  const redirectedToLive = [];
  let checked = 0;
  const arr = [...links];
  const check = async (path) => {
    try {
      const res = await fetch(LOCAL + path, { redirect: 'manual' });
      const status = res.status;
      if (status === 200) return;
      if (status === 301 || status === 302 || status === 307 || status === 308) {
        const loc = res.headers.get('location') || '';
        if (loc.startsWith('http') && !loc.includes('localhost')) {
          redirectedToLive.push(`${path} -> ${loc.slice(0, 80)}`);
        }
        return; // local redirects are fine
      }
      broken.push(`${path} [${status}]`);
    } catch (err) {
      broken.push(`${path} [fetch error]`);
    } finally {
      checked++;
      if (checked % 200 === 0) console.log(`  checked ${checked}/${arr.length}...`);
    }
  };
  const queue = [...arr];
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (queue.length) await check(queue.shift());
  }));

  console.log(`\nchecked ${checked} links`);
  console.log(`broken (4xx/5xx): ${broken.length}`);
  for (const b of broken.slice(0, 40)) console.log('  BROKEN:', b);
  console.log(`redirect to live site (uncaptured, by design): ${redirectedToLive.length}`);
  for (const r of redirectedToLive.slice(0, 15)) console.log('  LIVE:', r);

  await browser.close();
  console.log('\n=== DONE ===');
})();
