import { readFileSync } from "node:fs";
import path from "node:path";

// Captured pages repeat the same <style> blocks hundreds of times (one block
// appears in 2,000+ pages). scripts/dedupe-page-styles.mjs keeps each block
// once in content/page-styles.json and leaves <!--style:HASH--> in the page.
// Expanding the marker gives back exactly the HTML that was captured.
const STYLE_MARKER = /<!--style:([0-9a-f]{16})-->/g;
const stylesFile = path.join(process.cwd(), "content", "page-styles.json");

let styles: Record<string, string> | undefined;

function loadStyles(): Record<string, string> {
  if (!styles) {
    try {
      styles = JSON.parse(readFileSync(stylesFile, "utf8")) as Record<string, string>;
    } catch {
      styles = {};
    }
  }
  return styles;
}

export function expandPageStyles(html: string): string {
  if (!html.includes("<!--style:")) return html;
  const blocks = loadStyles();
  return html.replace(STYLE_MARKER, (marker, hash: string) => blocks[hash] ?? marker);
}
