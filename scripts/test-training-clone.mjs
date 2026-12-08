import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

// Comprehensive verification of the local training-site clone:
// 1. Samples captured pages across every category and loads them locally,
//    recording HTTP status, failed asset requests, header/footer presence.
// 2. Compares <title> local vs live for a subset.
// 3. Exercises the main navigation flows (CTA clicks).

const chromePath = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome';
const LOCAL = 'http://localhost:3001';
const PAGES_DIR = path.resolve(process.cwd(), 'public/captured/training/pages');

function samplePages() {
  const all = [];
  const walk = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name), `${prefix}${e.name}/`);
      else if (e.name.endsWith('.html')) all.push(prefix + e.name.replace(/\.html$/i, ''));
    }
  };
  walk(PAGES_DIR, '');
  const byCat = {};
  for (const s of all) {
    const cat = s.startsWith('course/') ? 'course'
      : s.startsWith('training-locations/') ? 'training-locations'
      : s.startsWith('trainingpath/') ? 'trainingpath'
      : s.startsWith('learning/') ? 'learning'
      : s.startsWith('content/') ? 'content'
      : s.startsWith('help-center/') ? 'help-center'
      : 'root';
    (byCat[cat] ||= []).push(s);
  }
  const sample = [];
  for (const [cat, slugs] of Object.entries(byCat)) {
    // Skip known-404 captures: sample from pages with real content.
    const real = slugs.filter((s) => {
      const html = fs.readFileSync(path.join(PAGES_DIR, `${s}.html`), 'utf8');
      return !html.includes('SAP - Error (404) Page Not Found');
    });
    const step = Math.max(1, Math.floor(real.length / 8));
    for (let i = 0; i < real.length && sample.filter((x) => x.cat === cat).length < 8; i += step) {
      sample.push({ cat, slug: real[i] });
    }
  }
  return { sample, counts: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, v.length])) };
}

(async () => {
  const { sample, counts } = samplePages();
  console.log('Captured pages by category:', JSON.stringify(counts));
  console.log(`Testing ${sample.length} sampled pages...\n`);

  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  let pass = 0, warn = 0, fail = 0;
  const problems = [];

  for (const { cat, slug } of sample) {
    const failedAssets = [];
    const onResponse = (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) failedAssets.push(`${r.status()} ${r.url().slice(0, 110)}`); };
    page.on('response', onResponse);
    try {
      const res = await page.goto(`${LOCAL}/${slug}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1200);
      const status = res?.status() ?? 0;
      const title = await page.title();
      const hasHeader = await page.evaluate(() => !!document.querySelector('header, .page-header, ds-contextual-navigation, [class*=header]'));
      const bodyText = await page.evaluate(() => document.body.innerText.length);
      const is404 = title.includes('404');
      const issues = [];
      if (status !== 200) issues.push(`HTTP ${status}`);
      if (is404) issues.push('renders 404 page');
      if (!hasHeader) issues.push('no header');
      if (bodyText < 200) issues.push('near-empty body');
      const assetFails = failedAssets.length;
      if (issues.length) { fail++; problems.push(`${slug}: ${issues.join(', ')}`); }
      else if (assetFails > 0) { warn++; problems.push(`${slug}: OK but ${assetFails} failed asset(s), e.g. ${failedAssets[0]}`); }
      else pass++;
      console.log(`${issues.length ? 'FAIL' : assetFails ? 'WARN' : 'PASS'} [${cat}] /${slug} (${title.slice(0, 50)})${assetFails ? ` — ${assetFails} asset fails` : ''}`);
    } catch (err) {
      fail++;
      problems.push(`${slug}: ${String(err).slice(0, 100)}`);
      console.log(`FAIL [${cat}] /${slug}: ${String(err).slice(0, 80)}`);
    }
    page.off('response', onResponse);
  }

  // Title parity check local vs live for a few key pages.
  console.log('\n--- Title parity (local vs live) ---');
  const parityPages = [
    'content/sap-learning-class-in-person-virtual',
    'training-course-schedule',
    'course/s4h00-sap-s-4hana-overview-remoteclassroom-064-be-en',
    'instructor-led-training',
    'help-center/faq',
  ];
  for (const slug of parityPages) {
    try {
      await page.goto(`${LOCAL}/${slug}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const localTitle = await page.title();
      await page.goto(`https://training.sap.com/${slug}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(2000);
      const liveTitle = await page.title();
      const match = localTitle === liveTitle;
      console.log(`${match ? 'MATCH' : 'DIFF '} /${slug}\n  local: ${localTitle}\n  live:  ${liveTitle}`);
    } catch (err) {
      console.log(`ERROR /${slug}: ${String(err).slice(0, 80)}`);
    }
  }

  // Navigation flow test: main page CTAs.
  console.log('\n--- Navigation flows ---');
  const flows = [
    ['content/sap-learning-class-in-person-virtual', 'Browse our catalog', '/content/sap-training-catalog'],
    ['content/sap-learning-class-in-person-virtual', 'Find out more', '/content/3torun-request-training-schedule'],
    ['content/sap-learning-class-in-person-virtual', 'Choose now', '/content/sap-classroom-virtual-learners-choice'],
  ];
  for (const [from, linkText, expected] of flows) {
    try {
      await page.goto(`${LOCAL}/${from}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1000);
      await page.locator(`text="${linkText}"`).first().click();
      await page.waitForTimeout(1500);
      const url = page.url();
      const ok = url.includes(expected);
      console.log(`${ok ? 'PASS' : 'FAIL'} "${linkText}" -> ${url.replace(LOCAL, '')}`);
    } catch (err) {
      console.log(`FAIL "${linkText}": ${String(err).slice(0, 80)}`);
    }
  }

  await browser.close();
  console.log(`\n=== RESULT: ${pass} pass, ${warn} warn, ${fail} fail of ${sample.length} sampled ===`);
  if (problems.length) {
    console.log('Problems:');
    for (const p of problems.slice(0, 30)) console.log(' -', p);
  }
})();
