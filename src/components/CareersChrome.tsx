"use client";

import { useEffect } from "react";

const JOBS = "https://jobs.sap.com";

const MENUS: Record<string, { title: string; href: string }[]> = {
  "Job Areas": [
    { title: "Job Areas", href: `${JOBS}/en/job-areas/` },
    { title: "Accounting, Auditing and Finance", href: `${JOBS}/en/job-areas/accounting-auditing-and-finance/` },
    { title: "Administrative", href: `${JOBS}/en/job-areas/administrative/` },
    { title: "Consulting", href: `${JOBS}/en/job-areas/consulting/` },
    { title: "Design", href: `${JOBS}/en/job-areas/design/` },
    { title: "General Business", href: `${JOBS}/en/job-areas/general-business/` },
    { title: "Information Technology", href: `${JOBS}/en/job-areas/information-technology/` },
    { title: "Human Resources", href: `${JOBS}/en/job-areas/human-resources/` },
    { title: "Legal", href: `${JOBS}/en/job-areas/legal/` },
    { title: "Marketing & Communications", href: `${JOBS}/en/job-areas/marketing-communications/` },
    { title: "Product & Project Management", href: `${JOBS}/en/job-areas/product-project-management/` },
    { title: "Quality Assurance", href: `${JOBS}/en/job-areas/quality-assurance/` },
    { title: "Research", href: `${JOBS}/en/job-areas/research/` },
    { title: "Sales", href: `${JOBS}/en/job-areas/sales/` },
    { title: "Software Engineering & AI", href: `${JOBS}/en/job-areas/software-engineering-ai/` },
    { title: "SAP Subsidiaries", href: `${JOBS}/en/job-areas/sap-subsidiaries/` },
  ],
  Locations: [
    { title: "Locations", href: `${JOBS}/en/locations/` },
    { title: "Americas", href: `${JOBS}/en/locations/americas/` },
    { title: "Asia-Pacific", href: `${JOBS}/en/locations/asia-pacific/` },
    { title: "Europe", href: `${JOBS}/en/locations/europe/` },
    { title: "Middle East & Africa", href: `${JOBS}/en/locations/middle-east-africa/` },
  ],
  "Life at SAP": [{ title: "Life at SAP", href: `${JOBS}/en/life-at-sap/` }],
  "How we hire": [{ title: "How we hire", href: `${JOBS}/en/how-we-hire/` }],
};

function closeMenus() {
  document.querySelectorAll<HTMLElement>("[data-careers-menu]").forEach((menu) => menu.remove());
  document.querySelectorAll<HTMLButtonElement>("[data-slot='navigation-menu-trigger']").forEach((button) => {
    button.setAttribute("aria-expanded", "false");
  });
}

function openMenu(button: HTMLButtonElement) {
  const label = (button.textContent || "").replace(/\s+/g, " ").trim();
  const items = MENUS[label];
  if (!items) return;
  const already = button.getAttribute("aria-expanded") === "true";
  closeMenus();
  if (already) return;
  button.setAttribute("aria-expanded", "true");
  const menu = document.createElement("div");
  menu.setAttribute("data-careers-menu", "");
  menu.style.cssText =
    "position:absolute;top:100%;left:0;z-index:80;min-width:260px;margin-top:8px;padding:8px;border-radius:12px;background:#fff;box-shadow:0 12px 32px rgba(16,24,40,.16)";
  const list = document.createElement("ul");
  list.style.cssText = "margin:0;padding:0;list-style:none";
  for (const item of items) {
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.href = item.href;
    link.textContent = item.title;
    link.style.cssText = "display:block;padding:10px 12px;border-radius:8px;color:#1d2939;text-decoration:none;font-size:14px;font-weight:600";
    li.append(link);
    list.append(li);
  }
  menu.append(list);
  const host = button.parentElement;
  if (!host) return;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  host.append(menu);
}

export default function CareersChrome() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const closer = target.closest<HTMLElement>("[aria-label='Close alert']");
      if (closer) {
        closer.closest("div")?.remove();
        return;
      }
      if (target.closest("[data-careers-menu]")) return;
      const trigger = target.closest<HTMLButtonElement>("[data-slot='navigation-menu-trigger']");
      if (trigger) {
        event.preventDefault();
        openMenu(trigger);
        return;
      }
      const mobile = target.closest<HTMLButtonElement>("nav button");
      if (mobile && (mobile.textContent || "").trim() === "Menu") {
        event.preventDefault();
        const open = mobile.getAttribute("aria-expanded") === "true";
        closeMenus();
        mobile.setAttribute("aria-expanded", open ? "false" : "true");
        if (open) return;
        const panel = document.createElement("div");
        panel.setAttribute("data-careers-menu", "");
        panel.style.cssText =
          "position:fixed;right:16px;bottom:88px;z-index:80;width:min(320px,calc(100vw - 32px));padding:8px;border-radius:16px;background:#fff;box-shadow:0 12px 32px rgba(16,24,40,.16)";
        const links = [
          ["Jobs", `${JOBS}/en/jobs/`],
          ["Students and Graduates", `${JOBS}/en/students-and-graduates/`],
          ["Job Areas", `${JOBS}/en/job-areas/`],
          ["Locations", `${JOBS}/en/locations/`],
          ["Life at SAP", `${JOBS}/en/life-at-sap/`],
          ["Blog", `${JOBS}/en/blog/`],
          ["How we hire", `${JOBS}/en/how-we-hire/`],
        ];
        for (const [title, href] of links) {
          const link = document.createElement("a");
          link.href = href;
          link.textContent = title;
          link.style.cssText = "display:block;padding:12px;border-radius:8px;color:#1d2939;text-decoration:none;font-weight:600";
          panel.append(link);
        }
        document.body.append(panel);
        return;
      }
      closeMenus();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}
