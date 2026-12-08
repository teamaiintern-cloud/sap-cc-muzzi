"use client";

// "What are your interests?" — the sap.com dashboard interests dialog, with
// SAP's markup and class names (styles: user-Interests.*.css). Selections
// are saved with PUT /profile/interests.

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";

type Category = { name: string; label: "Products" | "Portfolio subcategory"; kids: string[] };

// Same categories and children as the live dialog.
const CATEGORIES: Category[] = [
  { name: "Artificial Intelligence", label: "Products", kids: ["SAP Conversational AI", "SAP Intelligent Robotic Process Automation"] },
  { name: "Business AI Platform", label: "Portfolio subcategory", kids: ["Application Development and Automation", "Integration"] },
  { name: "CX and CRM", label: "Portfolio subcategory", kids: ["Commerce", "Customer Data", "Customer Service", "Marketing", "Sales"] },
  { name: "Data and Analytics", label: "Portfolio subcategory", kids: [] },
  {
    name: "Enterprise Resource Planning",
    label: "Products",
    kids: [
      "SAP Business ByDesign",
      "SAP Business One",
      "SAP ERP",
      "RISE with SAP",
      "SAP S/4HANA",
      "SAP S/4HANA Cloud",
      "SAP S/4HANA Cloud Private Edition",
      "SAP S/4HANA Cloud Public Edition",
      "SAP S/4HANA Finance",
    ],
  },
  {
    name: "Financial Management",
    label: "Portfolio subcategory",
    kids: [
      "Accounting and Financial Close",
      "Financial Planning and Analysis",
      "Governance, Risk, and Compliance",
      "Revenue Management",
      "Travel and Expense",
      "Treasury and Working Capital Management",
    ],
  },
  { name: "Human Capital Management", label: "Portfolio subcategory", kids: ["Core HR and Payroll", "Talent Management"] },
  {
    name: "Spend Management",
    label: "Portfolio subcategory",
    kids: ["External Workforce and Services", "Invoices and Payments", "Procurement", "Sourcing and Contracts", "Supplier Management"],
  },
  {
    name: "Supply Chain Management",
    label: "Portfolio subcategory",
    kids: ["Enterprise Asset Management", "Manufacturing", "Product Lifecycle Management", "Supply Chain Logistics", "Supply Chain Planning"],
  },
];

const INDUSTRIES = [
  "Aerospace and Defense", "Automotive", "Banking", "Chemicals", "Consumer Products", "Defense and Security",
  "Education and Research", "Engineering, Construction, and Operations", "Healthcare", "High Tech", "Insurance",
  "Life Sciences", "Media", "Mill Products", "Mining", "Oil, Gas, and Energy", "Professional Services", "Public Sector",
  "Retail", "Sports and Entertainment", "Telecommunications", "Travel and Transportation", "Utilities", "Wholesale Distribution",
];
const SIZES = ["Small Businesses", "Midsize Companies", "Large Enterprise"];

/** Products are shown with the product chip on the dashboard; the rest as categories. */
export const INTEREST_GROUPS = [
  { name: "Products", options: CATEGORIES.filter((c) => c.label === "Products").flatMap((c) => c.kids) },
  { name: "Portfolio category", options: [...CATEGORIES.map((c) => c.name), ...CATEGORIES.filter((c) => c.label !== "Products").flatMap((c) => c.kids)] },
  { name: "Industries", options: INDUSTRIES },
  { name: "Company size", options: SIZES },
];

const CSS = "/captured/styles/live/user-Interests.06b371207d2ba83b0b45.css";

const Plus = () => (
  <svg className="Tag__tagIcon--hpNUe Tag__plus--vvKTf" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M2.40474 12.0001H21.4744" stroke="#085CAF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11.9401 2.40767L11.9401 21.5942" stroke="#085CAF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Check = () => (
  <svg className="Tag__tagIcon--hpNUe" height="16" viewBox="0 0 16 16" width="16" aria-hidden="true">
    <path d="m5.83 13s-.02 0-.02 0c-.24 0-.46-.12-.61-.31l-3.03-3.9c-.27-.35-.21-.85.14-1.12s.85-.21 1.12.14l2.43 3.13 6.73-7.67c.29-.33.8-.37 1.13-.07.33.29.37.8.07 1.13l-7.37 8.4c-.15.17-.37.27-.6.27z" />
  </svg>
);
const Arrow = ({ className }: { className?: string }) => (
  <svg className={className} height="16" viewBox="0 0 16 16" width="16" aria-hidden="true">
    <path d="m8 11c-.22 0-.43-.09-.58-.25l-4.2-4.4c-.31-.32-.29-.83.03-1.13.32-.31.83-.29 1.13.03l3.62 3.79 3.62-3.79c.31-.32.81-.33 1.13-.03.32.31.33.81.03 1.13l-4.2 4.4c-.15.16-.36.25-.58.25z" />
  </svg>
);

function Tag({
  name,
  on,
  level,
  onToggle,
}: {
  name: string;
  on: boolean;
  level?: "zero" | "second" | "third";
  onToggle: () => void;
}) {
  const levelClass = level === "zero" ? " Tag__zeroLevel--gSfy2" : level === "second" ? " Tag__secondLevel--zrg7d" : level === "third" ? " Tag__thirdLevel--OBl8M" : "";
  return (
    <button type="button" className={`Tag__root--zqHo3${levelClass}${on ? " Tag__active--GQNb5" : ""}`} aria-pressed={on} onClick={onToggle}>
      {on ? <Check /> : <Plus />}
      <span className="Body__root--FCOOV Body__body-xs--rC7EP Body__color--Aj694">{name}</span>
    </button>
  );
}

export function InterestsDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: string[];
  onClose: () => void;
  onSaved: (interests: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(initial);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!document.querySelector(`link[href="${CSS}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = CSS;
      document.head.appendChild(link);
    }
    document.body.classList.add("ReactModal__Body--open");
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("ReactModal__Body--open");
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const toggle = (name: string) =>
    setSelected((current) => (current.includes(name) ? current.filter((n) => n !== name) : [...current, name]));

  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? INTEREST_GROUPS.flatMap((g) => g.options).filter((o, i, all) => all.indexOf(o) === i && o.toLowerCase().includes(q)) : []),
    [q]
  );

  async function save() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ products: string[] }>("/profile/interests", { method: "PUT", body: { products: selected }, auth: true });
      // Keep the order the user chose them in (the API returns them sorted).
      onSaved(selected.filter((s) => result.products.includes(s)));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    // SAP's dialog styles are scoped to the captured page body.
    <div className="captured-body is-publish-true clone-interests-host">
    <div className="ReactModal__Overlay ReactModal__Overlay--after-open InterestsModal__overlay--swrNv clone-interests-overlay" onClick={onClose}>
      <div
        className="ReactModal__Content ReactModal__Content--after-open InterestsModal__root--NtHiZ"
        role="dialog"
        aria-modal="true"
        aria-labelledby="clone-interests-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="InterestsModal__modalContainer--AFZoD">
          <div className="InterestsModal__modalWrapper--SANoR">
            <div className="InterestsModal__leftSide--dVFis">
              <button type="button" className="InterestsModal__closeButton--RyUzh" title="Close" onClick={onClose}>
                <svg height="16" viewBox="0 0 16 16" width="16" aria-hidden="true">
                  <path d="m12.2 13c-.2 0-.41-.08-.57-.23l-3.63-3.63-3.63 3.63c-.31.31-.82.31-1.13 0s-.31-.82 0-1.13l3.63-3.63-3.63-3.63c-.31-.31-.31-.82 0-1.13s.82-.31 1.13 0l3.63 3.63 3.63-3.63c.31-.31.82-.31 1.13 0s.31.82 0 1.13l-3.63 3.63 3.63 3.63c.31.31.31.82 0 1.13-.16.16-.36.23-.57.23z" />
                </svg>
              </button>
              <div className="LeftSide__root--O0RWU">
                <div className="LeftSide__headlineContainer--L7hLf">
                  <h1 className="Headline__root--lKpRX LeftSide__headline--e74EH Headline__headline-xxxs--ix9XF Headline__medium--irDyM Headline__color--A3sZu" id="clone-interests-title">
                    What are your interests?
                  </h1>
                </div>
              </div>
            </div>
            <div className="InterestsModal__rightSide--FrFon">
              <div className="RightSide__root--fEeiz">
                <div className="clone-interests-scroll">
                  <div className="RightSide__scrollbarContent--pqbu1">
                    <div className="TagCategory__root--wqDVu">
                      <h2 className="Headline__root--lKpRX TagCategory__headline--GhXBn Headline__headline-xxs--MKrVj Headline__medium--irDyM Headline__color--A3sZu">
                        Select from the portfolio categories, subcategories or products
                      </h2>
                      <div className="SearchByTagName__root--Ib9gC">
                        <div aria-live="polite" aria-atomic="true" className="accessibility__srOnly--DVL4l">
                          {q ? `${matches.length} results found.` : ""}
                        </div>
                        <form className="SearchCommon__root--CbWtl" onSubmit={(event) => event.preventDefault()}>
                          <div className="SearchCommon__inputWrapper--iCmsE">
                            <input
                              placeholder="Search"
                              className="SearchCommon__input--eWaya"
                              type="search"
                              title="Search"
                              autoComplete="off"
                              value={query}
                              onChange={(event) => setQuery(event.target.value)}
                            />
                          </div>
                        </form>
                      </div>
                      {q ? (
                        <div className="TagList__tagList--Z3Wr2 clone-interests-results">
                          {matches.length ? (
                            matches.map((name) => <Tag key={name} name={name} on={selected.includes(name)} level="zero" onToggle={() => toggle(name)} />)
                          ) : (
                            <p className="Body__root--FCOOV Body__body-xs--rC7EP Body__color--Aj694">No results found.</p>
                          )}
                        </div>
                      ) : (
                        CATEGORIES.map((category) => {
                          const expanded = open === category.name;
                          return (
                            <div
                              key={category.name}
                              className={`CategoryItem__root--vGtdR${expanded ? " CategoryItem__border--V4b9q" : ""} CategoryItem__borderBottom--pbJBv`}
                            >
                              <div className={`CategoryItem__headline--DIXNq CategoryItem__firstLevel--DKgXp${expanded ? " CategoryItem__headlineActive--lQrVg" : ""}`}>
                                <div className="CategoryItem__tagWrapper--IAhbo">
                                  <Tag name={category.name} on={selected.includes(category.name)} onToggle={() => toggle(category.name)} />
                                </div>
                                {category.kids.length > 0 && (
                                  <button
                                    type="button"
                                    className={`CategoryItem__button--C24Lv${expanded ? " CategoryItem__active--_CQ35" : ""}`}
                                    aria-label={`${category.name} ${category.label}`}
                                    aria-expanded={expanded}
                                    onClick={() => setOpen(expanded ? null : category.name)}
                                  >
                                    <span className="Headline__root--lKpRX Headline__headline-xxxs--ix9XF Headline__medium--irDyM Headline__color--A3sZu">{category.label}</span>
                                    <span className="CategoryItem__arrowContainer--hpq2T">
                                      <Arrow />
                                    </span>
                                  </button>
                                )}
                              </div>
                              {expanded && (
                                <div className="CategoryItem__contentFirstLevel--BVxEn">
                                  {category.kids.map((kid) => (
                                    <div className="CategoryItem__root--vGtdR" key={kid}>
                                      <div className="CategoryItem__headline--DIXNq CategoryItem__headlineSecondLevel--YjCja">
                                        <div className="CategoryItem__tagWrapper--IAhbo CategoryItem__tagWrapperSecondLevel--T09sr">
                                          <Tag
                                            name={kid}
                                            on={selected.includes(kid)}
                                            level={category.label === "Products" ? "third" : "second"}
                                            onToggle={() => toggle(kid)}
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                    {!q &&
                      [
                        { title: "Industries", options: INDUSTRIES },
                        { title: "Company size", options: SIZES },
                      ].map((list) => (
                        <div className="TagList__root--JafNa" key={list.title}>
                          <div className="TagList__title--TCaV_">
                            <h2 className="Headline__root--lKpRX TagList__headline--iudkR Headline__headline-xxs--MKrVj Headline__medium--irDyM Headline__color--A3sZu">
                              {list.title}
                            </h2>
                          </div>
                          <div className="TagList__tagList--Z3Wr2">
                            {list.options.map((name) => (
                              <Tag key={name} name={name} on={selected.includes(name)} level="zero" onToggle={() => toggle(name)} />
                            ))}
                          </div>
                        </div>
                      ))}
                    <div className="RightSide__selectionsContainer--AlnHL">
                      <h2 className="Headline__root--lKpRX RightSide__selectionsHeadline--lNY4K Headline__headline-xxs--MKrVj Headline__medium--irDyM Headline__color--A3sZu">
                        Review your selections:
                      </h2>
                      <div className="RightSide__selections--JaiPa">
                        {selected.map((name) => (
                          <p key={name} className="Body__root--FCOOV SelectedTag__root--R4g3q Body__body-xs--rC7EP Body__color--Aj694">
                            {name}
                            <button type="button" className="SelectedTag__removeIcon--fWDRp" aria-label={`Clear ${name}`} onClick={() => toggle(name)}>
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M23.954 21.03l-9.184-9.095 9.092-9.174-2.832-2.807-9.09 9.179-9.176-9.088-2.81 2.81 9.186 9.105-9.095 9.184 2.81 2.81 9.112-9.192 9.18 9.1z" />
                              </svg>
                            </button>
                          </p>
                        ))}
                      </div>
                      {error && <p className="clone-interests-error" role="alert">{error}</p>}
                    </div>
                  </div>
                </div>
                <div className="RightSide__ctaWrapper--jq7aN">
                  <button type="button" className="Button__button--Dgp43 Button__s--dz2ow Button__primary--JIEDv" onClick={save} disabled={busy}>
                    <span>{busy ? "Saving…" : "Save and Continue"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}
