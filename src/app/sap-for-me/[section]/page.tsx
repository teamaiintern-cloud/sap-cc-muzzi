import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SapForMe from "@/components/sapforme/SapForMe";
import { ME_DASHBOARDS, findDashboard } from "@/data/sap-for-me";
import "../../sap-for-me.css";

const PAGES: Record<string, string> = {
  "my-dashboard": "My Dashboard",
  calendar: "Calendar",
  reporting: "Reporting",
  "get-assistance": "Get Assistance",
  legal: "Legal",
  status: "Status",
};

type Props = { params: Promise<{ section: string }> };

// Send the finished page. A Suspense hole shows an empty screen, then the
// SAP for Me logo, for a second or two.
export const instant = false;

export function generateStaticParams() {
  return [...Object.keys(PAGES), ...ME_DASHBOARDS.map((d) => d.slug)].map((section) => ({ section }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  const title = PAGES[section] ?? findDashboard(section)?.title;
  return { title: title ? `${title} | SAP for Me` : "SAP for Me" };
}

export default async function SapForMeSection({ params }: Props) {
  const { section } = await params;
  if (!PAGES[section] && !findDashboard(section)) notFound();
  return <SapForMe section={section} />;
}
