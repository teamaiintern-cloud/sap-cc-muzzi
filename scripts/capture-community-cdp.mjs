// Capture a pages.community.sap.com / community.sap.com page from the running
// headless CDP Chrome (port 9333) into community-capture JSON for
// scripts/ingest-community-captures.mjs.
//
//   node scripts/capture-community-cdp.mjs <url> <slug> <out.json> [waitMs]
//
// Output: { slug, url, title, description, body, shadowCss, links, styles }.
// Serialized shadow roots become <template data-shadowrootmode>; shadow-root
// stylesheets are saved as shadowCss entries; same-origin document
// stylesheets are collected as `links`. Scripts are stripped.

import fs from "node:fs";
import path from "node:path";

const [, , url, slug, out, waitArg] = process.argv;
if (!url || !slug || !out) {
  console.error("usage: node scripts/capture-community-cdp.mjs <url> <slug> <out.json> [waitMs]");
  process.exit(1);
}
const waitMs = Number(waitArg || 15000);

const CAPTURE_EXPR = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
  // lazy-load images
  for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { window.scrollTo(0, y); await sleep(120); }
  window.scrollTo(0, document.documentElement.scrollHeight); await sleep(800); window.scrollTo(0, 0); await sleep(400);

  const shadowCss = {};
  const sheetNames = new Map();
  const serialize = (el, shadowCss) => {
    const roots = []; const added = [];
    const walk = (n) => { for (const c of n.querySelectorAll("*")) if (c.shadowRoot) { roots.push(c.shadowRoot); walk(c.shadowRoot); } };
    if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); }
    walk(el);
    for (const r of roots) {
      for (const sh of [...(r.adoptedStyleSheets || [])].reverse()) {
        let name = sheetNames.get(sh);
        if (!name) { let css = ""; try { css = [...sh.cssRules].map((x) => x.cssText).join("\\n"); } catch {} if (!css) continue; name = "shadow-" + fnv(css) + ".css"; sheetNames.set(sh, name); shadowCss[name] = css; }
        const l = el.ownerDocument.createElement("link"); l.rel = "stylesheet"; l.href = "/captured/styles/community/" + name; r.prepend(l); added.push(l);
      }
    }
    let html; try { html = el.getHTML({ shadowRoots: roots }); } finally { added.forEach((s) => s.remove()); }
    return html;
  };

  const root = document.querySelector("#page") || document.querySelector("main") || document.body;
  let body = serialize(root, shadowCss).replace(/<script\\b[\\s\\S]*?<\\/script>|<noscript\\b[\\s\\S]*?<\\/noscript>/gi, "");
  // shadow <link> hrefs in serialized output point at live absolute URLs; collect them too.
  const links = [...document.querySelectorAll('link[rel="stylesheet"][href]')].map((l) => l.href).filter((h) => { try { return new URL(h).origin === location.origin; } catch { return false; } });
  const styles = [...document.querySelectorAll("style")].map((s) => s.textContent).filter((t) => t && t.trim());
  return {
    url: location.href,
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.content || "",
    body, shadowCss, links, styles,
  };
})()`;

const target = await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => { const msg = JSON.parse(ev.data); if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result); } };
const send = (method, params = {}) => { const id = nextId++; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })); };

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url });
await new Promise((r) => setTimeout(r, waitMs));
const r = await send("Runtime.evaluate", { expression: CAPTURE_EXPR, awaitPromise: true, returnByValue: true });
if (r.exceptionDetails) { console.error(JSON.stringify(r.exceptionDetails, null, 2)); process.exit(2); }
const value = r.result.value || {};
const capture = { slug, ...value };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(capture, null, 2), "utf8");
console.log(`${slug}: body=${(capture.body || "").length} shadowCss=${Object.keys(capture.shadowCss || {}).length} links=${(capture.links || []).length} title=${JSON.stringify(capture.title)}`);
ws.close();
await fetch(`http://127.0.0.1:9333/json/close/${target.id}`);
