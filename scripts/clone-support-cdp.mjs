// Clone a support.sap.com / help.sap.com page with FULL fidelity into the
// local page store: full-document capture + complete asset mirror.
//
//   node scripts/clone-support-cdp.mjs <url> <slug> [waitMs]
//
// Re-runnable; additive only; never touches other pages. Static replica:
// scripts stripped, shadowrootmode -> data-shadowrootmode, all CSS/font/
// image/media references rewritten to local /mirror/<host>/<path>.
// Single-pass rewriting (no re-scanning already-rewritten output).

import fs from "node:fs";
import path from "node:path";
import { writePages } from "./lib/page-store.mjs";

const [, , url, slug, waitArg] = process.argv;
if (!url || !slug) { console.error("usage: node scripts/clone-support-cdp.mjs <url> <slug> [waitMs]"); process.exit(1); }
const waitMs = Number(waitArg || 20000);
const root = process.cwd();
const pageUrl = new URL(url);
const pageHost = pageUrl.host;
const slugPrefix = `/${slug.split("/")[0]}`;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const ASSET_EXT = /\.(css|js|mjs|woff2?|ttf|otf|eot|png|jpe?g|gif|svg|webp|avif|ico|mp4|webm|mov|m4v|vtt|json)(\?|#|$)/i;
const STYLE_EXT = /\.css(\?|$)/i;
const SKIP = /^(data:|blob:|about:|mailto:|tel:|javascript:|#)/i;

// ---------- CDP ----------
const target = await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } };
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })); };
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;

await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url });
await new Promise((r) => setTimeout(r, waitMs));
await evaluate(`(async()=>{const s=m=>new Promise(r=>setTimeout(r,m));for(let y=0;y<document.documentElement.scrollHeight;y+=600){window.scrollTo(0,y);await s(120);}window.scrollTo(0,document.documentElement.scrollHeight);await s(800);window.scrollTo(0,0);await s(400);})()`);
await new Promise((r) => setTimeout(r, 1500));

const CAPTURE = `(() => {
  const roots=[];const walk=n=>{for(const c of n.querySelectorAll('*')){if(c.shadowRoot){roots.push(c.shadowRoot);walk(c.shadowRoot);}}};
  walk(document);
  // UDEX etc. inject shadow CSS via adoptedStyleSheets (constructable sheets);
  // serialize those rules into inline <style> so the static replica keeps them.
  const added=[];
  const pull=(r)=>{for(const sh of [...(r.adoptedStyleSheets||[])].reverse()){let css='';try{css=[...sh.cssRules].map(x=>x.cssText).join('\\n');}catch{}if(!css)continue;const st=document.createElement('style');st.textContent=css;r.prepend(st);added.push(st);}};
  for(const r of roots)pull(r);
  try{pull(document);}catch{}
  let html;try{html=document.documentElement.getHTML({shadowRoots:roots});}catch(e){html=document.documentElement.outerHTML;}
  for(const s of added)s.remove();
  const abs=(u)=>{try{return new URL(u,location.href).href;}catch{return null;}};
  const assets=new Set();const add=(u)=>{const a=abs(u);if(a&&/^https?:/i.test(a))assets.add(a);};
  for(const e of performance.getEntriesByType('resource')) add(e.name);
  for(const l of document.querySelectorAll('link[href]')) add(l.getAttribute('href'));
  for(const s of document.querySelectorAll('script[src]')) add(s.getAttribute('src'));
  for(const i of document.querySelectorAll('img[src],img[srcset],source[src],source[srcset],input[src],video[src],video[poster],audio[src],track[src],embed[src],object[data]')){
    for(const attr of ['src','poster','data']) if(i.getAttribute(attr)) add(i.getAttribute(attr));
    const ss=i.getAttribute('srcset'); if(ss) for(const part of ss.split(',')) add(part.trim().split(/\\s+/)[0]);
  }
  for(const sh of document.querySelectorAll('[style]')){const st=sh.getAttribute('style')||'';for(const m of st.matchAll(/url\\((['\"]?)([^'\")]+)\\1\\)/g))add(m[2]);}
  const sheetLinks=[...document.styleSheets].map(s=>s.href).filter(Boolean);
  return {html,title:document.title,description:document.querySelector('meta[name=\"description\"]')?.content||'',htmlClass:document.documentElement.getAttribute('class')||'',bodyClass:document.body.getAttribute('class')||'',assets:[...assets],sheetLinks};
})()`;

const cap = await evaluate(CAPTURE);
if (!cap) { console.error("capture failed"); process.exit(2); }

// ---------- mirror ----------
const mirrorRoot = path.join(root, "public", "mirror");
const downloaded = new Map(); // abs -> local|null
const failures = [];

function localFor(u) {
  const p = new URL(u);
  let pth = decodeURIComponent(p.pathname).replace(/\\/g, "/");
  if (pth.endsWith("/")) pth += "index";
  pth = pth.replace(/[^a-zA-Z0-9._/-]/g, "_").replace(/\.{2,}/g, ".");
  let name = `/mirror/${p.host}${pth}`;
  if (p.search) name += `__${Buffer.from(p.search).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
  return name;
}
const outFor = (local) => path.join(root, "public", local.replace(/^\//, ""));
const resolveRef = (ref, base) => { try { return new URL(ref, base).href; } catch { return null; } };

async function download(u) {
  if (downloaded.has(u)) return downloaded.get(u);
  if (u.includes("/mirror/")) { downloaded.set(u, null); return null; }
  const local = localFor(u); const out = outFor(local); let ok = false;
  try {
    const r = await fetch(u, { headers: { "User-Agent": UA, Referer: pageUrl.origin + "/", Accept: "*/*" }, redirect: "follow" });
    if (r.ok) { const buf = Buffer.from(await r.arrayBuffer()); if (buf.length) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf); ok = true; } } else failures.push(`${r.status} ${u}`);
  } catch (e) { failures.push(`ERR ${u}`); }
  if (!ok) { try { const b64 = await evaluate(`(async()=>{try{const r=await fetch(${JSON.stringify(u)});if(!r.ok)return null;const b=await r.arrayBuffer();if(!b.byteLength)return null;const a=new Uint8Array(b);let s='';for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s);}catch(e){return null;}})()`); if (b64) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, Buffer.from(b64, "base64")); ok = true; } } catch {} }
  const v = ok ? local : null; downloaded.set(u, v); return v;
}

function collectCssRefs(css) { return [...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map((m) => m[2]); }

// Build asset list from in-page harvest, download non-CSS, then CSS.
const seed = new Set([...(cap.assets || []), ...(cap.sheetLinks || [])]);
const cssSeeds = [];
for (const a of seed) { let u; try { u = new URL(a); } catch { continue; } if (SKIP.test(a)) continue; if (!ASSET_EXT.test(u.href) && !ASSET_EXT.test(u.pathname)) continue; if (STYLE_EXT.test(u.pathname)) cssSeeds.push(u.href); }
// download everything seeded
for (const a of seed) { let u; try { u = new URL(a); } catch { continue; } if (SKIP.test(a)) continue; if (!ASSET_EXT.test(u.href) && !ASSET_EXT.test(u.pathname)) continue; await download(u.href); }

// scan inline styles + shadow styles in html for url() assets
for (const ref of collectCssRefs(cap.html)) { if (SKIP.test(ref) || /^(data:|#)/i.test(ref)) continue; const abs = resolveRef(ref, pageUrl.href); if (abs && ASSET_EXT.test(abs)) await download(abs); }

// process CSS files: rewrite internal url() + @import, save back
async function processCss(local) {
  const file = outFor(local); if (!fs.existsSync(file)) return; let css; try { css = fs.readFileSync(file, "utf8"); } catch { return; }
  const origCssUrl = [...downloaded.entries()].find(([, v]) => v === local)?.[0] || (pageUrl.origin + local);
  let out = css;
  // url()
  for (const ref of collectCssRefs(css)) {
    if (SKIP.test(ref) || /^(data:|#)/i.test(ref)) continue; if (ref.startsWith("/mirror/")) continue; const abs = resolveRef(ref, origCssUrl); if (!abs) continue; if (abs.includes("/mirror/")) continue;
    const loc = await download(abs); if (loc) out = out.split(ref).join(loc);
  }
  // @import
  for (const m of [...css.matchAll(/@import\s+(?:url\()?\s*['"]([^'")]+)['"]\s*\)?/g)]) {
    const abs = resolveRef(m[1], origCssUrl); if (!abs) continue; const loc = await download(abs); if (loc) { await processCss(loc); out = out.replace(m[1], loc); }
  }
  if (out !== css) fs.writeFileSync(file, out, "utf8");
}
// CSS discovered inside CSS needs a second download sweep; then rewrite.
for (const local of [...downloaded.values()].filter(Boolean)) if (local.endsWith(".css")) await processCss(local);
for (const local of [...downloaded.values()].filter(Boolean)) if (local.endsWith(".css")) await processCss(local); // catch nested refs added in pass 1

// ---------- HTML rewriting ----------
let html = cap.html;
html = html.replace(/<template\b([^>]*?)\sshadowrootmode=/g, "<template$1 data-shadowrootmode=");
html = html.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "");

const assetLocal = (ref, base) => { const abs = resolveRef(ref, base); if (!abs) return null; return downloaded.get(abs) || null; };

// rewrite src/srcset/poster/data + inline style on any element
html = html.replace(/\s(src|srcset|poster|data-src|data-background|data-original|data)\s*=\s*(["'])(.*?)\2/gi, (whole, attr, q, val) => {
  if (attr.toLowerCase() === "data" && !/\.(png|jpe?g|gif|svg|webp|mp4|webm|css|js|woff2?)(\?|#|$)/i.test(val)) return whole;
  if (attr.toLowerCase() === "srcset") {
    const parts = val.split(",").map((p) => { const seg = p.trim().split(/\s+/); const loc = assetLocal(seg[0], pageUrl.href); return loc ? `${loc}${seg[1] ? " " + seg[1] : ""}` : p.trim(); });
    return ` ${attr}=${q}${parts.join(", ")}${q}`;
  }
  const loc = assetLocal(val, pageUrl.href); return loc ? ` ${attr}=${q}${loc}${q}` : whole;
});
// inline style url()
html = html.replace(/style\s*=\s*(["'])([\s\S]*?)\1/gi, (whole, q, st) => {
  const s = st.replace(/url\((['"]?)([^'")]+)\1\)/g, (w, quote, ref) => { const loc = assetLocal(ref, pageUrl.href); return loc ? `url(${quote}${loc}${quote})` : w; });
  return `style=${q}${s}${q}`;
});
// stylesheet <link href> + any link href that resolves to a downloaded asset (not <a>)
html = html.replace(/<link\b([^>]*?)\shref\s*=\s*(["'])(.*?)\2([^>]*?)>/gi, (whole, pre, q, href, post) => {
  const loc = assetLocal(href, pageUrl.href); return loc ? `<link${pre} href=${q}${loc}${q}${post}>` : whole;
});
// generic url(...) rewriting everywhere (incl. inside <style> blocks in shadow DOM)
html = html.replace(/url\((['"]?)([^'")]+)\1\)/g, (w, q, ref) => { const loc = assetLocal(ref, pageUrl.href); return loc ? `url(${q}${loc}${q})` : w; });
// UDEX reveals header/logo via runtime JS we strip; force visible in static replica.
html = html.replace(/(<udex-masthead-shell\b[^>]*>\s*<template data-shadowrootmode="open">)([\s\S]*?)(<\/template>)/gi, (w, pre, inner, post) => pre + inner + "<style>:host,:host *{visibility:visible!important;}</style>" + post);
// <a href> page-link localization (same host -> /<slugPrefix>...), skip assets + already-mirrored
html = html.replace(/(<a\b[^>]*?\shref\s*=\s*)(["'])(.*?)\2/gi, (whole, pre, q, href) => {
  if (!href || SKIP.test(href)) return whole; if (!/^https?:\/\//i.test(href)) return whole; let u; try { u = new URL(href); } catch { return whole; }
  if (u.host !== pageHost) return whole; if (href.startsWith("/mirror/")) return whole; if (ASSET_EXT.test(u.pathname)) return whole;
  const p = u.pathname.replace(/\.html?$/i, "").replace(/\/$/, ""); const target = (!p || p === "/") ? `/${slugPrefix.replace(/^\//, "")}` : `${slugPrefix}${p}`;
  return `${pre}${q}${target}${u.search}${u.hash}${q}`;
});

// ---------- split head/body for standalone ----------
const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
let head = headMatch ? headMatch[1] : ""; let body = bodyMatch ? bodyMatch[1] : html;
const headKeep = [...head.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)].map((m) => m[0]).join("\n");
const headStyles = [...head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]).join("\n");
const bodyLinks = [...body.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)].map((m) => m[0]).join("\n");
body = body.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, "");

const pageBody =
  `${headKeep}\n${headStyles}\n${bodyLinks}\n` +
  `<div data-captured-support data-html-class="${(cap.htmlClass || "").replace(/"/g, "&quot;")}" data-body-class="${(cap.bodyClass || "").replace(/"/g, "&quot;")}">${body}\n</div>`;

const page = { title: cap.title || slug, description: cap.description || "", body: pageBody };
const manifest = writePages({ [slug]: page });
console.log(`cloned ${slug}: title=${JSON.stringify(page.title)}`);
console.log(`mirrored ok=${[...downloaded.values()].filter(Boolean).length} failed=${failures.length} total=${downloaded.size} mirrorRoot=${mirrorRoot}`);
if (failures.length) console.log("FAILED ASSETS (first 40):\n" + [...new Set(failures)].slice(0, 40).join("\n"));
console.log(`content/pages/${slug}.html; manifest keys=${Object.keys(manifest).length}`);

ws.close(); await fetch(`http://127.0.0.1:9333/json/close/${target.id}`);







