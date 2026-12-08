import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import DashboardLive from "@/components/dashboard/DashboardLive";
import PageContent from "@/components/PageContent";
import { getBestPage, getPageMeta } from "@/data/pages";

// Same sub-pages as sap.com/dashboard/<section>.html.
const SECTIONS = [
  "what-is-new",
  "marketing-preferences",
  "learnings",
  "trials",
  "events",
  "demos",
  "newsletters",
  "recently-viewed",
  "saved-items",
  "recommendations",
  "newsletters-group",
] as const;

// /dashboard/newsletters-group?category=<name> (one capture per category).
const NEWSLETTER_GROUPS = ["General", "Products", "Learning", "Services-and-Support", "Industries", "MyNewsletters"];

type Props = { params: Promise<{ section: string }>; searchParams: Promise<{ category?: string }> };

export function generateStaticParams() {
  return SECTIONS.map((section) => ({ section }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: getPageMeta(`dashboard/${section}`)?.title ?? "SAP.com Dashboard" };
}

export default function DashboardSectionPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={null}>
      <Section params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Section({ params, searchParams }: Props) {
  const { section } = await params;
  if (!(SECTIONS as readonly string[]).includes(section)) notFound();
  let key = `dashboard/${section}`;
  if (section === "newsletters-group") {
    const { category } = await searchParams;
    const group = NEWSLETTER_GROUPS.find((g) => g.toLowerCase() === (category ?? "General").toLowerCase()) ?? "General";
    key = `dashboard/newsletters-group/${group.toLowerCase()}`;
  }
  const page = await getBestPage(key);
  if (!page) notFound();
  return (
    <DashboardLive section={section}>
      <PageContent page={page} slug={key} />
    </DashboardLive>
  );
}
