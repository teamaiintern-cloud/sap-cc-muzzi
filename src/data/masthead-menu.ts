// Masthead menus captured from the live sap.com/mena header (UDEX masthead).
// "mega" menus span the full width under the bar; "dropdown" menus open under
// their button. Links point at local clone routes where a captured page exists.

export type MenuLink = { label: string; href: string; external?: boolean };
export type MenuGroup = { label?: string; links: MenuLink[] };
export type MenuColumn = { title?: string; titleHref?: string; row?: number; groups: MenuGroup[] };
export type MastheadMenu = {
  label: string;
  layout: "mega" | "dropdown";
  title?: string;
  columns: MenuColumn[];
};

export const MASTHEAD_MENUS: MastheadMenu[] = [
  {
    "label": "Products",
    "layout": "mega",
    "columns": [
      {
        "title": "Applications",
        "groups": [
          {
            "links": [
              {
                "label": "Financial management",
                "href": "/products/financial-management"
              },
              {
                "label": "Spend management",
                "href": "/products/spend-management"
              },
              {
                "label": "Supply chain management",
                "href": "/products/scm"
              },
              {
                "label": "Human capital management",
                "href": "/products/hcm"
              },
              {
                "label": "Customer experience",
                "href": "/products/crm"
              },
              {
                "label": "Enterprise resource planning",
                "href": "/products/erp"
              }
            ]
          }
        ],
        "titleHref": "/products/business-applications"
      },
      {
        "title": "AI platform",
        "groups": [
          {
            "label": "BUILD",
            "links": [
              {
                "label": "Develop",
                "href": "/products/artificial-intelligence/joule-studio"
              },
              {
                "label": "Integrate",
                "href": "/products/technology-platform/integration-suite"
              }
            ]
          },
          {
            "label": "CONTEXTUALIZE AND REASON",
            "links": [
              {
                "label": "Data and analytics",
                "href": "/products/data-cloud"
              },
              {
                "label": "AI models",
                "href": "/products/artificial-intelligence/ai-models"
              }
            ]
          },
          {
            "label": "GOVERN",
            "links": [
              {
                "label": "AI agent governance",
                "href": "/products/artificial-intelligence/ai-agent-hub"
              },
              {
                "label": "Transformation management",
                "href": "/products/business-transformation-management"
              }
            ]
          }
        ],
        "titleHref": "/products/ai-platform"
      },
      {
        "title": "Artificial intelligence",
        "groups": [
          {
            "links": [
              {
                "label": "Joule Work",
                "href": "/products/artificial-intelligence/joule-work"
              },
              {
                "label": "Joule agents and assistants",
                "href": "/products/artificial-intelligence/ai-agents"
              }
            ]
          }
        ],
        "titleHref": "/products/artificial-intelligence"
      },
      {
        "title": "More SAP offerings",
        "groups": [
          {
            "links": [
              {
                "label": "RISE with SAP",
                "href": "/products/erp/rise"
              },
              {
                "label": "Midsize business solutions",
                "href": "/products/erp/grow"
              },
              {
                "label": "Sustainability management",
                "href": "/products/sustainability"
              },
              {
                "label": "Business network",
                "href": "/products/business-network"
              },
              {
                "label": "Mobile apps",
                "href": "/products/mobile/applications"
              },
              {
                "label": "All products A-Z",
                "href": "/products/a-z"
              }
            ]
          }
        ]
      }
    ]
  },
  {
    "label": "Industries",
    "layout": "mega",
    "columns": [
      {
        "title": "Industry AI",
        "groups": [
          {
            "links": [
              {
                "label": "Autonomous Adaptive Production",
                "href": "/industries/autonomous-adaptive-production"
              },
              {
                "label": "Autonomous Asset Management",
                "href": "/industries/autonomous-asset-management"
              },
              {
                "label": "Autonomous Commodity Management",
                "href": "/industries/autonomous-commodity-management"
              },
              {
                "label": "Autonomous Project Delivery",
                "href": "/industries/autonomous-project-delivery"
              },
              {
                "label": "Autonomous Regulated Manufacturing",
                "href": "/industries/autonomous-regulated-manufacturing"
              },
              {
                "label": "Autonomous Revenue Growth Management",
                "href": "/industries/autonomous-revenue-growth-management"
              },
              {
                "label": "Autonomous Unified Commerce",
                "href": "/industries/autonomous-unified-commerce"
              }
            ]
          }
        ],
        "titleHref": "/industries"
      },
      {
        "title": "Consumer industries",
        "groups": [
          {
            "links": [
              {
                "label": "Agribusiness",
                "href": "/industries/agribusiness"
              },
              {
                "label": "Consumer products",
                "href": "/industries/consumer-products"
              },
              {
                "label": "Life sciences",
                "href": "/industries/life-sciences"
              },
              {
                "label": "Retail",
                "href": "/industries/retail"
              },
              {
                "label": "Wholesale distribution",
                "href": "/industries/wholesale-distribution"
              }
            ]
          }
        ]
      },
      {
        "title": "Discrete manufacturing",
        "groups": [
          {
            "links": [
              {
                "label": "Aerospace and defense",
                "href": "/industries/aerospace-defense"
              },
              {
                "label": "Automotive",
                "href": "/industries/automotive"
              },
              {
                "label": "High tech",
                "href": "/industries/high-tech"
              },
              {
                "label": "Industrial manufacturing",
                "href": "/industries/industrial-manufacturing"
              }
            ]
          }
        ]
      },
      {
        "title": "Energy and natural resources",
        "groups": [
          {
            "links": [
              {
                "label": "Chemicals",
                "href": "/industries/chemicals"
              },
              {
                "label": "Mill products",
                "href": "/industries/mill-products"
              },
              {
                "label": "Mining",
                "href": "/industries/mining"
              },
              {
                "label": "Oil, gas, and energy",
                "href": "/industries/oil-gas-energy"
              },
              {
                "label": "Utilities",
                "href": "/industries/utilities"
              }
            ]
          }
        ]
      },
      {
        "title": "Services industries",
        "groups": [
          {
            "links": [
              {
                "label": "Construction and real estate",
                "href": "/industries/construction-real-estate"
              },
              {
                "label": "Media, sports, and entertainment",
                "href": "/industries/media-sports-entertainment"
              },
              {
                "label": "Professional services",
                "href": "/industries/professional-services"
              },
              {
                "label": "Telecommunications",
                "href": "/industries/telecommunications"
              },
              {
                "label": "Travel and transportation",
                "href": "/industries/travel-transportation"
              }
            ]
          }
        ],
        "row": 1
      },
      {
        "title": "Public services",
        "groups": [
          {
            "links": [
              {
                "label": "Defense and security",
                "href": "/industries/defense-security"
              },
              {
                "label": "Education and research",
                "href": "/industries/education-research"
              },
              {
                "label": "Government",
                "href": "/industries/government"
              },
              {
                "label": "Healthcare",
                "href": "/industries/healthcare"
              }
            ]
          }
        ],
        "row": 1
      },
      {
        "title": "Financial services",
        "groups": [
          {
            "links": [
              {
                "label": "Financial services",
                "href": "/industries/financial-services"
              }
            ]
          }
        ],
        "row": 1
      }
    ]
  },
  {
    "label": "Transform and Support",
    "layout": "dropdown",
    "columns": [
      {
        "title": "How to transform to cloud",
        "groups": [
          {
            "links": [
              {
                "label": "RISE with SAP for existing customers",
                "href": "/products/erp/rise"
              },
              {
                "label": "SAP GROW for new customers",
                "href": "/products/erp/grow"
              },
              {
                "label": "Sovereign solutions for highly regulated industries",
                "href": "/products/security-and-sovereignty"
              }
            ]
          }
        ]
      },
      {
        "title": "Services and support offerings",
        "groups": [
          {
            "links": [
              {
                "label": "Foundational Success Plan",
                "href": "/services-support/foundational-success-plan"
              },
              {
                "label": "Advanced Success Plan",
                "href": "/services-support/advanced-success-plan"
              },
              {
                "label": "Max Success Plan",
                "href": "/services-support/max-success-plan"
              },
              {
                "label": "Learning services",
                "href": "/services-support/education-consulting"
              },
              {
                "label": "Implementation services",
                "href": "/mena/services-support/featured-solutions"
              },
              {
                "label": "Development services",
                "href": "/mena/services-support/customer-specific-development-services"
              },
              {
                "label": "Cloud application services",
                "href": "/mena/services-support/cloud-application-services"
              }
            ]
          }
        ],
        "titleHref": "/services-support"
      },
      {
        "title": "Customer support portal",
        "groups": [
          {
            "links": [
              {
                "label": "Get support (SAP for Me login)",
                "href": "/sap-for-me"
              },
              {
                "label": "Knowledge base",
                "href": "/support/en/my-support/knowledge-base"
              },
              {
                "label": "Documentation (Help Portal)",
                "href": "/help"
              },
              {
                "label": "Software downloads",
                "href": "/support/en/my-support/software-downloads"
              },
              {
                "label": "Application lifecycle management",
                "href": "/support/en/alm"
              },
              {
                "label": "Maintenance information",
                "href": "/support/en/release-upgrade-maintenance/maintenance-information"
              },
              {
                "label": "SAP Business Network for Suppliers",
                "href": "/products/business-network/suppliers/support"
              }
            ]
          }
        ],
        "titleHref": "/support"
      }
    ]
  },
  {
    "label": "Learning",
    "layout": "dropdown",
    "columns": [
      {
        "title": "Learning overview",
        "groups": [
          {
            "links": [
              {
                "label": "SAP Learning Hub",
                "href": "/training-certification/learning-hub"
              },
              {
                "label": "SAP Learning Class",
                "href": "/content/sap-learning-class-in-person-virtual"
              },
              {
                "label": "SAP Certification",
                "href": "/training-certification/sap-certification"
              }
            ]
          }
        ],
        "titleHref": "/training-certification"
      }
    ]
  },
  {
    "label": "Community",
    "layout": "dropdown",
    "columns": [
      {
        "title": "Community overview",
        "groups": [
          {
            "links": [
              {
                "label": "Products and technology",
                "href": "/t5/products-and-technology/ct-p/products"
              },
              {
                "label": "Groups",
                "href": "/t5/groups/ct-p/groups"
              },
              {
                "label": "Developers",
                "href": "/t5/developers/ct-p/developers"
              },
              {
                "label": "Partners",
                "href": "/community/resources/partners"
              },
              {
                "label": "Events",
                "href": "/t5/events/ct-p/events"
              },
              {
                "label": "Help",
                "href": "/t5/help/faqpage"
              },
              {
                "label": "Topic pages",
                "href": "/community/topics"
              }
            ]
          }
        ],
        "titleHref": "/community"
      }
    ]
  },
  {
    "label": "Partners",
    "layout": "dropdown",
    "columns": [
      {
        "title": "Partner overview",
        "groups": [
          {
            "links": [
              {
                "label": "Find partner products and solutions",
                "href": "/partners/find-partner-solutions"
              },
              {
                "label": "Find SAP partners",
                "href": "/partners/find"
              },
              {
                "label": "Become a partner",
                "href": "/partners/partner-program"
              },
              {
                "label": "SAP Partner Awards",
                "href": "/mena/partners/partner-awards"
              }
            ]
          }
        ],
        "titleHref": "/partners"
      },
      {
        "title": "Partner login",
        "groups": [
          {
            "links": [
              {
                "label": "SAP Partner Portal",
                "href": "/partneredge.sap.com/en/welcome",
                "external": true
              },
              {
                "label": "SAP Store Partner Cockpit",
                "href": "/partnercockpit.store.sap.com",
                "external": true
              },
              {
                "label": "Solution Hub",
                "href": "/solutionhub.store.sap.com/solution-hub",
                "external": true
              }
            ]
          }
        ]
      }
    ]
  },
  {
    "label": "About",
    "layout": "dropdown",
    "columns": [
      {
        "groups": [
          {
            "links": [
              {
                "label": "Company information",
                "href": "/about/company"
              },
              {
                "label": "Careers",
                "href": "/careers"
              },
              {
                "label": "Customer stories",
                "href": "/about/customer-stories"
              },
              {
                "label": "Ethics and compliance",
                "href": "/about/ethics-and-compliance"
              },
              {
                "label": "Events",
                "href": "/events"
              },
              {
                "label": "Investor Relations",
                "href": "/investors/en"
              },
              {
                "label": "News center",
                "href": "/news"
              },
              {
                "label": "SAP Trust Center",
                "href": "/about/trust-center"
              }
            ]
          }
        ]
      }
    ]
  }
];

// Utility dropdown opened by "Explore SAP" in the live sap.com/mena masthead.
export const EXPLORE_SAP_MENU: MastheadMenu = {
  label: "Explore SAP",
  layout: "dropdown",
  title: "Explore all areas of SAP",
  columns: [
    {
      title: "Products",
      titleHref: "/products",
      groups: [
        {
          links: [
            { label: "Products", href: "/products" },
            { label: "Autonomous Enterprise", href: "/products/business-suite" },
            { label: "Artificial intelligence", href: "/products/artificial-intelligence" },
            { label: "Data and analytics", href: "/products/data-cloud" },
            { label: "Autonomous Suite", href: "/products/business-applications" },
            { label: "AI platform", href: "/products/ai-platform" },
            {
              label: "Transformation management",
              href: "/products/business-transformation-management",
            },
            { label: "Midsize business solutions", href: "/products/erp/grow" },
            { label: "Financial management", href: "/products/financial-management" },
            { label: "Spend management", href: "/products/spend-management" },
            { label: "Supply chain management", href: "/products/scm" },
            { label: "Human capital management", href: "/products/hcm" },
            { label: "Customer experience", href: "/products/crm" },
            { label: "Enterprise resource planning", href: "/products/erp" },
            { label: "Business network", href: "/products/business-network" },
            { label: "Sustainability management", href: "/products/sustainability" },
            {
              label: "SAP Store",
              href: "/mena/store",
              external: true,
            },
            {
              label: "Try SAP",
              href: "/products/try-sap",
              external: true,
            },
            { label: "View all industries", href: "/industries" },
            { label: "Partners", href: "/partners" },
            { label: "Services", href: "/services-support" },
          ],
        },
      ],
    },
    {
      title: "Learning and support",
      groups: [
        {
          links: [
            {
              label: "Learning and certification",
              href: "/learning",
              external: true,
            },
            { label: "Support", href: "/support", external: true },
            { label: "Documentation", href: "/help", external: true },
            {
              label: "Community",
              href: "/community",
            },
          ],
        },
      ],
    },
    {
      title: "About",
      groups: [
        {
          links: [
            { label: "Company information", href: "/about/company" },
            {
              label: "Careers",
              href: "/careers",
            },
            { label: "Customer stories", href: "/about/customer-stories" },
            { label: "Ethics and compliance", href: "/about/ethics-and-compliance" },
            { label: "Events", href: "/events" },
            {
              label: "Investor Relations",
              href: "/investors/en",
              external: true,
            },
            { label: "News center", href: "/news" },
            { label: "SAP Trust Center", href: "/about/trust-center" },
          ],
        },
      ],
    },
  ],
};


