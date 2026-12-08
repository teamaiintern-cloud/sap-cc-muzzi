// Clone https://pages.community.sap.com/topics (hub + every topic subpage)
// into content/pages/community/topics using the CDP capturer, with bounded
// concurrency. Then ingests all captures. Does NOT localize links (see
// scripts/localize-community-links.mjs).
//
//   node scripts/clone-community-topics.mjs [concurrency] [waitMs]
//
// Needs headless CDP Chrome on port 9333.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { writePages } from "./lib/page-store.mjs";

const concurrency = Number(process.argv[2] || 4);
const waitMs = Number(process.argv[3] || 12000);
const SITE = "https://pages.community.sap.com";
const root = process.cwd();
const tmp = path.join(root, ".tmp-community-captures");
fs.mkdirSync(tmp, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- minimal CDP client -----------------------------------------------------
const target = await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => { const msg = JSON.parse(ev.data); if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result); } };
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })); };
await send("Page.enable");
await send("Runtime.enable");

async function topicSlugsOnPage(url) {
  await send("Page.navigate", { url });
  await sleep(12000);
  const expr = `[...document.querySelectorAll("a")].map(a=>a.getAttribute("href")).filter(h=>h&&h.startsWith("/topics/")).map(h=>h.split("?")[0].split("#")[0])`;
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  return r.result.value || [];
}

// --- enumerate slugs across all pagination pages ---------------------------
const slugs = new Set();
for (let page = 1; page <= 12; page++) {
  const url = page === 1 ? `${SITE}/topics` : `${SITE}/topics?page=${page}`;
  let found = [];
  try { found = await topicSlugsOnPage(url); } catch (e) { console.error("enum error", url, String(e)); }
  const before = slugs.size;
  for (const s of found) slugs.add(s);
  console.error(`page ${page}: +${slugs.size - before} (total ${slugs.size})`);
  if (page > 1 && slugs.size === before) break; // no new slugs -> past the end
}
ws.close();
await fetch(`http://127.0.0.1:9333/json/close/${target.id}`);

const list = [...slugs].sort();
console.error(`enumerated ${list.length} topic slugs`);

// --- capture each with bounded concurrency ---------------------------------
const capturer = path.join(root, "scripts", "capture-community-cdp.mjs");
const outs = [];
let i = 0;
async function worker() {
  while (i < list.length) {
    const idx = i++;
    const slugPath = list[idx]; // "/topics/xyz"
    const sub = slugPath.replace(/^\/topics\//, "");
    const slug = `community/topics/${sub}`;
    const out = path.join(tmp, `${sub.replace(/[^\w.-]/g, "_")}.json`);
    await new Promise((resolve) => {
      const p = spawn(process.execPath, [capturer, `${SITE}${slugPath}`, slug, out, String(waitMs)], { cwd: root, stdio: "inherit" });
      p.on("exit", () => resolve());
    });
    if (fs.existsSync(out)) outs.push(out);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));


// --- ingest ----------------------------------------------------------------
if (!outs.length) { console.error("no captures produced"); process.exit(1); }
await new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [path.join(root, "scripts", "ingest-community-captures.mjs"), ...outs], { cwd: root, stdio: "inherit" });
  p.on("exit", (code) => code === 0 ? resolve() : reject(new Error("ingest exit " + code)));
});
