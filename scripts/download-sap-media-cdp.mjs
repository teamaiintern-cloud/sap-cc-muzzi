// Download ORB-prone sap.com images (e.g. /mena/services-support/media_*) using
// an in-page fetch from a real www.sap.com tab (CDP :9333), then rewrite the
// local clone's references to /saved-media/... (served from public/).
//
//   node scripts/download-sap-media-cdp.mjs
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const OUT = path.join(root, "public/saved-media");
fs.mkdirSync(OUT, { recursive: true });

// --- collect URLs from mena + mena/services-support + products/try-sap ------
const re = /https:\/\/www\.sap\.com\/[^"'\s>)]+/g;
const dirs = ["content/pages/mena/services-support", "content/pages/mena", "content/pages/products"];
const files = [];
for (const d of dirs) {
  const full = path.join(root, d);
  if (!fs.existsSync(full)) continue;
  for (const f of fs.readdirSync(full)) if (f.endsWith(".html")) files.push(path.join(full, f));
}
const urls = new Set();
for (const f of files) {
  const t = fs.readFileSync(f, "utf8");
  let m; while ((m = re.exec(t))) urls.add(m[0].replace(/&amp;/g, "&"));
}
const media = [...urls].filter((u) => /media_|\.(png|jpg|jpeg|svg|webp|gif)(\?|\/|$)/i.test(u));
console.error(`candidate media URLs: ${media.length}`);

// --- CDP --------------------------------------------------------------------
const target = await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1; const pending = new Map();
ws.onmessage = (ev) => { const msg = JSON.parse(ev.data); if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result); } };
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })); };
await send("Page.enable"); await send("Runtime.enable");
await send("Page.navigate", { url: "https://www.sap.com/mena/services-support/featured-solutions" });
await new Promise((r) => setTimeout(r, 10000));

const FETCH_EXPR = `(async (u) => { try { const r = await fetch(u, { credentials: "include" }); const b = await r.arrayBuffer(); const bytes = new Uint8Array(b); let s = ""; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return { status: r.status, ct: r.headers.get("content-type"), b64: btoa(s) }; } catch (e) { return { error: String(e) }; } })`;

let ok = 0; const savedMap = [];
for (const u of media) {
  const r = await send("Runtime.evaluate", { expression: `${FETCH_EXPR}(${JSON.stringify(u)})`, awaitPromise: true, returnByValue: true });
  const v = r.result?.value;
  if (!v || v.error || v.status !== 200 || !v.b64) { console.error("skip", v?.status || v?.error, u.slice(0, 90)); continue; }
  const bytes = Buffer.from(v.b64, "base64");
  // derive a stable local name from pathname + query essence
  let name;
  try { const pu = new URL(u); name = (pu.pathname.split("/").pop() + "_" + (pu.searchParams.get("width") || "x") + "_" + (pu.searchParams.get("format") || "o")); } catch { name = u.replace(/[^\w.-]/g, "_"); }
  name = name.replace(/[^\w.-]/g, "_");
  // extension from content-type if missing
  let ext = path.extname(name.split("_")[0]).toLowerCase();
  const ct = (v.ct || "").toLowerCase();
  if (!ext || ext.length > 5) { ext = ct.includes("webp") ? ".webp" : ct.includes("png") ? ".png" : ct.includes("svg") ? ".svg" : ct.includes("gif") ? ".gif" : ".jpg"; name += ext; }
  const file = path.join(OUT, name);
  fs.writeFileSync(file, bytes);
  savedMap.push({ orig: u, local: `/saved-media/${name}` });
  ok++;
}
ws.close(); await fetch(`http://127.0.0.1:9333/json/close/${target.id}`);
fs.writeFileSync(path.join(OUT, "_map.json"), JSON.stringify(savedMap, null, 2));
console.error(`saved ${ok}; map entries ${savedMap.length}`);

// --- rewrite references in those pages --------------------------------------
let rewrittenPages = 0;
for (const f of files) {
  let t = fs.readFileSync(f, "utf8"); const before = t;
  // sort longest first so specific variants replace before bare
  for (const { orig, local } of [...savedMap].sort((a, b) => b.orig.length - a.orig.length)) {
    t = t.split(orig).join(local);
    t = t.split(orig.replace(/&/g, "&amp;")).join(local);
  }
  if (t !== before) { fs.writeFileSync(f, t); rewrittenPages++; }
}
console.error(`rewritten pages: ${rewrittenPages}`);
