"use client";

// SAP Notification Center: the signed-in user's notifications (own inbox
// messages plus admin broadcasts) with search, filters, read/unread and
// delete, and notification settings saved per user.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { api } from "@/lib/api";
import { notifyChange, useApi } from "@/lib/use-api";

type Message = {
  id: string;
  subject: string;
  sender: string;
  body: string;
  is_read: boolean;
  created_at: string;
  source: "user" | "broadcast";
};

type Settings = { email: boolean; digest: "never" | "daily" | "weekly"; categories: Record<string, boolean> };
const DEFAULT_SETTINGS: Settings = {
  email: false,
  digest: "never",
  categories: { "SAP for Me": true, "SAP Store": true, Account: true, Announcements: true },
};

const ICON = {
  inbox: "M4 13h4l1.5 2.5h5L16 13h4M4 13l2.5-8h11L20 13v6H4z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21h-2.8v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1-2-2 .1-.1A1.7 1.7 0 0 0 4.6 15H4v-2.8h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 2.9-1.2V3h2.8v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1 2 2-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1v2.8z",
  legal: "M3 20h18M5 20V10M9.5 20V10M14.5 20V10M19 20V10M3 10l9-6 9 6z",
  chevron: "M9 6l6 6-6 6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  filter: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  collapse: "M11 17l-5-5 5-5M18 17l-5-5 5-5",
  trash: "M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  check: "M5 12l4 4 10-10",
};

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function when(value: string) {
  const date = new Date(value);
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} minutes ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hours ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} days ago`;
  return date.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

export default function NotificationCenter() {
  const { profile, ready, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const inbox = useApi<Message[]>(profile ? "/me/inbox" : null);
  const [view, setView] = useState<"all" | "settings" | "legal">("all");
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [filter, setFilter] = useState<{ status: "all" | "unread" | "read"; sort: "newest" | "oldest" }>({ status: "all", sort: "newest" });
  const [open, setOpen] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState("");

  useEffect(() => {
    if (ready && !profile) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [ready, profile, router, pathname]);

  useEffect(() => {
    if (!profile) return;
    api<{ notificationSettings?: Settings }>("/me/state", { auth: true })
      .then((s) => s.notificationSettings && setSettings({ ...DEFAULT_SETTINGS, ...s.notificationSettings }))
      .catch(() => {});
  }, [profile]);

  const messages = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (inbox.data ?? []).filter(
      (m) =>
        (!q || `${m.subject} ${m.sender} ${m.body}`.toLowerCase().includes(q)) &&
        (filter.status === "all" || (filter.status === "unread" ? !m.is_read : m.is_read))
    );
    return filter.sort === "oldest" ? [...list].reverse() : list;
  }, [inbox.data, query, filter]);
  const unread = (inbox.data ?? []).filter((m) => !m.is_read).length;

  if (!ready || !profile) return <div className="nc nc-loading">Loading…</div>;

  const initials = (`${profile.first_name?.[0] ?? ""}${profile.last_name?.[0] ?? ""}` || profile.email[0]).toUpperCase();

  async function markRead(message: Message) {
    if (message.is_read) return;
    await api(`/me/inbox/${message.id}/read?source=${message.source}`, { method: "POST", auth: true });
    await inbox.reload();
    notifyChange();
  }

  async function remove(message: Message) {
    await api(`/me/inbox/${message.id}`, { method: "DELETE", auth: true });
    await inbox.reload();
    notifyChange();
  }

  async function readAll() {
    await api("/me/inbox/read-all", { method: "POST", auth: true });
    await inbox.reload();
    notifyChange();
  }

  async function saveSettings() {
    await api("/me/state", { method: "PATCH", body: { data: { notificationSettings: settings } }, auth: true });
    setSaved("Your settings have been saved.");
    window.setTimeout(() => setSaved(""), 3000);
  }

  return (
    <div className={`nc${collapsed ? " nc--collapsed" : ""}`}>
      <header className="nc-shell">
        <Link className="nc-brand" href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/sapid/sap-logo.svg" alt="SAP" width={60} height={30} />
          <span>Notification Center</span>
        </Link>
        <label className="nc-search">
          <input
            type="search"
            placeholder="Enter keywords from a notification"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setView("all");
            }}
          />
          <Icon d={ICON.search} size={18} />
        </label>
        <div className="nc-user">
          <button type="button" className="nc-avatar" aria-label="User menu" aria-expanded={userOpen} onClick={() => setUserOpen((o) => !o)}>
            {initials}
          </button>
          {userOpen && (
            <div className="nc-menu" role="menu">
              <div className="nc-menu-user">
                <strong>{profile.display_name || `${profile.first_name} ${profile.last_name}`}</strong>
                <small>{profile.email}</small>
              </div>
              <Link role="menuitem" href="/profile">Manage my profile</Link>
              <Link role="menuitem" href="/sap-for-me">SAP for Me</Link>
              <Link role="menuitem" href="/dashboard">SAP.com dashboard</Link>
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
      </header>

      <div className="nc-body">
        <aside className="nc-side">
          <nav>
            <button type="button" className={`nc-side-item${view === "all" ? " is-active" : ""}`} onClick={() => setView("all")}>
              <Icon d={ICON.inbox} /> <span>All Notifications</span>
              {unread > 0 && <em className="nc-count">{unread}</em>}
            </button>
          </nav>
          <div className="nc-side-bottom">
            <button type="button" className="nc-collapse" aria-label={collapsed ? "Expand" : "Collapse"} onClick={() => setCollapsed((c) => !c)}>
              <Icon d={ICON.collapse} />
            </button>
            <button type="button" className={`nc-side-item${view === "settings" ? " is-active" : ""}`} onClick={() => setView("settings")}>
              <Icon d={ICON.settings} /> <span>Settings</span>
            </button>
            <button type="button" className={`nc-side-item${view === "legal" ? " is-active" : ""}`} onClick={() => setView("legal")}>
              <Icon d={ICON.legal} /> <span>Legal</span>
              <Icon d={ICON.chevron} />
            </button>
          </div>
        </aside>

        <main className="nc-main">
          {view === "all" && (
            <>
              <div className="nc-main-head">
                <h1>All Notifications</h1>
                <div className="nc-head-actions">
                  {unread > 0 && (
                    <button type="button" className="nc-text-btn" onClick={readAll}>
                      Mark all as read
                    </button>
                  )}
                  <div className="nc-filter-wrap">
                    <button type="button" className="nc-icon-btn" aria-label="Filter and sort" aria-expanded={filterOpen} onClick={() => setFilterOpen((o) => !o)}>
                      <Icon d={ICON.filter} size={18} />
                    </button>
                    {filterOpen && (
                      <div className="nc-menu nc-filter" role="dialog" aria-label="Filter and sort">
                        <p>Show</p>
                        {(["all", "unread", "read"] as const).map((s) => (
                          <label key={s}>
                            <input type="radio" name="nc-status" checked={filter.status === s} onChange={() => setFilter({ ...filter, status: s })} />
                            {s === "all" ? "All" : s === "unread" ? "Unread" : "Read"}
                          </label>
                        ))}
                        <p>Sort by</p>
                        {(["newest", "oldest"] as const).map((s) => (
                          <label key={s}>
                            <input type="radio" name="nc-sort" checked={filter.sort === s} onChange={() => setFilter({ ...filter, sort: s })} />
                            {s === "newest" ? "Newest first" : "Oldest first"}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              {messages.length === 0 ? (
                <div className="nc-empty">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/sapid/sapIllus-Scene-NoEntries.svg" width={320} height={240} alt="" />
                  <h2>{inbox.loading ? "Loading…" : query || filter.status !== "all" ? "No notifications found" : "There are no entries yet"}</h2>
                  <p>{query || filter.status !== "all" ? "Try changing your search or filter." : "When there are, you'll see them here."}</p>
                </div>
              ) : (
                <ul className="nc-list">
                  {messages.map((m) => (
                    <li key={`${m.source}-${m.id}`} className={`nc-item${m.is_read ? "" : " is-unread"}`}>
                      <button
                        type="button"
                        className="nc-item-main"
                        aria-expanded={open === m.id}
                        onClick={() => {
                          setOpen(open === m.id ? null : m.id);
                          markRead(m);
                        }}
                      >
                        {!m.is_read && <span className="nc-dot" aria-label="Unread" />}
                        <span className="nc-item-text">
                          <strong>{m.subject}</strong>
                          <small>
                            {m.sender} · {when(m.created_at)}
                          </small>
                          {open === m.id && <span className="nc-item-body">{m.body}</span>}
                        </span>
                      </button>
                      {m.source === "user" && (
                        <button type="button" className="nc-icon-btn" aria-label={`Delete ${m.subject}`} onClick={() => remove(m)}>
                          <Icon d={ICON.trash} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {view === "settings" && (
            <div className="nc-pane">
              <div className="nc-main-head">
                <h1>Settings</h1>
              </div>
              <div className="nc-settings">
                <h2>Delivery</h2>
                <label className="nc-check">
                  <input type="checkbox" checked={settings.email} onChange={(e) => setSettings({ ...settings, email: e.target.checked })} />
                  Also send notifications to {profile.email}
                </label>
                <label className="nc-field">
                  Summary e-mail
                  <select value={settings.digest} onChange={(e) => setSettings({ ...settings, digest: e.target.value as Settings["digest"] })}>
                    <option value="never">Never</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </label>
                <h2>Categories</h2>
                {Object.entries(settings.categories).map(([name, on]) => (
                  <label key={name} className="nc-check">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => setSettings({ ...settings, categories: { ...settings.categories, [name]: e.target.checked } })}
                    />
                    {name}
                  </label>
                ))}
                <div className="nc-save">
                  <button type="button" className="nc-primary" onClick={saveSettings}>
                    Save
                  </button>
                  {saved && <span role="status"><Icon d={ICON.check} /> {saved}</span>}
                </div>
              </div>
            </div>
          )}

          {view === "legal" && (
            <div className="nc-pane">
              <div className="nc-main-head">
                <h1>Legal</h1>
              </div>
              <ul className="nc-legal">
                <li><Link href="/about/legal/privacy">Privacy</Link></li>
                <li><Link href="/about/legal/terms-of-use">Terms of Use</Link></li>
                <li><Link href="/about/legal/impressum">Legal Disclosure</Link></li>
                <li><Link href="/about/legal/copyright">Copyright</Link></li>
                <li><Link href="/about/legal/trademark">Trademark</Link></li>
              </ul>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
