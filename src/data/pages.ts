import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import manifest from "../../content/manifest.json";
import { expandPageStyles } from "@/lib/page-styles";

// Page metadata lives in content/manifest.json (small, bundled).
// Page bodies live in content/pages/<slug>.html and are read on demand,
// so no route ever loads the full captured site into memory.
// Both are produced by scripts/import-pages.mjs (see scripts/lib/page-store.mjs).

export type PageMeta = {
  title: string;
  description: string;
};

export type SitePage = PageMeta & {
  body: string;
  // Files this large crash the server when they are copied into the React
  // response. The browser loads them from /api/captured-body instead.
  deferred?: boolean;
};

const DEFER_BYTES = 1_500_000;

const pageManifest: Record<string, PageMeta> = manifest;
const pagesDir = path.join(process.cwd(), "content", "pages");

export const pageKeys = Object.keys(pageManifest);

export function slugFromSegments(segments: string[]): string {
  return segments.join("/");
}

export function getPageMeta(slug: string): PageMeta | undefined {
  return Object.hasOwn(pageManifest, slug) ? pageManifest[slug] : undefined;
}

export async function getPage(slug: string): Promise<SitePage | undefined> {
  "use cache";
  cacheLife("max");

  // Only slugs listed in the manifest are read, which also rules out
  // path traversal through crafted URL segments.
  const meta = getPageMeta(slug);
  if (!meta) return undefined;

  const file = path.join(pagesDir, `${slug}.html`);
  try {
    // Shared styles are stored once (see src/lib/page-styles.ts); the size
    // limit applies to the page as served, with its styles back in place.
    const stored = expandPageStyles(await readFile(file, "utf8"));
    if (Buffer.byteLength(stored) > DEFER_BYTES) return { ...meta, body: "", deferred: true };
    const body = stored.replace("\u0000", "").replace("\uFEFF", "").replace("\u200B", "").replace("\u2060", "").replace("\u180E", "").replace("\u200C", "");
    return { ...meta, body };
  } catch {
    return undefined;
  }
}

const isLiveCapture = (page: SitePage | undefined) => !!page?.body.includes('class="captured-body');

/**
 * Some country sites exist twice: an older scrape at `/canada` and a fresh
 * live capture at `/canada/index` (the URL sap.com itself uses). Serve the
 * live capture for both URLs whenever the plain one is the older copy.
 */
export async function getBestPage(slug: string): Promise<SitePage | undefined> {
  const page = await getPage(slug);
  if (page?.deferred || slug.endsWith("/index") || isLiveCapture(page)) return page;
  const indexPage = await getPage(`${slug}/index`);
  if (isLiveCapture(indexPage)) return indexPage;
  return page ?? indexPage;
}
