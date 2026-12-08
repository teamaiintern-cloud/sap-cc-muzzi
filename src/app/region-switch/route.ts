import { NextResponse, type NextRequest } from "next/server";
import { getPageMeta } from "@/data/pages";

// Country/region selector target. sap.com sends you to the same page in the
// chosen country; this clone only has some pages per country, so:
//   - the localized page if it was captured,
//   - otherwise that country's home page (every selector country has one).
// Always a local redirect, so choosing a country never leaves the clone.
//   /region-switch?to=/germany/products/hcm&home=/germany
function safePath(value: string | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function pageExists(path: string): boolean {
  const key = path.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, "") || "index";
  return !!getPageMeta(key) || !!getPageMeta(`${key}/index`);
}

export function GET(request: NextRequest) {
  const to = safePath(request.nextUrl.searchParams.get("to"));
  const home = safePath(request.nextUrl.searchParams.get("home")) ?? "/";
  const target = to && pageExists(to) ? to : home;
  return NextResponse.redirect(new URL(target, request.url));
}
