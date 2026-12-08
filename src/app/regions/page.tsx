import type { Metadata } from "next";
import RegionsPageContent from "@/components/RegionsPageContent";

export const metadata: Metadata = {
  title: "Choose your country or region | SAP",
  description:
    "Select your SAP country or regional site.",
};

export default function RegionsPage() {
  return <RegionsPageContent />;
}
