"use client";

// SAP for Me (me.sap.com) in the Horizon dark theme: shell bar, side
// navigation, dashboards with tabs and cards. Per-user state (requested
// authorizations, cards on My Dashboard, hidden cards) is saved in
// dashboard_state.sapForMe; authorization requests also create a notification.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/components/AuthProvider";
import { api } from "@/lib/api";
import { formatDate, notifyChange, useApi } from "@/lib/use-api";
import { ME_DASHBOARDS, findDashboard, type MeCard, type MeSection } from "@/data/sap-for-me";

type MeState = { requested?: Record<string, string>; pinned?: string[]; hidden?: string[] };

// ---------------------------------------------------------------------------
// Icons (24px line icons in the SAP Horizon style)
// ---------------------------------------------------------------------------
const PATHS: Record<string, string> = {
  menu: "M3 6h18M3 12h18M3 18h18",
  home: "M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  dashboard: "M3 4h18v12H3zM8 20h8M12 16v4M7 12l3-3 2 2 4-4",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  reporting: "M5 20V12M10 20V8M15 20v-6M20 20V5",
  ai: "M4 6h7M4 12h5M4 18h7M15 4l1.5 3.5L20 9l-3.5 1.5L15 14l-1.5-3.5L10 9l3.5-1.5z",
  finance: "M4 20V10M9 20V6M3 20h9M17 6v14M14.5 9.5c0-1.4 1.1-2 2.5-2s2.5.8 2.5 1.8c0 2.4-5 1.3-5 3.8 0 1.1 1.1 1.9 2.5 1.9s2.5-.6 2.5-2",
  portfolio: "M12 3 4 7.5v9L12 21l8-4.5v-9zM12 12 4 7.5M12 12l8-4.5M12 12v9",
  support: "M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM15 16h5M17.5 13.5v5",
  systems: "M4 6h16M4 12h10M4 18h16M18 10l2 2-2 2",
  users: "M4 4h16v16H4zM9 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7.5 17c.6-2 2-3 3.5-3s2.9 1 3.5 3",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01",
  legal: "M3 20h18M5 20V10M9.5 20V10M14.5 20V10M19 20V10M3 10l9-6 9 6z",
  status: "M6 4h12v17H6zM9 3h6v3H9zM9 13l2 2 4-4",
  bell: "M6 17V11a6 6 0 1 1 12 0v6l2 2H4zM10 21h4",
  chat: "M4 5h16v11H9l-5 4zM15 9h.01M9 9h.01",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6",
  chevron: "M9 6l6 6-6 6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  chart: "M5 20v-6M10 20V9M15 20v-4M20 20V6",
  sign: "M14 4l6 6-9 9H5v-6zM12 6l6 6",
  leaf: "M5 19c0-8 6-14 15-14 0 9-6 15-14 15M5 19l7-7",
  cart: "M3 4h2l2.5 11h11L21 7H7M9 20h.01M18 20h.01",
  trial: "M12 3v18M5 8h14M7 14h10",
  people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM15 11a3 3 0 1 0 0-6M3 20c.8-3 3-4.5 6-4.5s5.2 1.5 6 4.5M15 15.5c2.6 0 4.6 1.4 5.5 4.5",
  close: "M6 6l12 12M18 6 6 18",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg className="sfm-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.dashboard} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LockedIllustration() {
  return (
    <svg className="sfm-locked" viewBox="0 0 128 128" width="128" height="128" aria-hidden="true">
      <circle cx="64" cy="64" r="62" fill="#12171c" />
      <path d="M38 22v8M34 26h8M86 104v6M83 107h6" stroke="#3b4c5c" strokeWidth="2" />
      <rect x="70" y="16" width="18" height="16" rx="3" fill="#3f5164" />
      <path d="M73 16v-4a6 6 0 0 1 12 0v4" fill="none" stroke="#3f5164" strokeWidth="3" />
      <rect x="27" y="36" width="72" height="50" rx="3" fill="#d5dadd" stroke="#1b2a3a" strokeWidth="2" />
      <rect x="22" y="86" width="82" height="5" rx="2" fill="#5d6f81" />
      <circle cx="63" cy="48" r="5" fill="#a93e7d" />
      <path d="M56 60h14M49 66h28M49 72h28" stroke="#1b2a3a" strokeWidth="3" strokeLinecap="round" />
      <circle cx="31" cy="90" r="14" fill="#ef4f82" />
      <path d="M26 85l10 10M36 85 26 95" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
function useMeState() {
  const { profile } = useAuth();
  const [state, setState] = useState<MeState>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!profile) return;
    api<{ sapForMe?: MeState }>("/me/state", { auth: true })
      .then((data) => setState(data.sapForMe ?? {}))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [profile]);

  const save = useCallback(async (next: MeState) => {
    setState(next);
    await api("/me/state", { method: "PATCH", body: { data: { sapForMe: next } }, auth: true });
  }, []);

  return { state, save, loaded };
}

type Ctx = ReturnType<typeof useMeState> & { flash: (text: string) => void };

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------
function CardMenu({ card, ctx }: { card: MeCard; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const pinned = (ctx.state.pinned ?? []).includes(card.id);

  async function act(kind: "pin" | "hide") {
    setOpen(false);
    const s = ctx.state;
    if (kind === "pin") {
      const list = pinned ? (s.pinned ?? []).filter((id) => id !== card.id) : [...(s.pinned ?? []), card.id];
      await ctx.save({ ...s, pinned: list });
      ctx.flash(pinned ? `"${card.title}" removed from My Dashboard.` : `"${card.title}" added to My Dashboard.`);
    } else {
      await ctx.save({ ...s, hidden: [...new Set([...(s.hidden ?? []), card.id])] });
      ctx.flash(`"${card.title}" is hidden. You can restore hidden cards at the bottom of the page.`);
    }
  }

  return (
    <div className="sfm-card-menu">
      <button type="button" className="sfm-more" aria-label={`More options for ${card.title}`} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" size={20} />
      </button>
      {open && (
        <div className="sfm-popover" role="menu">
          <button type="button" role="menuitem" onClick={() => act("pin")}>
            {pinned ? "Remove from My Dashboard" : "Add to My Dashboard"}
          </button>
          <button type="button" role="menuitem" onClick={() => act("hide")}>
            Hide Card
          </button>
        </div>
      )}
    </div>
  );
}

function Card({ card, ctx }: { card: MeCard; ctx: Ctx }) {
  const requested = ctx.state.requested?.[card.id];

  async function request() {
    const next = { ...ctx.state, requested: { ...(ctx.state.requested ?? {}), [card.id]: new Date().toISOString() } };
    await ctx.save(next);
    await api("/me/inbox", {
      body: {
        subject: `Authorization requested: ${card.title}`,
        sender: "SAP for Me",
        body: `Your request to see "${card.title}" was sent to your company's user administrator. You'll get a notification when it is approved.`,
      },
      auth: true,
    }).catch(() => {});
    notifyChange();
    ctx.flash(`Authorization request for "${card.title}" sent.`);
  }

  if (card.kind === "fast") {
    const body = (
      <>
        <span className="sfm-fast-icon">
          <Icon name={card.icon} size={22} />
        </span>
        <h3>{card.title}</h3>
        <p>{card.text}</p>
      </>
    );
    return card.href ? (
      <Link className="sfm-card sfm-fast" href={card.href}>
        {body}
      </Link>
    ) : (
      <button type="button" className="sfm-card sfm-fast" onClick={() => ctx.flash(`"${card.title}" needs a contract administrator authorization.`)}>
        {body}
      </button>
    );
  }

  return (
    <article className={`sfm-card${card.kind === "restricted" && card.wide ? " sfm-card--wide" : ""}`}>
      <header className="sfm-card-head">
        <h3 title={card.title}>{card.title}</h3>
        {card.kind !== "links" && <CardMenu card={card} ctx={ctx} />}
      </header>
      {card.kind === "restricted" && (
        <div className="sfm-restricted">
          {!card.wide && <LockedIllustration />}
          <h4>Restricted Card Content</h4>
          <p>It looks like you&apos;re not authorized to see the content on this card.</p>
          {requested ? (
            <span className="sfm-requested">Requested on {formatDate(requested)}</span>
          ) : (
            <button type="button" className="sfm-btn" onClick={request}>
              Request Authorization
            </button>
          )}
        </div>
      )}
      {card.kind === "links" && (
        <ul className="sfm-links">
          {card.links.map((link) => (
            <li key={link.label}>
              <Icon name={link.icon} size={16} />
              {link.href ? <Link href={link.href}>{link.label}</Link> : <span>{link.label}</span>}
            </li>
          ))}
        </ul>
      )}
      {card.kind === "empty" && <p className="sfm-empty">{card.text}</p>}
    </article>
  );
}

function Sections({ sections, ctx }: { sections: MeSection[]; ctx: Ctx }) {
  const hidden = new Set(ctx.state.hidden ?? []);
  return (
    <>
      {sections.map((section, index) => {
        const cards = section.cards.filter((card) => !hidden.has(card.id));
        if (!cards.length) return null;
        return (
          <section className="sfm-section" key={section.title ?? index}>
            {section.title && <h2 className="sfm-section-title">{section.title}</h2>}
            <div className="sfm-grid">
              {cards.map((card) => (
                <Card key={card.id} card={card} ctx={ctx} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function HiddenFooter({ ids, ctx }: { ids: string[]; ctx: Ctx }) {
  const hidden = (ctx.state.hidden ?? []).filter((id) => ids.includes(id));
  if (!hidden.length) return null;
  return (
    <p className="sfm-hidden-note">
      {hidden.length} hidden card{hidden.length > 1 ? "s" : ""}.{" "}
      <button
        type="button"
        className="sfm-link-btn"
        onClick={async () => {
          await ctx.save({ ...ctx.state, hidden: (ctx.state.hidden ?? []).filter((id) => !ids.includes(id)) });
          ctx.flash("Hidden cards restored.");
        }}
      >
        Restore hidden cards
      </button>
    </p>
  );
}

const allCards = () => ME_DASHBOARDS.flatMap((d) => d.tabs.flatMap((t) => t.sections.flatMap((s) => s.cards)));
const uniqueCards = () => [...new Map(allCards().map((c) => [c.id, c])).values()];

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
function DashboardPage({ slug, ctx }: { slug: string; ctx: Ctx }) {
  const dashboard = findDashboard(slug)!;
  const [tab, setTab] = useState(dashboard.tabs[0].id);
  useEffect(() => {
    const fromHash = window.location.hash.slice(1);
    if (dashboard.tabs.some((t) => t.id === fromHash)) setTab(fromHash);
  }, [dashboard]);
  const current = dashboard.tabs.find((t) => t.id === tab) ?? dashboard.tabs[0];
  const ids = current.sections.flatMap((s) => s.cards.map((c) => c.id));

  return (
    <>
      <div className="sfm-page-head">
        <h1>{dashboard.title}</h1>
        <div className="sfm-tabs" role="tablist">
          {dashboard.tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === current.id}
              className={t.id === current.id ? "is-active" : ""}
              onClick={() => {
                setTab(t.id);
                history.replaceState(null, "", `#${t.id}`);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="sfm-content">
        <Sections sections={current.sections} ctx={ctx} />
        <HiddenFooter ids={ids} ctx={ctx} />
      </div>
    </>
  );
}

function HomePage({ ctx }: { ctx: Ctx }) {
  const { profile } = useAuth();
  const name = profile?.first_name || profile?.display_name || "";
  return (
    <>
      <div className="sfm-page-head sfm-page-head--plain">
        <h1>Welcome{name ? `, ${name}` : ""}</h1>
        <p className="sfm-sub">Your single entry point to your SAP relationship: products, finance, support and more.</p>
      </div>
      <div className="sfm-content">
        <section className="sfm-section">
          <h2 className="sfm-section-title">Dashboards</h2>
          <div className="sfm-grid">
            {ME_DASHBOARDS.map((d) => (
              <Link key={d.slug} className="sfm-card sfm-fast" href={`/sap-for-me/${d.slug}`}>
                <span className="sfm-fast-icon">
                  <Icon name={d.icon} size={22} />
                </span>
                <h3>{d.title}</h3>
                <p>{d.tabs.map((t) => t.label).slice(1, 5).join(" · ")}</p>
              </Link>
            ))}
          </div>
        </section>
        <Sections sections={[{ title: "Fast Access", cards: uniqueCards().filter((c) => c.kind === "fast") }]} ctx={ctx} />
      </div>
    </>
  );
}

function MyDashboardPage({ ctx }: { ctx: Ctx }) {
  const pinned = ctx.state.pinned ?? [];
  const cards = uniqueCards().filter((c) => pinned.includes(c.id));
  return (
    <>
      <div className="sfm-page-head sfm-page-head--plain">
        <h1>My Dashboard</h1>
        <p className="sfm-sub">Cards you add from any dashboard (More options → Add to My Dashboard) appear here.</p>
      </div>
      <div className="sfm-content">
        {cards.length ? (
          <div className="sfm-grid">
            {cards.map((card) => (
              <Card key={card.id} card={card} ctx={ctx} />
            ))}
          </div>
        ) : (
          <div className="sfm-empty-state">
            <h2>No cards yet</h2>
            <p>Open a dashboard and choose “Add to My Dashboard” in a card’s menu.</p>
            <Link className="sfm-btn" href="/sap-for-me/finance-legal">
              Go to Finance &amp; Legal
            </Link>
          </div>
        )}
      </div>
    </>
  );
}

function CalendarPage() {
  const events = useApi<{ id: string; title: string; status: string; created_at: string }[]>("/me/events");
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const days = useMemo(() => {
    const start = new Date(month);
    start.setDate(1 - ((start.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const e of events.data ?? []) {
      const key = new Date(e.created_at).toDateString();
      map.set(key, [...(map.get(key) ?? []), e.title]);
    }
    return map;
  }, [events.data]);
  const today = new Date().toDateString();

  return (
    <>
      <div className="sfm-page-head sfm-page-head--plain">
        <h1>Calendar</h1>
      </div>
      <div className="sfm-content">
        <div className="sfm-card sfm-calendar">
          <div className="sfm-cal-head">
            <button type="button" className="sfm-link-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
              ‹ Previous
            </button>
            <strong>{month.toLocaleDateString("en", { month: "long", year: "numeric" })}</strong>
            <button type="button" className="sfm-link-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
              Next ›
            </button>
          </div>
          <div className="sfm-cal-grid">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <span key={d} className="sfm-cal-dow">
                {d}
              </span>
            ))}
            {days.map((day) => (
              <div
                key={day.toISOString()}
                className={`sfm-cal-day${day.getMonth() !== month.getMonth() ? " is-out" : ""}${day.toDateString() === today ? " is-today" : ""}`}
              >
                <span>{day.getDate()}</span>
                {(byDay.get(day.toDateString()) ?? []).map((title) => (
                  <em key={title} title={title}>
                    {title}
                  </em>
                ))}
              </div>
            ))}
          </div>
          <p className="sfm-sub">
            Events you register for on the <Link href="/dashboard/events">SAP.com dashboard</Link> appear on the day you registered.
          </p>
        </div>
      </div>
    </>
  );
}

function ReportingPage() {
  const reports = ME_DASHBOARDS.flatMap((d) =>
    d.tabs[0].sections.flatMap((s) => s.cards.filter((c) => c.kind === "links").map((c) => ({ card: c, d })))
  );
  return (
    <>
      <div className="sfm-page-head sfm-page-head--plain">
        <h1>Reporting</h1>
      </div>
      <div className="sfm-content">
        <div className="sfm-card sfm-table-card">
          <table className="sfm-table">
            <thead>
              <tr>
                <th>Report</th>
                <th>Dashboard</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {reports.map(({ card, d }) => (
                <tr key={card.id}>
                  <td>{card.title}</td>
                  <td>{d.title}</td>
                  <td>
                    <Link href={`/sap-for-me/${d.slug}`}>Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function InfoPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="sfm-page-head sfm-page-head--plain">
        <h1>{title}</h1>
      </div>
      <div className="sfm-content">
        <div className="sfm-card sfm-info">{children}</div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------
const TOP_NAV = [
  { href: "/sap-for-me", label: "Home", icon: "home" },
  { href: "/sap-for-me/my-dashboard", label: "My Dashboard", icon: "dashboard" },
  { href: "/sap-for-me/calendar", label: "Calendar", icon: "calendar" },
  { href: "/sap-for-me/reporting", label: "Reporting", icon: "reporting" },
];
const BOTTOM_NAV = [
  { href: "/sap-for-me/get-assistance", label: "Get Assistance", icon: "help" },
  { href: "/sap-for-me/legal", label: "Legal", icon: "legal", chevron: true },
  { href: "/sap-for-me/status", label: "Status", icon: "status" },
];

export default function SapForMe({ section }: { section: string }) {
  const { profile, ready, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const me = useMeState();
  const [collapsed, setCollapsed] = useState(false);
  const [toast, setToast] = useState("");
  const [userOpen, setUserOpen] = useState(false);
  const inbox = useApi<{ is_read: boolean }[]>(profile ? "/me/inbox" : null);
  const unread = (inbox.data ?? []).filter((m) => !m.is_read).length;

  useEffect(() => {
    if (ready && !profile) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [ready, profile, router, pathname]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  if (!ready || !profile) return <div className="sfm sfm-loading">Loading SAP for Me…</div>;

  const ctx: Ctx = { ...me, flash: setToast };
  const initials = (`${profile.first_name?.[0] ?? ""}${profile.last_name?.[0] ?? ""}` || profile.email[0]).toUpperCase();
  const isActive = (href: string) => (href === "/sap-for-me" ? pathname === href : pathname.startsWith(href));

  let page: ReactNode;
  if (section === "home") page = <HomePage ctx={ctx} />;
  else if (section === "my-dashboard") page = <MyDashboardPage ctx={ctx} />;
  else if (section === "calendar") page = <CalendarPage />;
  else if (section === "reporting") page = <ReportingPage />;
  else if (section === "get-assistance")
    page = (
      <InfoPage title="Get Assistance">
        <p>Need help with SAP for Me? Ask a question and our team will reply in your notifications.</p>
        <AssistanceForm onSent={() => setToast("Your question was sent. We'll reply in your notifications.")} />
      </InfoPage>
    );
  else if (section === "legal")
    page = (
      <InfoPage title="Legal">
        <ul className="sfm-legal">
          <li><Link href="/about/legal/privacy">Privacy</Link></li>
          <li><Link href="/about/legal/terms-of-use">Terms of Use</Link></li>
          <li><Link href="/about/legal/impressum">Legal Disclosure</Link></li>
          <li><Link href="/about/legal/copyright">Copyright</Link></li>
          <li><Link href="/about/legal/trademark">Trademark</Link></li>
        </ul>
      </InfoPage>
    );
  else if (section === "status")
    page = (
      <InfoPage title="Status">
        <ul className="sfm-status-list">
          {["SAP for Me", "SAP ID Service", "SAP Support Portal", "SAP Store", "SAP Learning"].map((s) => (
            <li key={s}>
              <span className="sfm-dot" /> {s} <em>Operational</em>
            </li>
          ))}
        </ul>
      </InfoPage>
    );
  else page = <DashboardPage key={section} slug={section} ctx={ctx} />;

  return (
    <div className={`sfm${collapsed ? " sfm--collapsed" : ""}`}>
      <header className="sfm-shell">
        <button type="button" className="sfm-shell-btn" aria-label="Toggle navigation" onClick={() => setCollapsed((c) => !c)}>
          <Icon name="menu" size={22} />
        </button>
        <Link className="sfm-brand" href="/sap-for-me">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/sapid/sap-logo.svg" alt="SAP" width={64} height={32} />
          <span>SAP for Me</span>
        </Link>
        <div className="sfm-shell-actions">
          <Link className="sfm-shell-btn" href="/notifications" aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}>
            <Icon name="bell" size={22} />
            {unread > 0 && <span className="sfm-badge">{unread > 99 ? "99+" : unread}</span>}
          </Link>
          <Link className="sfm-shell-btn" href="/sap-for-me/get-assistance" aria-label="Get assistance">
            <Icon name="chat" size={22} />
          </Link>
          <Link className="sfm-shell-btn" href="/sap-for-me/legal" aria-label="Help">
            <Icon name="help" size={22} />
          </Link>
          <div className="sfm-user">
            <button type="button" className="sfm-shell-btn" aria-label="User menu" aria-expanded={userOpen} onClick={() => setUserOpen((o) => !o)}>
              <Icon name="person" size={22} />
            </button>
            {userOpen && (
              <div className="sfm-popover sfm-user-menu" role="menu">
                <div className="sfm-user-card">
                  <span className="sfm-avatar">{initials}</span>
                  <strong>{profile.display_name || `${profile.first_name} ${profile.last_name}`}</strong>
                  <small>{profile.email}</small>
                </div>
                <Link role="menuitem" href="/profile">Manage my profile</Link>
                <Link role="menuitem" href="/dashboard">SAP.com dashboard</Link>
                <Link role="menuitem" href="/notifications">Notifications</Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    await signOut();
                    router.push("/");
                  }}
                >
                  Log Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="sfm-body">
        <nav className="sfm-nav" aria-label="SAP for Me">
          <ul>
            {TOP_NAV.map((item) => (
              <li key={item.href}>
                <Link className={isActive(item.href) ? "is-active" : ""} href={item.href}>
                  <Icon name={item.icon} /> <span>{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="sfm-nav-group">Dashboards</p>
          <ul>
            {ME_DASHBOARDS.map((d) => (
              <li key={d.slug}>
                <Link className={isActive(`/sap-for-me/${d.slug}`) ? "is-active" : ""} href={`/sap-for-me/${d.slug}`}>
                  <Icon name={d.icon} /> <span>{d.title}</span>
                  {isActive(`/sap-for-me/${d.slug}`) && <i className="sfm-nav-dot" />}
                </Link>
              </li>
            ))}
          </ul>
          <ul className="sfm-nav-bottom">
            {BOTTOM_NAV.map((item) => (
              <li key={item.href}>
                <Link className={isActive(item.href) ? "is-active" : ""} href={item.href}>
                  <Icon name={item.icon} /> <span>{item.label}</span>
                  {item.chevron && <Icon name="chevron" size={14} />}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <main className="sfm-main">{page}</main>
      </div>

      {toast && (
        <div className="sfm-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function AssistanceForm({ onSent }: { onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="sfm-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!text.trim()) return;
        setBusy(true);
        try {
          await api("/me/inbox", {
            body: {
              subject: "We received your question",
              sender: "SAP for Me Assistance",
              body: `Thanks for contacting SAP for Me. Your question:\n\n${text.trim()}\n\nWe'll get back to you here.`,
            },
            auth: true,
          });
          notifyChange();
          setText("");
          onSent();
        } finally {
          setBusy(false);
        }
      }}
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="Describe what you need help with" aria-label="Your question" />
      <button type="submit" className="sfm-btn" disabled={busy || !text.trim()}>
        {busy ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
