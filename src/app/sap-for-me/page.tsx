import type { Metadata } from "next";
import SapForMe from "@/components/sapforme/SapForMe";
import "../sap-for-me.css";

export const metadata: Metadata = { title: "SAP for Me" };

export default function SapForMeHome() {
  return <SapForMe section="home" />;
}
