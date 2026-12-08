import type { Metadata } from "next";
import ProfileManagement from "@/components/sapid/ProfileManagement";

export const metadata: Metadata = { title: "Profile Management" };

export default function ProfilePage() {
  return (
    <>
      {/* SAP ID's own stylesheet, only on this page (it styles html/body). */}
      <link rel="stylesheet" href="/sapid/profile.css" precedence="high" />
      <link rel="stylesheet" href="/sapid/sapid-local.css" precedence="high" />
      <ProfileManagement />
    </>
  );
}
