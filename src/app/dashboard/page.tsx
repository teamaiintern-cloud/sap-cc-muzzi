import type { Metadata } from "next";
import DashboardLive from "@/components/dashboard/DashboardLive";
import PageContent from "@/components/PageContent";
import { getBestPage, getPageMeta } from "@/data/pages";

export const metadata: Metadata = { title: getPageMeta("dashboard")?.title ?? "SAP.com Dashboard" };

// The live sap.com dashboard (captured), filled with the signed-in user's data.
export default async function DashboardPage() {
  const page = await getBestPage("dashboard");
  return (
    <DashboardLive section="overview">
      {page ? <PageContent page={page} slug="dashboard" /> : null}
    </DashboardLive>
  );
}
