import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";

const CDN = "https://sap-careers-cdn.happydance.website/";

const TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: parts } = await params;
  const local = path.join(process.cwd(), "public", "careers-media", ...parts);
  try {
    const data = await readFile(local);
    const type = TYPES[path.extname(local).toLowerCase()] || "application/octet-stream";
    return new Response(data, {
      status: 200,
      headers: { "content-type": type, "cache-control": "public, max-age=86400" },
    });
  } catch {
    // Fall through to the CDN when a file was not saved locally.
  }
  const target = new URL(parts.map((part) => encodeURIComponent(part)).join("/"), CDN);
  target.search = request.nextUrl.search;
  const upstream = await fetch(target, {
    headers: {
      Accept: request.headers.get("accept") || "*/*",
      Referer: "https://jobs.sap.com/",
    },
    redirect: "follow",
  });
  if (!upstream.ok || !upstream.body) {
    return new Response(null, { status: upstream.status || 502 });
  }
  const headers = new Headers();
  const type = upstream.headers.get("content-type");
  if (type) headers.set("content-type", type);
  headers.set("cache-control", "public, max-age=86400");
  return new Response(upstream.body, { status: 200, headers });
}
