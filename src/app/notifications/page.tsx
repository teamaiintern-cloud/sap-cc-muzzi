import type { Metadata } from "next";
import NotificationCenter from "@/components/notifications/NotificationCenter";
import "../notifications.css";

export const metadata: Metadata = { title: "Notification Center" };

export default function NotificationsPage() {
  return <NotificationCenter />;
}
