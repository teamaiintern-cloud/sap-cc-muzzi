"use client";

// Profile Management, rebuilt with the same markup and class names as
// accounts.sap.com/ui/protected/profilemanagement (the SAP ID service). Its own
// stylesheet (public/sapid/profile.css) is loaded only on this page.
//
// Storage: names, phone, company country and contact preferences live in the
// profiles table (PATCH /profile). Fields SAP ID has but the table does not
// (login name, language, time zone, city, verification and MFA flags, user ID)
// live in the user's dashboard_state under "account" (PATCH /me/state).

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/components/AuthProvider";
import { api } from "@/lib/api";
import { COUNTRIES } from "@/lib/countries";

const COUNTRY_OPTIONS = COUNTRIES.map(([, name]) => name);

type Extra = {
  userId?: string;
  loginName?: string;
  language?: string;
  timeZone?: string;
  city?: string;
  phoneVerified?: boolean;
  twoFactor?: boolean;
  totp?: boolean;
  webAuthn?: boolean;
  validFrom?: string;
};

type Section = "personal" | "company" | "contact" | "password" | "sessions" | "tokens" | null;

const LANGUAGES = [
  "Arabic", "Chinese", "Chinese (Taiwan)", "Croatian", "Czech", "Danish", "Dutch", "English",
  "English (United Kingdom)", "Finnish", "French", "French (Canada)", "German", "Greek", "Hebrew",
  "Hindi", "Hungarian", "Indonesian", "Italian", "Japanese", "Korean", "Malay", "Norwegian",
  "Polish", "Portuguese", "Portuguese (Brazil)", "Romanian", "Russian", "Serbian", "Slovak",
  "Slovenian", "Spanish", "Spanish (Mexico)", "Swedish", "Thai", "Turkish", "Ukrainian", "Urdu",
  "Vietnamese",
];

// Longest codes first so "+971" is not read as "+9…".
const DIAL_CODES = COUNTRIES.map(([iso, , code]) => [iso, code] as const).sort((a, b) => b[1].length - a[1].length);

function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone");
  } catch {
    return ["UTC", "Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Europe/Berlin", "Europe/London", "America/New_York"];
  }
}

/** Stable SAP-style user ID ("P" + 10 digits) from the account id. */
function makeUserId(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `P20${String(h).padStart(10, "0").slice(-8)}`;
}

const dash = (value?: string | null) => (value && String(value).trim() ? value : "--");

// ---------------------------------------------------------------------------
// Markup helpers (same structure as SAP ID)
// ---------------------------------------------------------------------------
function DisplayItem({ label, value, status }: { label: string; value: ReactNode; status?: ReactNode }) {
  return (
    <>
      <div className="fd-form-item ids-input-group ids-input-group--text ids-input-group--display-only">
        <div className="ids-label-container">
          <label className="fn-label ids-label">{label}</label>
        </div>
        <div className="ids-control-container">
          <div className="ids-control-display-only">
            <p className="fd-text">{value}</p>
          </div>
        </div>
      </div>
      {status}
    </>
  );
}

function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={`fn-object-status fn-object-status--byline fn-object-status--${ok ? "positive" : "critical"}`}>
      <span className={ok ? "sap-icon--status-positive" : "sap-icon--status-critical"} aria-hidden="true" />
      <span className="fn-object-status__text">{children}</span>
    </span>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="fd-form-item ids-input-group ids-input-group--text sapid-edit-item">
      <div className="ids-label-container">
        <span className="ids-label-wrap">
          <label className={`fn-label ids-label${required ? " ids-required" : ""}`}>{label}</label>
          {required && <abbr className="ids-required-marker_visible">*</abbr>}
        </span>
      </div>
      <div className="ids-control-container">{children}</div>
    </div>
  );
}

function TextInput({
  value,
  onChange,
  disabled,
  type = "text",
  placeholder,
}: {
  value: string;
  onChange?: (v: string) => void;
  disabled?: boolean;
  type?: string;
  placeholder?: string;
}) {
  return (
    <div className="fd-input-group">
      <div className={`fn-input${disabled ? " is-disabled" : ""}`}>
        <input
          className="fn-input__text-field ids-input ids-input--text"
          type={type}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange?.(event.target.value)}
        />
        <div className="fn-input__border" />
      </div>
    </div>
  );
}

function SelectInput({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <div className="fd-input-group">
      <div className="fn-input fn-input--select">
        <select
          className="fn-input__text-field ids-input sapid-select"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Select...</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <div className="fn-input__border" />
      </div>
    </div>
  );
}

function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="fn-checkbox sapid-checkbox">
      <input
        className="fn-checkbox__input"
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="fn-checkbox__checkmark" aria-hidden="true" />
      <span className="fn-checkbox__label">{label}</span>
    </label>
  );
}

function Card({
  title,
  className,
  action,
  children,
}: {
  title: string;
  className: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`ids-section ids-section--profile ${className}`}>
      <div className="ids-form ids-form--horizontal">
        <section className="fn-card">
          <div className="fd-layout-panel">
            <div className="fd-layout-panel__header">
              <div className="fd-layout-panel__head">
                <h2 className="fd-layout-panel__title">{title}</h2>
              </div>
              <div className="fd-layout-panel__actions">{action}</div>
            </div>
            <div className="fd-layout-panel__body">{children}</div>
          </div>
        </section>
      </div>
    </section>
  );
}

function SecondaryButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="fn-button fn-button--secondary" onClick={onClick} disabled={disabled}>
      <div className="fn-button__text">{children}</div>
    </button>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="fn-button fn-button--secondary fn-button--icon-only" onClick={onClick} aria-label="Cancel">
      <i className="sap-icon--decline" aria-hidden="true" />
    </button>
  );
}

function SaveBar({ busy, onSave, onCancel }: { busy: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="sapid-savebar">
      <button type="button" className="fn-button fn-button--emphasized" onClick={onSave} disabled={busy}>
        <i className="sap-icon--save" aria-hidden="true" />
        <div className="fn-button__text">{busy ? "Saving..." : "Save"}</div>
      </button>
      <button type="button" className="fn-button fn-button--transparent" onClick={onCancel} disabled={busy}>
        <div className="fn-button__text">Cancel</div>
      </button>
    </div>
  );
}

function Flash({ text, error }: { text: string; error?: boolean }) {
  if (!text) return null;
  return (
    <div className="js-section-flashes-area sapid-flash" role={error ? "alert" : "status"}>
      <Status ok={!error}>{text}</Status>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function ProfileManagement() {
  const { profile, ready, reloadProfile, signOut } = useAuth();
  const router = useRouter();
  const [extra, setExtra] = useState<Extra>({});
  const [editing, setEditing] = useState<Section>(null);
  const [form, setForm] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ section: string; text: string; error?: boolean }>({ section: "", text: "" });
  const [dataView, setDataView] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const zones = useMemo(timeZones, []);

  useEffect(() => {
    if (ready && !profile) router.replace(`/login?next=${encodeURIComponent("/profile")}`);
  }, [ready, profile, router]);

  // Load (and on first visit create) the SAP ID-only fields.
  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    api<{ account?: Extra }>("/me/state", { auth: true })
      .then(async (state) => {
        let account = state.account ?? {};
        if (!account.userId) {
          account = { ...account, userId: makeUserId(profile.id), validFrom: account.validFrom ?? "" };
          await api("/me/state", { method: "PATCH", body: { data: { account } }, auth: true });
        }
        if (!cancelled) setExtra(account);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profile]);

  if (!ready || !profile) {
    return (
      <main className="fd-page sapid-profile-page">
        <div className="fd-page__content sapid-loading">Loading...</div>
      </main>
    );
  }

  const first = profile.first_name || "";
  const last = profile.last_name || "";
  const fullName = `${first} ${last}`.trim() || profile.display_name?.trim() || profile.email;
  const initials = (`${first[0] ?? ""}${last[0] ?? ""}` || profile.email[0]).toUpperCase();
  const phone = profile.phone && !/x{2}/i.test(profile.phone) ? profile.phone : "";

  const say = (section: string, text: string, error = false) => setFlash({ section, text, error });
  const flashFor = (section: string) =>
    flash.section === section ? <Flash text={flash.text} error={flash.error} /> : null;

  function start(section: Exclude<Section, null>) {
    setFlash({ section: "", text: "" });
    const dial = DIAL_CODES.find(([, code]) => phone.startsWith(code))?.[1] ?? "+92";
    setForm({
      first_name: first,
      last_name: last,
      display_name: profile!.display_name || profile!.email,
      loginName: extra.loginName ?? "",
      dial,
      phone: phone.startsWith(dial) ? phone.slice(dial.length).trim() : phone,
      language: extra.language ?? "",
      timeZone: extra.timeZone ?? "",
      country: profile!.country || "",
      city: extra.city ?? "",
      contact_by_email: !!profile!.contact_by_email,
      contact_by_phone: !!profile!.contact_by_phone,
      password: "",
      confirm: "",
    });
    setEditing(section);
  }

  const set = (key: string) => (value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const str = (key: string) => String(form[key] ?? "");

  async function saveExtra(patch: Extra) {
    const account = { ...extra, ...patch };
    await api("/me/state", { method: "PATCH", body: { data: { account } }, auth: true });
    setExtra(account);
  }

  async function save(section: Exclude<Section, null>) {
    setBusy(true);
    try {
      if (section === "personal") {
        if (!str("first_name").trim() || !str("last_name").trim() || !str("display_name").trim()) {
          throw new Error("Fill in all required fields.");
        }
        const digits = str("phone").replace(/[^\d]/g, "");
        const newPhone = digits ? `${str("dial")}${digits}` : "";
        await api("/profile", {
          method: "PATCH",
          body: {
            first_name: str("first_name").trim(),
            last_name: str("last_name").trim(),
            display_name: str("display_name").trim(),
            phone: newPhone,
          },
          auth: true,
        });
        await saveExtra({
          loginName: str("loginName").trim(),
          language: str("language"),
          timeZone: str("timeZone"),
          phoneVerified: newPhone === phone ? extra.phoneVerified : false,
        });
      } else if (section === "company") {
        await api("/profile", { method: "PATCH", body: { country: str("country") }, auth: true });
        await saveExtra({ city: str("city").trim() });
      } else if (section === "contact") {
        await api("/profile", {
          method: "PATCH",
          body: { contact_by_email: !!form.contact_by_email, contact_by_phone: !!form.contact_by_phone },
          auth: true,
        });
      } else if (section === "password") {
        const password = str("password");
        if (password.length < 8) throw new Error("The password must have at least 8 characters.");
        if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
          throw new Error("Use upper-case and lower-case letters and at least one number.");
        }
        if (password !== str("confirm")) throw new Error("The passwords do not match.");
        await api("/auth/password", { body: { password }, auth: true });
      }
      await reloadProfile();
      setEditing(null);
      say(section, section === "password" ? "Your password has been changed." : "Your changes have been saved.");
    } catch (err) {
      say(section, (err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(key: "twoFactor" | "totp" | "webAuthn" | "phoneVerified", label: string) {
    try {
      const next = !extra[key];
      await saveExtra({ [key]: next });
      say(key === "phoneVerified" ? "personal" : "mfa", next ? `${label} is on.` : `${label} is off.`);
    } catch (err) {
      say("mfa", (err as Error).message, true);
    }
  }

  async function openData(download: boolean) {
    setMenuOpen(false);
    try {
      const data = await api<Record<string, unknown>>("/me/export", { auth: true });
      const text = JSON.stringify({ ...data, sap_id: extra }, null, 2);
      if (!download) {
        setDataView(text);
        return;
      }
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `my-data-${extra.userId ?? "sap"}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      say("personal", (err as Error).message, true);
    }
  }

  async function signOutEverywhere() {
    setBusy(true);
    try {
      await api("/me/signout-everywhere", { body: {}, auth: true });
      await signOut();
      window.location.assign("/");
    } catch (err) {
      say("sessions", (err as Error).message, true);
      setBusy(false);
    }
  }

  async function logOut() {
    await signOut();
    window.location.assign("/");
  }

  const editAction = (section: Exclude<Section, null>, label = "Edit") =>
    editing === section ? (
      <CloseButton onClick={() => setEditing(null)} />
    ) : (
      <SecondaryButton onClick={() => start(section)}>{label}</SecondaryButton>
    );

  return (
    <main className="fd-page sapid-profile-page">
      <header className="fn-shell">
        <div className="fn-shell__group fn-shell__group--product">
          <span className="fn-shell__logo">
            {/* A full page load when leaving: SAP ID's stylesheet styles html/body. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/sapid/sap-logo.svg" alt="SAP" />
            </a>
          </span>
          <h1 className="fn-shell__title">
            <span className="ids-header__logo-container">Profile Management</span>
          </h1>
        </div>
        <div className="fn-shell__group fn-shell__group--actions">
          <button type="button" className="fn-button fn-button--secondary" onClick={logOut}>
            <div className="fn-button__text">Log Out</div>
          </button>
        </div>
      </header>

      <div className="fd-page__content">
        <div className="fd-margin-top--md sapid-head">
          <span className="fn-avatar fn-avatar--cyan fn-avatar--xl fn-avatar--circle">
            <div className="fn-avatar__initials">{initials}</div>
          </span>
          <div className="fd-margin-begin-end--md sapid-head-name">
            <p className="fn-title fn-title--h2">{fullName}</p>
            <p className="fn-title fn-title--h6" />
          </div>
          <div className="sapid-mydata">
            <p className="fn-title fn-title--h4 fd-margin-bottom--tiny">My Data</p>
            <button type="button" className="fn-button" onClick={() => openData(false)}>
              <i className="sap-icon--show" aria-hidden="true" />
              <div className="fn-button__text">View</div>
            </button>
            <button type="button" className="fn-button" onClick={() => openData(true)}>
              <i className="sap-icon--download-from-cloud" aria-hidden="true" />
              <div className="fn-button__text">Download</div>
            </button>
          </div>
          <div className="sapid-mydata-menu">
            <div className="fd-popover fd-popover--right">
              <div className="fd-popover__control">
                <button
                  type="button"
                  className="fn-button fn-button--secondary fn-button--icon-only"
                  aria-label="My Data"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  <i className="sap-icon--overflow" aria-hidden="true" />
                </button>
              </div>
              {menuOpen && (
                <div className="fd-popover__body fd-popover__body--no-arrow fd-popover__body--right fn-dropdown sapid-popover">
                  <p className="fn-title fn-title--h6">My Data</p>
                  <button type="button" className="fn-button fn-button--layout" onClick={() => openData(false)}>
                    <i className="sap-icon--show" aria-hidden="true" />
                    <div className="fn-button__text">View</div>
                  </button>
                  <button type="button" className="fn-button fn-button--layout" onClick={() => openData(true)}>
                    <i className="sap-icon--download-from-cloud" aria-hidden="true" />
                    <div className="fn-button__text">Download</div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="fd-section__header">
          <h3 className="fd-section__title fn-title fn-title--h4">Profile</h3>
        </div>

        <div className="fd-container">
          <div className="fd-row">
            <div className="fd-col fd-col--12 fd-col-lg--8">
              <Card title="Personal Information" className="js-personal-information" action={editAction("personal")}>
                {flashFor("personal")}
                {editing === "personal" ? (
                  <>
                    <div className="iam-columned">
                      <div className="iam-columned__item">
                        <Field label="First Name" required>
                          <TextInput value={str("first_name")} onChange={set("first_name")} />
                        </Field>
                        <Field label="Last Name" required>
                          <TextInput value={str("last_name")} onChange={set("last_name")} />
                        </Field>
                        <Field label="Email" required>
                          <TextInput value={profile.email} disabled />
                        </Field>
                        <Field label="Login Name">
                          <TextInput value={str("loginName")} onChange={set("loginName")} />
                        </Field>
                        <Field label="Display Name" required>
                          <TextInput value={str("display_name")} onChange={set("display_name")} />
                        </Field>
                        <Field label="User ID">
                          <TextInput value={extra.userId ?? ""} disabled />
                        </Field>
                      </div>
                      <div className="iam-columned__item">
                        <Field label="Phone">
                          <div className="sapid-phone">
                            <div className="fn-input fn-input--select sapid-dial">
                              <select
                                className="fn-input__text-field ids-input sapid-select"
                                value={str("dial")}
                                onChange={(event) => set("dial")(event.target.value)}
                                aria-label="Country code"
                              >
                                {COUNTRIES.map(([country, , code]) => (
                                  <option key={country} value={code}>
                                    {country} {code}
                                  </option>
                                ))}
                              </select>
                              <div className="fn-input__border" />
                            </div>
                            <TextInput value={str("phone")} onChange={set("phone")} type="tel" />
                            <button
                              type="button"
                              className="fn-button fn-button--transparent"
                              onClick={() => toggle("phoneVerified", "Phone verification")}
                              disabled={!phone || extra.phoneVerified}
                            >
                              <div className="fn-button__text">{extra.phoneVerified ? "Verified" : "Verify"}</div>
                            </button>
                          </div>
                        </Field>
                        <Field label="Language">
                          <SelectInput value={str("language")} onChange={set("language")} options={LANGUAGES} />
                        </Field>
                        <Field label="Time Zone">
                          <SelectInput value={str("timeZone")} onChange={set("timeZone")} options={zones} />
                        </Field>
                      </div>
                    </div>
                    <SaveBar busy={busy} onSave={() => save("personal")} onCancel={() => setEditing(null)} />
                  </>
                ) : (
                  <div className="iam-columned">
                    <div className="iam-columned__item">
                      <DisplayItem label="First Name" value={dash(first)} />
                      <DisplayItem label="Last Name" value={dash(last)} />
                      <DisplayItem label="Email" value={profile.email} status={<Status ok>Verified</Status>} />
                      <DisplayItem label="Login Name" value={dash(extra.loginName)} />
                      <DisplayItem label="Display Name" value={dash(profile.display_name?.trim() || profile.email)} />
                      <DisplayItem label="User ID" value={dash(extra.userId)} />
                    </div>
                    <div className="iam-columned__item">
                      <DisplayItem
                        label="Phone"
                        value={dash(phone)}
                        status={phone ? <Status ok={!!extra.phoneVerified}>{extra.phoneVerified ? "Verified" : "Not Verified"}</Status> : null}
                      />
                      <DisplayItem label="Language" value={dash(extra.language)} />
                      <DisplayItem label="Time Zone" value={dash(extra.timeZone)} />
                      <DisplayItem label="Valid From" value={dash(extra.validFrom)} />
                      <DisplayItem label="Valid to" value="--" />
                    </div>
                  </div>
                )}
              </Card>
            </div>

            <div className="fd-col fd-col--12 fd-col-lg--4">
              <Card title="Company Information" className="js-company-information" action={editAction("company")}>
                {flashFor("company")}
                {editing === "company" ? (
                  <>
                    <Field label="Company Country/Region">
                      <SelectInput value={str("country")} onChange={set("country")} options={COUNTRY_OPTIONS} />
                    </Field>
                    <Field label="Company City">
                      <TextInput value={str("city")} onChange={set("city")} />
                    </Field>
                    <SaveBar busy={busy} onSave={() => save("company")} onCancel={() => setEditing(null)} />
                  </>
                ) : (
                  <>
                    <DisplayItem label="Company Country/Region" value={dash(profile.country)} />
                    <DisplayItem label="Company City" value={dash(extra.city)} />
                  </>
                )}
              </Card>

              <Card title="Contact Preferences" className="js-contact-preferences" action={editAction("contact")}>
                {flashFor("contact")}
                {editing === "contact" ? (
                  <>
                    <Checkbox label="By email" checked={!!form.contact_by_email} onChange={set("contact_by_email")} />
                    <Checkbox label="By telephone" checked={!!form.contact_by_phone} onChange={set("contact_by_phone")} />
                    <SaveBar busy={busy} onSave={() => save("contact")} onCancel={() => setEditing(null)} />
                  </>
                ) : (
                  <>
                    <DisplayItem label="By email" value={profile.contact_by_email ? "Yes" : "--"} />
                    <DisplayItem label="By telephone" value={profile.contact_by_phone ? "Yes" : "--"} />
                  </>
                )}
              </Card>
            </div>
          </div>
        </div>

        <div className="fd-section__header">
          <h3 className="fd-section__title fn-title fn-title--h4">Authentication</h3>
        </div>

        <div className="iam-profile-card-layout">
          <div className="fd-container fd-container--no-vertical-gap">
            <div className="fd-row">
              <div className="fd-col fd-col--12 fd-col-md--4">
                <Card title="Password" className="js-password" action={editAction("password", "Change")}>
                  {flashFor("password")}
                  {editing === "password" ? (
                    <>
                      <Field label="New Password" required>
                        <TextInput type="password" value={str("password")} onChange={set("password")} />
                      </Field>
                      <Field label="Confirm Password" required>
                        <TextInput type="password" value={str("confirm")} onChange={set("confirm")} />
                      </Field>
                      <p className="fd-text sapid-hint">
                        At least 8 characters, with upper-case and lower-case letters and a number.
                      </p>
                      <SaveBar busy={busy} onSave={() => save("password")} onCancel={() => setEditing(null)} />
                    </>
                  ) : (
                    <p className="fd-text">Your password grants you access to any platform connected to Identity Authentication.</p>
                  )}
                </Card>
              </div>

              <div className="fd-col fd-col--12 fd-col-md--4">
                <Card title="Multi-Factor Authentication" className="js-multi-factor">
                  {flashFor("mfa")}
                  <section className="fd-panel">
                    <div className="fd-panel__header">
                      <h3 className="fd-panel__title fn-title--h6">Two-Factor Authentication</h3>
                      <div className="fd-toolbar fd-toolbar--clear fd-toolbar--transparent">
                        <span className="fd-toolbar__spacer fd-toolbar__spacer--auto" />
                        <button
                          type="button"
                          className="fn-button fn-button--secondary"
                          onClick={() => toggle("twoFactor", "Two-factor authentication")}
                          disabled={!extra.totp && !extra.webAuthn && !extra.twoFactor}
                        >
                          <div className="fn-button__text">{extra.twoFactor ? "Disable" : "Enable"}</div>
                        </button>
                      </div>
                    </div>
                    <div className="fd-panel__content">
                      <p className="fd-text">Always provide second factor when authenticating.</p>
                    </div>
                  </section>
                  <section className="fd-panel">
                    <div className="fd-panel__header">
                      <h3 className="fd-panel__title fn-title--h6">TOTP Two-Factor Authentication</h3>
                      <div className="fd-toolbar fd-toolbar--clear fd-toolbar--transparent">
                        <span className="fd-toolbar__spacer fd-toolbar__spacer--auto" />
                        <SecondaryButton onClick={() => toggle("totp", "TOTP two-factor authentication")}>
                          {extra.totp ? "Deactivate" : "Activate"}
                        </SecondaryButton>
                      </div>
                    </div>
                    <div className="fd-panel__content">
                      <p className="fd-text">
                        {extra.totp
                          ? "A device is activated for TOTP two-factor authentication."
                          : "To access applications that require TOTP two-factor authentication, you need to have a device activated. No devices are currently activated for TOTP two-factor authentication."}
                      </p>
                    </div>
                  </section>
                  <section className="fd-panel">
                    <div className="fd-panel__header">
                      <h3 className="fd-panel__title fn-title--h6">Web Two-Factor Authentication</h3>
                      <div className="fd-toolbar fd-toolbar--clear fd-toolbar--transparent">
                        <span className="fd-toolbar__spacer fd-toolbar__spacer--auto" />
                        <SecondaryButton onClick={() => toggle("webAuthn", "Web two-factor authentication")}>
                          {extra.webAuthn ? "Remove Device" : "Add Device"}
                        </SecondaryButton>
                      </div>
                    </div>
                    <div className="fd-panel__content">
                      <p className="fd-text">
                        {extra.webAuthn
                          ? "A device is activated for Web two-factor authentication."
                          : "To access applications that require Web two-factor authentication, you need to have a device activated. No devices are currently activated for Web two-factor authentication."}
                      </p>
                    </div>
                  </section>
                </Card>
              </div>

              <div className="fd-col fd-col--12 fd-col-md--4">
                <Card title="Social Sign-On" className="js-social-identities">
                  <div className="fd-illustrated-message fd-illustrated-message--spot">
                    <div className="fd-illustrated-message__illustration">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/sapid/tnt-Spot-FaceID.svg" width={128} height={128} alt="" />
                    </div>
                    <div className="fd-illustrated-message__figcaption">
                      <div className="fd-illustrated-message__title">Social Sign-On</div>
                      <div className="fd-illustrated-message__text">
                        Your account does not currently use social sign-on. To link your account with a social provider, sign
                        in with that provider on the logon page.
                      </div>
                    </div>
                  </div>
                </Card>

                <Card title="Sessions and Tokens" className="js-session-manager">
                  {flashFor("sessions")}
                  <p className="fd-text">You are able to see and control your active sessions and application access tokens.</p>
                  <ul className="fn-list">
                    <li className="fn-list__item">
                      <div className="fn-list__icon sap-icon--create-session" aria-hidden="true" />
                      <div className="fn-list__text fn-title--h6 fn-title--wrap">Active Sessions</div>
                      <div className="fn-list__end-container">
                        <button
                          type="button"
                          className="fn-button fn-button--secondary fn-list__button"
                          onClick={() => setEditing(editing === "sessions" ? null : "sessions")}
                        >
                          <div className="fn-button__text">{editing === "sessions" ? "Hide" : "View"}</div>
                        </button>
                      </div>
                    </li>
                    {editing === "sessions" && (
                      <li className="sapid-sublist">
                        <p className="fd-text">
                          <strong>This browser</strong> · {typeof navigator !== "undefined" ? navigator.platform || "Web" : "Web"} ·
                          active now
                        </p>
                        <SecondaryButton onClick={signOutEverywhere} disabled={busy}>
                          Terminate All Sessions
                        </SecondaryButton>
                      </li>
                    )}
                    <li className="fn-list__item">
                      <div className="fn-list__icon sap-icon--key" aria-hidden="true" />
                      <div className="fn-list__text fn-title--h6 fn-title--wrap">Application Access Tokens</div>
                      <div className="fn-list__end-container">
                        <button
                          type="button"
                          className="fn-button fn-button--secondary fn-list__button"
                          onClick={() => setEditing(editing === "tokens" ? null : "tokens")}
                        >
                          <div className="fn-button__text">{editing === "tokens" ? "Hide" : "View"}</div>
                        </button>
                      </div>
                    </li>
                    {editing === "tokens" && (
                      <li className="sapid-sublist">
                        <p className="fd-text">No application access tokens have been issued for your account.</p>
                      </li>
                    )}
                  </ul>
                </Card>
              </div>
            </div>
          </div>
        </div>
      </div>

      {dataView !== null && (
        <div className="sapid-dialog-backdrop" role="presentation" onClick={() => setDataView(null)}>
          <div className="fn-card sapid-dialog" role="dialog" aria-label="My Data" onClick={(event) => event.stopPropagation()}>
            <div className="fd-layout-panel__header">
              <div className="fd-layout-panel__head">
                <h2 className="fd-layout-panel__title">My Data</h2>
              </div>
              <div className="fd-layout-panel__actions">
                <CloseButton onClick={() => setDataView(null)} />
              </div>
            </div>
            <pre className="sapid-dialog-body">{dataView}</pre>
          </div>
        </div>
      )}
    </main>
  );
}
