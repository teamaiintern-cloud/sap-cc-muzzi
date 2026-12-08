// Pixel-diff two pages at the same viewport. Uses headless CDP Chrome (9333)
// + sharp. Usage:
//   node scripts/cdp-pixel-diff.mjs <urlA> <urlB> [width=1440] [waitMs=15000] [outDir=$TEMP/opencode]
// Captures full-page screenshots of A and B, pads to same canvas, reports
// diffPixels, totalPixels, diffRatio, dims. Also saves *-a.png/*-b.png/*-diff.png.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const sharp = require("sharp");

const [, , urlA, urlB, widthArg, waitArg, outArg] = process.argv;
const width = Number(widthArg || 1440);
const waitMs = Number(waitArg || 15000);
const outDir = outArg || path.join(process.env.TEMP || "/tmp", "opencode");
fs.mkdirSync(outDir, { recursive: true });

async function shot(url) {
  const target = await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 1; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } };
  const send = (method, params = {}) => { const i = id++; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((resolve, reject) => pending.set(i, { resolve, reject })); };
  const evaluate = async (e) => (await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true })).result?.value;
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  await new Promise((r) => setTimeout(r, waitMs));
  await evaluate(`(async()=>{const s=m=>new Promise(r=>setTimeout(r,m));for(let y=0;y<document.documentElement.scrollHeight;y+=600){window.scrollTo(0,y);await s(100);}window.scrollTo(0,0);await s(500);})()`);
  await new Promise((r) => setTimeout(r, 800));
  const sh = await evaluate("({h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth,title:document.title})");
  const s = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  const buf = Buffer.from(s.data, "base64");
  ws.close(); await fetch(`http://127.0.0.1:9333/json/close/${target.id}`);
  return { buf, ...sh };
}

const a = await shot(urlA);
const b = await shot(urlB);
const W = Math.max(a.w || width, b.w || width, width);
const H = Math.max(a.h || 1, b.h || 1);
const pad = (img) => sharp(img.buf).flatten({ background: { r: 255, g: 255, b: 255 } }).resize({ width: W, height: H, fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 }, position: "top" }).png().toBuffer();

const [pa, pb] = await Promise.all([pad(a), pad(b)]);
const rawA = await sharp(pa).raw().toBuffer();
const rawB = await sharp(pb).raw().toBuffer();
const channels = 4;
const total = W * H;
let diff = 0; const diffImg = Buffer.alloc(total * channels, 255);
const n = Math.min(rawA.length, rawB.length);
for (let i = 0; i < n; i += channels) {
  const dr = Math.abs(rawA[i] - rawB[i]); const dg = Math.abs(rawA[i + 1] - rawB[i + 1]); const db = Math.abs(rawA[i + 2] - rawB[i + 2]);
  if (dr + dg + db > 24) { diff++; diffImg[i] = 255; diffImg[i + 1] = 0; diffImg[i + 2] = 0; diffImg[i + 3] = 255; }
  else { diffImg[i] = rawA[i]; diffImg[i + 1] = rawA[i + 1]; diffImg[i + 2] = rawA[i + 2]; diffImg[i + 3] = 255; }
}

const slugA = "a", slugB = "b";
fs.writeFileSync(path.join(outDir, `pixeldiff-${slugA}.png`), pa);
fs.writeFileSync(path.join(outDir, `pixeldiff-${slugB}.png`), pb);
await sharp(diffImg, { raw: { width: W, height: H, channels } }).png().toFile(path.join(outDir, `pixeldiff-diff.png`));

console.log(JSON.stringify({
  a: { url: urlA, title: a.title, scrollW: a.w, scrollH: a.h, saved: path.join(outDir, `pixeldiff-${slugA}.png`) },
  b: { url: urlB, title: b.title, scrollW: b.w, scrollH: b.h, saved: path.join(outDir, `pixeldiff-${slugB}.png`) },
  canvas: { W, H }, diffPixels: diff, totalPixels: total, diffRatio: +(diff / total).toFixed(4),
  diffImage: path.join(outDir, `pixeldiff-diff.png`),
}, null, 2));
