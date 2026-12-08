import { existsSync, readdirSync } from "fs";
import path from "path";
import type { Metadata } from "next";
import { notFound, redirect, RedirectType } from "next/navigation";
import AnimatedHome from "@/components/AnimatedHome";
import PageContent from "@/components/PageContent";
import { getBestPage, getPageMeta, pageKeys, slugFromSegments } from "@/data/pages";
import { regionFromPathname, stripRegionPrefix } from "@/data/regions";

type Props = {
  params: Promise<{ slug: string[] }>;
};

function nearestLearningPage(key: string): string {
  const rest = key.slice("learning".length).replace(/^\//, "");
  const base = path.join(process.cwd(), "public", "captured", "training", "pages", "learning");
  const parts = rest.split("/").filter(Boolean);
  while (parts.length) {
    const page = path.join(base, ...parts) + ".html";
    const index = path.join(base, ...parts, "index.html");
    if (existsSync(page) || existsSync(index)) return "/learning/" + parts.join("/");
    parts.pop();
  }
  return "/learning";
}

// Captured links that point at a page this clone holds under another address.
const MOVED: Record<string, string> = {
  "corporate/en/legal/impressum": "about/legal/impressum",
};
const TRAINING_PAGES = path.join(process.cwd(), "public", "captured", "training", "pages");
const isTrainingPage = (key: string) =>
  existsSync(path.join(TRAINING_PAGES, ...key.split("/")) + ".html") ||
  existsSync(path.join(TRAINING_PAGES, ...key.split("/"), "index.html"));

// The local page for a link that has no capture of its own, or null.
// Links copied with their site's host (/www.sap.cn/products/erp,
// /training.sap.com/course/...) and training links missing their /learning
// prefix land on the local copy; nothing here leaves localhost.
async function localAlternative(key: string): Promise<string | null> {
  if (MOVED[key]) return `/${MOVED[key]}`;
  const parts = key.split("/");
  const rest = parts[0].includes(".") ? parts.slice(1).join("/") : "";
  for (const candidate of rest ? [rest] : [key]) {
    if (!candidate) continue;
    if (rest && (await getBestPage(candidate))) return `/${candidate}`;
    if (isTrainingPage(candidate)) return `/${candidate}`;
    if (isTrainingPage(`learning/${candidate}`)) return `/learning/${candidate}`;
    // A course offered in another country: same course, local edition
    // (act200-...-classroom-023-de-en -> act200-...-classroom-023-g-en).
    const course = candidate.match(/^course\/(.+)-[a-z0-9]+-[a-z]{2}$/);
    if (course) {
      const dir = path.join(TRAINING_PAGES, "course");
      const match = existsSync(dir) && readdirSync(dir).find((f) => f.startsWith(`${course[1]}-`) && f.endsWith(".html"));
      if (match) return `/course/${match.slice(0, -".html".length)}`;
    }
  }
  return null;
}

// The captured body has to be in the first HTML response. A Suspense
// fallback leaves only the masthead logo on screen until the body streams in.
export const instant = false;

export function generateStaticParams() {
  return pageKeys
    .filter((key) => key !== "index")
    .map((key) => ({ slug: key.split("/") }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const key = slugFromSegments(slug);
  // Untranslated country pages show the global page (see below).
  const meta = getPageMeta(key) ?? getPageMeta(stripRegionPrefix(`/${key}`).slice(1));
  if (!meta) return { title: "Not found | SAP" };
  return {
    title: meta.title,
    description: meta.description,
  };
}

export default async function SitePageRoute({ params }: Props) {
  const { slug } = await params;
  const key = slugFromSegments(slug);
  // Captured learning pages are served by beforeFiles rewrites. A /learning
  // path that still reaches here was not captured. Stay inside the local
  // learning section, on the closest page that exists, and keep Back working.
  if (key === "learning" || key.startsWith("learning/")) {
    const next = nearestLearningPage(key);
    if (next !== `/${key}`) redirect(next, RedirectType.push);
  }
  // Country sites share the one signed-in dashboard and account apps, as on
  // sap.com (/mena/dashboard/... opens the dashboard).
  const regionRest = regionFromPathname(`/${key}`) ? stripRegionPrefix(`/${key}`) : "";
  if (/^\/(dashboard|profile|notifications|sap-for-me|shopping-cart|checkout)(\/|$)/.test(regionRest)) redirect(regionRest);
  const page = await getBestPage(key);
  if (!page) {
    // A region-prefixed page without a localized capture falls back to the
    // global capture, then to that region's homepage. This keeps the current
    // page when switching regions instead of always landing on the homepage.
    const region = regionFromPathname(`/${key}`);
    if (region) {
      const rest = stripRegionPrefix(`/${key}`);
      if (rest !== "/") {
        // Like sap.com, a page the country site hasn't translated is shown in
        // English, but the visitor stays on that country site (its header,
        // footer and language for everything around the page).
        const globalKey = rest.slice(1);
        const globalPage = await getBestPage(globalKey);
        if (globalPage) {
          return (
            <div dir="ltr" lang="en">
              <PageContent page={globalPage} slug={globalKey} />
            </div>
          );
        }
      }
      if (key !== region.href.slice(1)) redirect(region.href);
      notFound();
    }

    // Everything stays on localhost: an SAP page that isn't part of the local
    // clone (sap.com, community, training, news, jobs, ...) shows the local
    // "not part of this clone" page instead of sending the visitor to SAP.
    // SAP Community pages are cloned locally; never bounce community clicks
    // off to sap.com / community.sap.com / pages.community.sap.com. Uncloned
    // community pages 404 here instead of redirecting away.
    if (key === "community" || key.startsWith("community/") || key.startsWith("t5/")) {
      notFound();
    }
    const alternative = await localAlternative(key);
    if (alternative) redirect(alternative);
    notFound();
  }
  // Country home pages (/mena-ar, /germany, ...) share the global home's
  // template, so they get the same tab, video and flyout behaviour.
  if (page.body.includes('class="captured-body is-publish-true homepage')) {
    return (
      <AnimatedHome>
        <PageContent page={page} slug={key} />
      </AnimatedHome>
    );
  }
  return <PageContent page={page} slug={key} />;
}

