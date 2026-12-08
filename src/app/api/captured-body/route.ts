import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { getPageMeta } from "@/data/pages";
import { capturedHtml } from "@/lib/captured-html";
import { expandPageStyles } from "@/lib/page-styles";

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("slug") || "";
  if (!getPageMeta(slug)) return new Response(null, { status: 404 });
  const file = path.join(process.cwd(), "content", "pages", `${slug}.html`);
  if (!file.startsWith(path.join(process.cwd(), "content", "pages"))) {
    return new Response(null, { status: 404 });
  }
  try {
    const stored = expandPageStyles(await readFile(file, "utf8"));
    const body = capturedHtml(
      stored.replace("\u0000", "").replace("\uFEFF", "").replace("\u200B", "").replace("\u2060", ""),
    );
    return new Response(body, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
