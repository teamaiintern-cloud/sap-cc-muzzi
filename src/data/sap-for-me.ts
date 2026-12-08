// SAP for Me (me.sap.com): side navigation, dashboards, tabs and cards.
// "restricted" cards need an authorization the account does not have; the
// user can request it (saved per user, with a notification).

export type MeCard =
  | { kind: "restricted"; id: string; title: string; wide?: boolean }
  | { kind: "links"; id: string; title: string; links: { label: string; icon: string; href?: string }[] }
  | { kind: "fast"; id: string; title: string; text: string; icon: string; href?: string }
  | { kind: "empty"; id: string; title: string; text: string };

export type MeSection = { title?: string; cards: MeCard[] };
export type MeTab = { id: string; label: string; sections: MeSection[] };
export type MeDashboard = { slug: string; title: string; icon: string; tabs: MeTab[] };

const r = (id: string, title: string, wide = false): MeCard => ({ kind: "restricted", id, title, wide });

function simpleTabs(prefix: string, labels: string[], overview: MeSection[]): MeTab[] {
  return labels.map((label, index) => ({
    id: index === 0 ? "overview" : label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    label,
    sections:
      index === 0
        ? overview
        : [{ cards: [r(`${prefix}-${index}-a`, `${label} Overview`), r(`${prefix}-${index}-b`, `${label} Details`)] }],
  }));
}

export const ME_DASHBOARDS: MeDashboard[] = [
  {
    slug: "business-ai",
    title: "Business AI",
    icon: "ai",
    tabs: simpleTabs("bai", ["Overview", "AI Units", "Use Cases", "Learning"], [
      {
        cards: [
          r("bai-units", "AI Units Available Overview"),
          r("bai-balance", "AI Units Opening Balance"),
          r("bai-month", "AI Units Consumption by Month"),
          { kind: "links", id: "bai-rep", title: "Business AI Reporting", links: [{ label: "AI usage insights", icon: "chart" }] },
        ],
      },
    ]),
  },
  {
    slug: "finance-legal",
    title: "Finance & Legal",
    icon: "finance",
    tabs: simpleTabs(
      "fl",
      ["Overview", "Cloud", "On-Premise", "Enterprise Agreements", "Billing", "Consumption", "Business AI", "Sustainability"],
      [
        {
          cards: [
            r("fl-po", "Missing PO Numbers"),
            r("fl-invoices", "Open Invoices"),
            r("fl-balance", "Latest Balance Statements"),
            {
              kind: "links",
              id: "fl-reporting",
              title: "Finance & Legal Reporting",
              links: [{ label: "Insights into purchased solutions", icon: "chart" }],
            },
            r("fl-mcca", "Master Cloud Customer Agreement (MCCA)"),
          ],
        },
        { title: "Contacts", cards: [r("fl-contacts", "Your Finance Contacts", true)] },
        {
          title: "AI Units",
          cards: [
            r("fl-ai-overview", "AI Units Available Overview"),
            r("fl-ai-balance", "AI Units Opening Balance"),
            r("fl-ai-month", "AI Units Consumption by Month"),
          ],
        },
        {
          title: "Fast Access",
          cards: [
            {
              kind: "fast",
              id: "fl-dpa-eu",
              title: "Sign DPA Amendment for EU SCCs",
              icon: "sign",
              text: "Customers located in the EU/EEA can update the data processing agreement to incorporate the EU standard contractual clauses (SCCs).",
            },
            {
              kind: "fast",
              id: "fl-dpa-uk",
              title: "Sign DPA Amendment for UK IDTA",
              icon: "sign",
              text: "Customers located in the UK can update the data processing agreement to incorporate the UK IDTA.",
            },
            {
              kind: "fast",
              id: "fl-esg",
              title: "ESG Carbon Footprint",
              icon: "leaf",
              text: "Assess the tangible impact of ESG initiatives on our core business strategies.",
            },
          ],
        },
      ]
    ),
  },
  {
    slug: "portfolio-products",
    title: "Portfolio & Products",
    icon: "portfolio",
    tabs: simpleTabs("pp", ["Overview", "Cloud", "On-Premise", "Licenses", "Maintenance Planner"], [
      {
        cards: [
          r("pp-cloud", "Cloud Products"),
          r("pp-onprem", "On-Premise Products"),
          r("pp-keys", "License Keys"),
          { kind: "links", id: "pp-rep", title: "Portfolio Reporting", links: [{ label: "Product usage insights", icon: "chart" }] },
        ],
      },
      {
        title: "Fast Access",
        cards: [
          { kind: "fast", id: "pp-store", title: "SAP Store", icon: "cart", href: "/shopping-cart", text: "Find and buy SAP solutions and partner apps." },
          { kind: "fast", id: "pp-trials", title: "Free Trials", icon: "trial", href: "/dashboard/trials", text: "Try SAP products for free." },
        ],
      },
    ]),
  },
  {
    slug: "services-support",
    title: "Services & Support",
    icon: "support",
    tabs: simpleTabs("ss", ["Overview", "Cases", "Services", "Knowledge"], [
      {
        cards: [
          r("ss-cases", "Open Cases"),
          r("ss-services", "Service Requests"),
          r("ss-sla", "Service Level Agreements"),
          { kind: "links", id: "ss-links", title: "Support Resources", links: [{ label: "SAP Support Portal", icon: "help" }, { label: "SAP Community", icon: "people", href: "/community" }] },
        ],
      },
    ]),
  },
  {
    slug: "systems-provisioning",
    title: "Systems & Provisioning",
    icon: "systems",
    tabs: simpleTabs("sp", ["Overview", "Systems", "Provisioning", "Cloud Status"], [
      { cards: [r("sp-systems", "Systems"), r("sp-tenants", "Cloud Tenants"), r("sp-prov", "Provisioning Requests")] },
    ]),
  },
  {
    slug: "users-contacts",
    title: "Users & Contacts",
    icon: "users",
    tabs: simpleTabs("uc", ["Overview", "Users", "Contacts", "Authorizations"], [
      {
        cards: [
          r("uc-users", "User Management"),
          r("uc-contacts", "Company Contacts"),
          { kind: "links", id: "uc-me", title: "Your Account", links: [{ label: "Manage my profile", icon: "person", href: "/profile" }, { label: "Notifications", icon: "bell", href: "/notifications" }] },
        ],
      },
    ]),
  },
];

export function findDashboard(slug: string) {
  return ME_DASHBOARDS.find((dashboard) => dashboard.slug === slug);
}
