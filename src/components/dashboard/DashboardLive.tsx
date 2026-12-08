"use client";

// The captured sap.com dashboard pages, made live for the signed-in user.
// SAP renders these with React from its own APIs; here the captured markup is
// kept as is, and this component fills it with the user's data and wires its
// controls to the backend:
//   - interests chips + "Select your interests" dialog   -> /profile/interests
//   - Overview tile counts (trials, newsletters, saved…)  -> /me/summary
//   - "Save for later" bookmarks on every tile            -> /me/saved
//   - opening a recommended trial / course / event        -> /me/trials, /me/learnings, /me/events
//   - Your Trials, Saved Items, Recently Viewed lists     -> the same APIs
//   - Marketing preferences form (radios, dropdowns, Save) -> /me/state + /profile
//   - Newsletters subscriptions                            -> /me/state
//   - functional-cookie consent tiles                      -> /me/state
//   - tabs, tile sliders and pagination (SAP's React behaviour)

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccountGate } from "@/components/AccountPageContent";
import { useAuth } from "@/components/AuthProvider";
import { api } from "@/lib/api";
import { notifyChange } from "@/lib/use-api";
import { InterestsDialog, INTEREST_GROUPS } from "@/components/dashboard/InterestsDialog";

type Saved = { id: string; title: string; url: string; created_at?: string };
type Trial = { id: string; name: string; status: string; created_at: string };
type State = {
  newsletters?: string[];
  recent?: { title: string; url: string; at: string }[];
  marketing?: Record<string, string>;
  marketingExtra?: Record<string, string>;
  functionalCookies?: boolean;
};

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(root: ParentNode, sel: string) => [...root.querySelectorAll<T>(sel)];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function toast(root: HTMLElement, text: string, error = false) {
  let box = $(document.body, ".clone-dash-toast");
  if (!box) {
    box = document.createElement("div");
    box.className = "clone-dash-toast";
    box.setAttribute("role", "status");
    document.body.appendChild(box);
  }
  box.textContent = text;
  box.classList.toggle("is-error", error);
  box.classList.add("is-visible");
  window.clearTimeout(Number(box.dataset.timer));
  box.dataset.timer = String(window.setTimeout(() => box!.classList.remove("is-visible"), 3500));
  void root;
}

/** Title + link of the tile a control belongs to. */
function tileOf(el: Element) {
  const tile = el.closest(".Tile__root--p4D0Y, .TileFullView__root--mOqjN, .Card__card--_Bcea, .swiper-slide") ?? el.parentElement!;
  const heading = $(tile, "h6, h5, h4, h3");
  const link = $<HTMLAnchorElement>(tile, "a[href]");
  const label = el.getAttribute("aria-label")?.replace(/^Save for later\s*/i, "").replace(/^Remove\s*/i, "");
  return { title: clean(heading?.textContent) || clean(label), url: link?.getAttribute("href") ?? "" };
}

// ---------------------------------------------------------------------------
// Overview tiles
// ---------------------------------------------------------------------------
function setTileCount(root: HTMLElement, headline: string, value: number | string, index = 0) {
  const tile = $$(root, ".TileShortView__root--BnD6Q").find((t) => clean($(t, "h4")?.textContent) === headline);
  const count = tile ? $$(tile, ".StatsItem__count--SEyJU")[index] : null;
  if (count) count.textContent = String(value);
}

function consentTiles(root: HTMLElement, state: State, recentCount: number) {
  if (!state.functionalCookies) return;
  const template = $$(root, ".TileShortView__root--BnD6Q").find((t) => clean($(t, "h4")?.textContent) === "Saved items");
  for (const disabled of $$(root, ".TileShortViewDisabled__container--sLI5k")) {
    const name = clean($(disabled, "h4")?.textContent);
    if (!template) break;
    const tile = template.cloneNode(true) as HTMLElement;
    $(tile, "h4")!.textContent = name;
    const count = $(tile, ".StatsItem__count--SEyJU");
    const link = $<HTMLAnchorElement>(tile, "a");
    if (name === "Recently viewed") {
      if (count) count.textContent = String(recentCount);
      if (link) {
        link.href = "/dashboard/recently-viewed";
        $(link, ".Link__text--aW2kR")!.textContent = "View recently viewed";
      }
    } else {
      if (count) count.textContent = "99+";
      if (link) {
        link.href = "/dashboard/recommendations";
        $(link, ".Link__text--aW2kR")!.textContent = "View all recommendations";
      }
    }
    disabled.replaceWith(tile);
  }
}

// ---------------------------------------------------------------------------
// Interest chips
// ---------------------------------------------------------------------------
function renderInterests(root: HTMLElement, interests: string[]) {
  for (const box of $$(root, ".InterestsContent__selectedTags--KQ6AX")) {
    const chips = $$(box, ".Tag__root--zqHo3");
    if (!box.dataset.cloneTemplates) {
      box.dataset.cloneTemplates = "1";
      const product = chips.find((c) => c.classList.contains("Tag__thirdLevel--OBl8M"));
      const category = chips.find((c) => !c.classList.contains("Tag__thirdLevel--OBl8M"));
      (box as HTMLElement & { _tpl?: Record<string, string> })._tpl = {
        product: product?.outerHTML ?? "",
        category: category?.outerHTML ?? product?.outerHTML ?? "",
      };
    }
    const tpl = (box as HTMLElement & { _tpl?: Record<string, string> })._tpl!;
    if (!interests.length) continue; // nothing chosen yet: keep SAP's defaults
    box.innerHTML = interests
      .map((name) => {
        const isProduct = INTEREST_GROUPS[0].options.includes(name);
        const wrap = document.createElement("div");
        wrap.innerHTML = isProduct ? tpl.product : tpl.category;
        const chip = wrap.firstElementChild as HTMLElement;
        const sr = $(chip, ".accessibility__srOnly--DVL4l");
        if (sr) sr.textContent = `${isProduct ? "Product" : "Portfolio category"} `;
        // Replace the text node after the screen-reader label.
        [...chip.childNodes].filter((n) => n.nodeType === 3).forEach((n) => n.remove());
        chip.appendChild(document.createTextNode(name));
        return chip.outerHTML;
      })
      .join("");
  }
}

// ---------------------------------------------------------------------------
// Save for later
// ---------------------------------------------------------------------------
function markSaved(root: HTMLElement, saved: Saved[]) {
  const titles = new Set(saved.map((s) => s.title));
  for (const btn of $$(root, ".SaveForLaterLink__root--PF2Cw")) {
    const on = titles.has(tileOf(btn).title);
    btn.classList.toggle("clone-saved", on);
    btn.setAttribute("aria-pressed", String(on));
  }
}

// ---------------------------------------------------------------------------
// Tabs and sliders
// ---------------------------------------------------------------------------
function activateTab(button: HTMLElement) {
  const list = button.closest(".Tabs__root--uPu6q");
  if (!list) return;
  for (const tab of $$(list, ".Tab__tab--aLT5w")) {
    const on = tab === button;
    tab.closest(".Tab__root--gUa6B")?.classList.toggle("Tab__active--JFDFi", on);
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
    if (panel) panel.style.display = on ? "" : "none";
  }
}

function sliderParts(swiper: HTMLElement) {
  const wrapper = $(swiper, ".swiper-wrapper")!;
  const slides = $$(swiper, ".swiper-slide").filter((s) => $(s, ".Tile__root--p4D0Y, .Card__card--_Bcea"));
  const host = swiper.closest(".FullView__fullViewWrapper--Q80s9") ?? swiper.parentElement!;
  return { wrapper, slides, host };
}

function goToSlide(swiper: HTMLElement, index: number) {
  const { wrapper, slides, host } = sliderParts(swiper);
  if (!slides.length) return;
  const i = Math.max(0, Math.min(slides.length - 1, index));
  swiper.dataset.index = String(i);
  // The captured slide width is the desktop one; follow the real width.
  const width = swiper.clientWidth;
  $$(swiper, ".swiper-slide").forEach((s) => {
    s.style.width = `${width}px`;
    s.style.marginRight = "48px";
  });
  wrapper.style.transition = "transform .3s ease";
  wrapper.style.transform = `translate3d(${-i * (width + 48)}px,0,0)`;
  $$(swiper, ".swiper-slide").forEach((s, n) => s.classList.toggle("swiper-slide-active", n === i));
  const prev = $$(host, '[aria-label="Previous slide"]');
  const next = $$(host, '[aria-label="Next slide"]');
  prev.forEach((b) => {
    b.classList.toggle("CarouselNavigation__disabled--GxQpW", i === 0);
    b.classList.toggle("Pagination__disabled--AzlpK", i === 0);
    b.setAttribute("aria-disabled", String(i === 0));
  });
  next.forEach((b) => {
    const last = i === slides.length - 1;
    b.classList.toggle("CarouselNavigation__disabled--GxQpW", last);
    b.classList.toggle("Pagination__disabled--AzlpK", last);
    b.setAttribute("aria-disabled", String(last));
  });
  $$(host, ".PaginationItem__dot--O7iKE").forEach((dot, n) => {
    dot.classList.toggle("PaginationItem__active--qplgQ", n === i);
    dot.setAttribute("aria-current", String(n === i));
  });
  const live = $$(host, ".accessibility__srOnly--DVL4l[aria-live]")[0];
  if (live) live.textContent = `${i + 1} of ${slides.length}`;
}

/** SAP loads slider pages 2..n on demand; their captured markup is in
 *  public/captured/dashboard-slides/<page>.json (one entry per slider). */
const SLIDE_PAGES = new Set(["dashboard/demos", "dashboard/events", "dashboard/learnings", "dashboard/what-is-new"]);

async function fillSlides(root: HTMLElement, page: string) {
  if (root.dataset.cloneSlides === page) return;
  root.dataset.cloneSlides = page;
  // Only some pages have extra slides; a missing file comes back as an HTML page.
  if (!SLIDE_PAGES.has(page)) return;
  const res = await fetch(`/captured/dashboard-slides/${page.split("/").join("__")}.json`).catch(() => null);
  if (!res?.ok || !(res.headers.get("content-type") ?? "").includes("json")) return;
  const data = (await res.json().catch(() => null)) as {
    panels: { panel: string; html: string }[];
    sliders: { index: number; slides: string[] }[];
    more?: string[];
  } | null;
  if (!data) return;
  // "Load More" items (What's New), appended 10 at a time.
  if (data.more?.length) (root as HTMLElement & { _more?: string[] })._more = data.more;
  // Tab panels SAP renders only when opened (e.g. Developer Tutorial).
  for (const { panel, html } of data.panels) {
    const el = document.getElementById(panel);
    if (el && root.contains(el) && !$(el, ".TilesSlider__swiper--qv87R")) el.innerHTML = html;
  }
  const swipers = $$(root, ".TilesSlider__swiper--qv87R");
  for (const entry of data.sliders) {
    const slides = swipers[entry.index] ? $$(swipers[entry.index], ".swiper-slide") : [];
    entry.slides.forEach((html, i) => {
      if (html && slides[i] && !$(slides[i], ".Tile__root--p4D0Y")) slides[i].innerHTML = html;
    });
  }
}

function layoutSliders(root: HTMLElement) {
  for (const swiper of $$(root, ".TilesSlider__swiper--qv87R")) goToSlide(swiper, Number(swiper.dataset.index ?? 0));
}

// ---------------------------------------------------------------------------
// Saved items / recently viewed lists (TileFullView markup)
// ---------------------------------------------------------------------------
const BOOKMARK =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3.75h12v16.5l-6-4.2-6 4.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const OPEN =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13.5 4.5h6v6M19.5 4.5l-9 9M17.25 13.5v5.25a.75.75 0 0 1-.75.75H5.25a.75.75 0 0 1-.75-.75V7.5a.75.75 0 0 1 .75-.75h5.25" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function tilesHtml(items: { title: string; url: string; sub?: string }[], saved: Set<string>) {
  return `<div class="clone-tile-grid">${items
    .map(
      (item) => `<div class="TileFullView__root--mOqjN"><div class="TileFullView__shadow--VgWSk TileFullView__withoutImage--vOILk"><div class="Tile__root--p4D0Y"><div><h6 class="Headline__root--lKpRX Tile__headline--uaNB6 Headline__headline-xxs--MKrVj Headline__medium--irDyM Headline__color--A3sZu">${esc(item.title)}</h6><div class="Body__root--FCOOV Tile__bodyText--dQyXd Body__body-xs--rC7EP Body__color--Aj694">${esc(item.sub ?? "")}</div></div><div class="Tile__linkWrapper--J39Y5">${
        item.url
          ? `<a class="Tile__link--EiSP2 linkComponent Link__normal--oV3V8" href="${esc(item.url)}"${/^https?:/.test(item.url) ? ' target="_blank" rel="noopener noreferrer"' : ""} title="Open ${esc(item.title)}"><span class="Link__text--aW2kR">${OPEN}</span></a>`
          : ""
      }<button class="SaveForLaterLink__root--PF2Cw Tile__saveForLaterLink--ch57S${saved.has(item.title) ? " clone-saved" : ""}" aria-pressed="${saved.has(item.title)}" aria-label="Save for later ${esc(item.title)}">${BOOKMARK}</button></div></div></div></div>`
    )
    .join("")}</div>`;
}

const RECO_CSS = "/captured/styles/live/user-Recommendations.7e8e02c8bb1df4044f48.css";
function ensureTileCss() {
  if (document.querySelector(`link[href="${RECO_CSS}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = RECO_CSS;
  document.head.appendChild(link);
}

function renderSavedPage(root: HTMLElement, saved: Saved[]) {
  const host = $(root, '[data-component="SavedItems"]');
  if (!host) return;
  ensureTileCss();
  host.innerHTML = saved.length
    ? tilesHtml(
        saved.map((s) => ({ title: s.title, url: s.url, sub: s.created_at ? `Saved on ${new Date(s.created_at).toLocaleDateString("en", { dateStyle: "long" })}` : "" })),
        new Set(saved.map((s) => s.title))
      )
    : '<p class="Body__root--FCOOV FullView__noResults--veOOK Body__body-s--Qs841 Body__color--Aj694">We’re sorry, but your search didn’t return any results. Please try another search.</p>';
}

function renderRecentPage(root: HTMLElement, state: State, saved: Saved[]) {
  if (!state.functionalCookies) return;
  const disabled = $(root, ".TileShortViewDisabled__container--sLI5k, [class*=CookieConsent], [class*=Disabled__container]");
  const host = disabled?.parentElement ?? null;
  if (!host) return;
  ensureTileCss();
  const recent = state.recent ?? [];
  host.innerHTML = recent.length
    ? tilesHtml(
        recent.map((r) => ({ title: r.title, url: r.url, sub: `Viewed on ${new Date(r.at).toLocaleDateString("en", { dateStyle: "long" })}` })),
        new Set(saved.map((s) => s.title))
      )
    : '<p class="Body__root--FCOOV FullView__noResults--veOOK Body__body-s--Qs841 Body__color--Aj694">You haven’t viewed any content yet. Pages you open on SAP.com will appear here.</p>';
}

// ---------------------------------------------------------------------------
// Your Trials
// ---------------------------------------------------------------------------
function renderTrials(root: HTMLElement, trials: Trial[]) {
  const list = $(root, '[aria-label="Your Trials"] .CardSlider__list--pzkSk');
  if (!list) return;
  const empty = $(list, ".TrialItem__trialItem--O4bWG");
  if (empty && !list.dataset.cloneEmpty) list.dataset.cloneEmpty = empty.outerHTML;
  const active = trials.filter((t) => t.status === "active");
  if (!active.length) {
    list.innerHTML = list.dataset.cloneEmpty ?? "";
    return;
  }
  list.innerHTML = active
    .map(
      (t) => `<div class="Card__card--_Bcea TrialItem__trialItem--O4bWG Card__withBgImage--fwW4F Card__fullWidthImage--Rzs5S clone-trial"><div class="Card__content--eXTf6 TrialItem__content--IMTUx"><div class="Card__backgroundImage--zmLyx" style="background-image:url(&quot;/dam/application/imagelibrary/photos/283000/283756.jpg/_jcr_content/renditions/original.adapt.1920_853.false.false.false.true.jpg&quot;)"></div><h6 class="Headline__root--lKpRX Card__headline--_Jq8l TrialItem__headline--kRMr5 Card__defaultSpacing--L8JIv Headline__headline-xxs--MKrVj Headline__medium--irDyM Headline__color--A3sZu">${esc(t.name)}</h6><p class="Body__root--FCOOV Card__description--hPz4d fontBook TrialItem__description--Lhnyn Body__body-xs--rC7EP Body__color--Aj694">Started ${new Date(t.created_at).toLocaleDateString("en", { dateStyle: "long" })} · ${Math.max(0, 30 - Math.floor((Date.now() - new Date(t.created_at).getTime()) / 86400000))} days left</p></div><div class="Card__buttons--p55OV TrialItem__cardButtons--eioO0"><a href="/products/try-sap" class="Button__button--Dgp43 Button__m--_yNbO Button__primary--JIEDv"><span>Continue trial</span></a><button type="button" data-clone-end-trial="${esc(t.id)}" class="Button__button--Dgp43 Button__m--_yNbO Button__secondary--XGWwY"><span>End trial</span></button></div></div>`
    )
    .join("");
}

// ---------------------------------------------------------------------------
// Marketing preferences (form.io markup)
// ---------------------------------------------------------------------------
const PROFILE_SELECTS: Record<string, "department" | "relationship"> = { Department: "department", RelationshipToSAP: "relationship" };

function setChoice(choices: HTMLElement, label: string) {
  const single = $(choices, ".choices__list--single");
  const select = $<HTMLSelectElement>(choices, "select");
  if (!single || !label) return;
  single.innerHTML = `<div class="choices__item choices__item--selectable" data-item="">${esc(label)}</div>`;
  if (select) select.innerHTML = `<option selected>${esc(label)}</option>`;
  choices.closest(".formio-component")?.classList.add("has-value");
  for (const opt of $$(choices, ".choices__item--choice")) {
    opt.classList.toggle("is-selected", clean(opt.textContent) === label);
  }
}

function closeChoices(except?: Element) {
  for (const open of $$(document, ".choices.is-open")) {
    if (open === except) continue;
    open.classList.remove("is-open", "is-focused");
    open.setAttribute("aria-expanded", "false");
    $(open, ".choices__list--dropdown")?.classList.remove("is-active");
  }
}

function fillMarketing(root: HTMLElement, state: State, profile: { company: string; department: string; relationship: string }) {
  const form = $(root, "#formEngine");
  if (!form) return;
  const saved = state.marketing ?? {};
  for (const group of $$(form, ".formio-component-swfRadioButtonComponent")) {
    const key = group.className.match(/formio-component-(p_subscription_status_\w+)/)?.[1];
    if (!key) continue;
    const value = saved[key] ?? "E";
    for (const input of $$<HTMLInputElement>(group, 'input[type="radio"]')) {
      input.checked = input.value === value;
      input.closest(".form-check")?.classList.toggle("radio-selected", input.checked);
    }
  }
  const company = $<HTMLInputElement>(form, "#CompanyName");
  if (company) company.value = profile.company;
  const extra = state.marketingExtra ?? {};
  for (const choices of $$(form, ".choices")) {
    const id = $(choices, "select")?.id ?? "";
    const value = PROFILE_SELECTS[id] ? profile[PROFILE_SELECTS[id]] : extra[id];
    if (value) setChoice(choices, value);
  }
}

function readMarketing(form: HTMLElement) {
  const marketing: Record<string, string> = {};
  for (const group of $$(form, ".formio-component-swfRadioButtonComponent")) {
    const key = group.className.match(/formio-component-(p_subscription_status_\w+)/)?.[1];
    const checked = $<HTMLInputElement>(group, 'input[type="radio"]:checked');
    if (key) marketing[key] = checked?.value ?? "E";
  }
  const extra: Record<string, string> = {};
  const profile: Record<string, string> = {};
  for (const choices of $$(form, ".choices")) {
    const id = $(choices, "select")?.id ?? "";
    const value = clean($(choices, ".choices__list--single .choices__item")?.textContent);
    if (!id || !value || value === "Please select") continue;
    if (PROFILE_SELECTS[id]) profile[PROFILE_SELECTS[id]] = value;
    else extra[id] = value;
  }
  const company = clean($<HTMLInputElement>(form, "#CompanyName")?.value);
  if (company) profile.company = company;
  return { marketing, extra, profile };
}

// ---------------------------------------------------------------------------
// Newsletters
// ---------------------------------------------------------------------------
// /dashboard/newsletters-group?category=…: one checkbox per newsletter,
// "Select all", Save and Reset (SAP's SubscriptionsALaCarte view).
const newsletterItems = (root: HTMLElement) =>
  $$<HTMLInputElement>(root, ".SubscriptionItem__root--nMHnn input.Checkbox__checkboxInput--GufIV");
const newsletterName = (input: HTMLInputElement) =>
  clean($(input.closest(".SubscriptionItem__root--nMHnn")!, ".SubscriptionItem__text--N3sFS")?.textContent);
const selectAllBox = (root: HTMLElement) => $<HTMLInputElement>(root, ".SubscriptionView__selectAll--9Gqc3 input");

function syncCheckbox(input: HTMLInputElement) {
  input.parentElement?.querySelector(".Checkbox__checkboxBox--qlKk_")?.setAttribute("aria-checked", String(input.checked));
}

function syncSelectAll(root: HTMLElement) {
  const all = selectAllBox(root);
  const items = newsletterItems(root);
  if (!all) return;
  all.checked = items.length > 0 && items.every((i) => i.checked);
  syncCheckbox(all);
}

const CHECK_ICON =
  '<svg class="Checkbox__checkboxIcon--yvev2" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m5.83 13s-.02 0-.02 0c-.24 0-.46-.12-.61-.31l-3.03-3.9c-.27-.35-.21-.85.14-1.12s.85-.21 1.12.14l2.43 3.13 6.73-7.67c.29-.33.8-.37 1.13-.07.33.29.37.8.07 1.13l-7.37 8.4c-.15.17-.37.27-.6.27z" fill="currentColor"/></svg>';

/** "My Newsletters": the user's subscriptions, with the same item markup. */
function renderMyNewsletters(root: HTMLElement, state: State) {
  const empty = $(root, ".SubscriptionView__emptyData--w8s1e, .clone-my-newsletters");
  if (!empty) return;
  const names = state.newsletters ?? [];
  const host = empty.classList.contains("clone-my-newsletters") ? empty : null;
  if (!names.length) {
    if (host) host.outerHTML = host.dataset.empty ?? "";
    return;
  }
  const html = `<div class="clone-my-newsletters"><div class="SubscriptionBlock__root--n9Lgl"><ul class="SubscriptionList__root--hRfCr">${names
    .map(
      (name) => `<li class="SubscriptionItem__root--nMHnn fontRegular"><div class="Checkbox__mainStyleRoot--ap4cu"><label class="Checkbox__checkbox--inzaV SubscriptionItem__label--kNGtQ"><input class="Checkbox__checkboxInput--GufIV" type="checkbox" checked><div class="Checkbox__checkboxBox--qlKk_" role="checkbox" aria-checked="true">${CHECK_ICON}</div><span class="Body__root--FCOOV Checkbox__checkboxLabel--s2gGG Body__body-s--Qs841 Body__color--Aj694"><span class="Body__root--FCOOV SubscriptionItem__text--N3sFS Body__body-s--Qs841 Body__color--Aj694">${esc(name)}</span></span></label></div></li>`
    )
    .join("")}</ul></div><div class="SubscriptionCTA__controlsWrapper--2Xolx"><button class="Button__button--Dgp43 SubscriptionCTA__submitButton--QePQk Button__l--wew_t Button__primary--JIEDv"><span>Save</span></button><button class="Button__button--Dgp43 Button__l--wew_t Button__secondary--XGWwY"><span>Reset</span></button></div></div>`;
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  const node = wrap.firstElementChild as HTMLElement;
  node.dataset.empty = host?.dataset.empty ?? empty.outerHTML;
  empty.replaceWith(node);
}

function fillNewsletters(root: HTMLElement, state: State) {
  renderMyNewsletters(root, state);
  const chosen = new Set(state.newsletters ?? []);
  for (const input of newsletterItems(root)) {
    input.checked = chosen.has(newsletterName(input));
    syncCheckbox(input);
  }
  syncSelectAll(root);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export default function DashboardLive({ section, children }: { section: string; children: ReactNode }) {
  const { account, ready, profile, reloadProfile } = useAuth();
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const [interestsOpen, setInterestsOpen] = useState(false);
  const [interests, setInterests] = useState<string[]>([]);
  const data = useRef<{ saved: Saved[]; state: State; trials: Trial[] }>({ saved: [], state: {}, trials: [] });

  // Load the user's data and fill the page.
  useEffect(() => {
    const root = rootRef.current;
    if (!account || !root) return;
    let cancelled = false;

    async function load() {
      const [summary, saved, state, trials, chosen] = await Promise.all([
        section === "overview" ? api<{ trials: { active: number }; newsletters: number; saved: number; marketing: number; recent: number }>("/me/summary", { auth: true }).catch(() => null) : null,
        api<Saved[]>("/me/saved", { auth: true }).catch(() => [] as Saved[]),
        api<State>("/me/state", { auth: true }).catch(() => ({}) as State),
        section === "trials" ? api<Trial[]>("/me/trials", { auth: true }).catch(() => [] as Trial[]) : Promise.resolve([] as Trial[]),
        api<{ products: string[] }>("/profile/interests", { auth: true }).then((r) => r.products).catch(() => [] as string[]),
      ]);
      if (cancelled || !root) return;
      data.current = { saved, state, trials };
      await fillSlides(root, section === "overview" ? "dashboard" : `dashboard/${section}`);
      if (cancelled) return;
      setInterests(chosen);
      renderInterests(root, chosen);
      markSaved(root, saved);
      if (summary) {
        setTileCount(root, "Free trials", summary.trials.active, 0);
        setTileCount(root, "Newsletters", summary.newsletters, 0);
        setTileCount(root, "Saved items", summary.saved, 0);
        setTileCount(root, "Marketing preferences", summary.marketing, 0);
        consentTiles(root, state, summary.recent);
      }
      if (section === "saved-items") renderSavedPage(root, saved);
      if (section === "recently-viewed") renderRecentPage(root, state, saved);
      if (section === "trials") renderTrials(root, trials);
      if (section === "marketing-preferences" && profile) fillMarketing(root, state, profile);
      if (section === "newsletters-group") fillNewsletters(root, state);
      layoutSliders(root);
    }
    load();
    const onChange = () => load();
    window.addEventListener("sap-live-change", onChange);
    return () => {
      cancelled = true;
      window.removeEventListener("sap-live-change", onChange);
    };
  }, [account, section, profile]);

  // One delegated handler for every control on the page.
  useEffect(() => {
    const root = rootRef.current;
    if (!account || !root) return;

    async function patchState(patch: Partial<State>) {
      data.current.state = { ...data.current.state, ...patch };
      await api("/me/state", { method: "PATCH", body: { data: patch }, auth: true });
    }

    async function toggleSave(btn: HTMLElement) {
      const { title, url } = tileOf(btn);
      if (!title) return;
      const existing = data.current.saved.find((s) => s.title === title);
      try {
        if (existing) await api(`/me/saved/${existing.id}`, { method: "DELETE", auth: true });
        else await api("/me/saved", { body: { title, url }, auth: true });
        toast(root!, existing ? `Removed from your saved items: ${title}` : `Saved for later: ${title}`);
        notifyChange();
      } catch (err) {
        toast(root!, (err as Error).message, true);
      }
    }

    async function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement;

      if (!target.closest(".choices")) closeChoices();

      const save = target.closest<HTMLElement>(".SaveForLaterLink__root--PF2Cw");
      if (save) {
        event.preventDefault();
        await toggleSave(save);
        return;
      }

      const interestsLink = target.closest<HTMLAnchorElement>('a[href="#interests-modal"]');
      if (interestsLink) {
        event.preventDefault();
        setInterestsOpen(true);
        return;
      }

      const consent = target.closest<HTMLAnchorElement>('a[href="#"]');
      if (consent && /cookie consent/i.test(consent.textContent ?? "")) {
        event.preventDefault();
        await patchState({ functionalCookies: true });
        toast(root!, "Functional cookies accepted.");
        notifyChange();
        return;
      }

      const tab = target.closest<HTMLElement>(".Tab__tab--aLT5w");
      if (tab) {
        activateTab(tab);
        layoutSliders(root!);
        return;
      }

      const nav = target.closest<HTMLElement>('[aria-label="Previous slide"], [aria-label="Next slide"]');
      const dot = target.closest<HTMLElement>(".PaginationItem__dot--O7iKE");
      if (nav || dot) {
        const host = (nav ?? dot)!.closest(".FullView__fullViewWrapper--Q80s9, .recommendationsUI2020") ?? root!;
        const swiper = $(host, ".TilesSlider__swiper--qv87R");
        if (swiper) {
          event.preventDefault();
          const current = Number(swiper.dataset.index ?? 0);
          const index = dot ? $$(host, ".PaginationItem__dot--O7iKE").indexOf(dot) : current + (nav!.getAttribute("aria-label") === "Next slide" ? 1 : -1);
          goToSlide(swiper, index);
          return;
        }
      }

      const loadMore = target.closest<HTMLAnchorElement>(".LoadMoreButton__root--sbDFu");
      if (loadMore) {
        event.preventDefault();
        const more = (root as HTMLElement & { _more?: string[] })._more ?? [];
        const list = $(root!, ".WhatsNew__itemsContainer--KcY30");
        if (list && more.length) {
          list.insertAdjacentHTML("beforeend", more.splice(0, 10).join(""));
          markSaved(root!, data.current.saved);
        }
        if (!more.length) loadMore.style.display = "none";
        return;
      }

      const endTrial = target.closest<HTMLElement>("[data-clone-end-trial]");
      if (endTrial) {
        await api(`/me/trials/${endTrial.dataset.cloneEndTrial}`, { method: "DELETE", auth: true });
        toast(root!, "Your trial has ended.");
        notifyChange();
        return;
      }

      // Opening a recommended trial, course or event also records it.
      const tileLink = target.closest<HTMLAnchorElement>("a.Tile__link--EiSP2");
      if (tileLink) {
        const { title } = tileOf(tileLink);
        const kind = section === "trials" ? "trials" : section === "learnings" ? "learnings" : section === "events" ? "events" : null;
        if (kind && title) {
          const body = kind === "learnings" ? { title, kind: tileLink.closest("#item_recomendation_tutorials") ? "tutorial" : "course" } : { title };
          api(`/me/${kind}`, { body, auth: true }).then(notifyChange).catch(() => {});
        }
        return;
      }

      // form.io dropdowns (Choices.js)
      const option = target.closest<HTMLElement>(".choices__item--choice");
      if (option) {
        event.preventDefault();
        const choices = option.closest<HTMLElement>(".choices")!;
        setChoice(choices, clean(option.textContent));
        closeChoices();
        return;
      }
      const choices = target.closest<HTMLElement>(".choices");
      if (choices && !target.closest(".choices__input--cloned")) {
        const open = !choices.classList.contains("is-open");
        closeChoices(choices);
        choices.classList.toggle("is-open", open);
        choices.classList.toggle("is-focused", open);
        choices.setAttribute("aria-expanded", String(open));
        $(choices, ".choices__list--dropdown")?.classList.toggle("is-active", open);
        if (open) $<HTMLInputElement>(choices, ".choices__input--cloned")?.focus();
        return;
      }

      const ctas = target.closest<HTMLElement>(".SubscriptionCTA__controlsWrapper--2Xolx");
      const ctaButton = target.closest<HTMLButtonElement>("button");
      if (ctas && ctaButton) {
        event.preventDefault();
        const items = newsletterItems(root!);
        if (ctaButton.classList.contains("SubscriptionCTA__submitButton--QePQk")) {
          const onPage = new Set(items.map(newsletterName));
          const kept = (data.current.state.newsletters ?? []).filter((n) => !onPage.has(n));
          const chosen = items.filter((i) => i.checked).map(newsletterName);
          ctaButton.disabled = true;
          try {
            await patchState({ newsletters: [...kept, ...chosen] });
            toast(root!, "Your newsletter subscriptions have been saved.");
            notifyChange();
          } catch (err) {
            toast(root!, (err as Error).message, true);
          } finally {
            ctaButton.disabled = false;
          }
        } else {
          fillNewsletters(root!, data.current.state);
        }
        return;
      }

      const submit = target.closest<HTMLButtonElement>("#formEngine #submit");
      if (submit) {
        event.preventDefault();
        const form = $(root!, "#formEngine")!;
        const { marketing, extra, profile: fields } = readMarketing(form);
        submit.disabled = true;
        try {
          await patchState({ marketing, marketingExtra: extra });
          if (Object.keys(fields).length) await api("/profile", { method: "PATCH", body: fields, auth: true });
          await reloadProfile();
          toast(root!, "Your marketing preferences have been saved.");
          notifyChange();
        } catch (err) {
          toast(root!, (err as Error).message, true);
        } finally {
          submit.disabled = false;
        }
      }
    }

    function onInput(event: Event) {
      const input = event.target as HTMLInputElement;
      // Search inside an open dropdown.
      if (input.classList.contains("choices__input--cloned")) {
        const q = input.value.trim().toLowerCase();
        for (const opt of $$(input.closest(".choices")!, ".choices__item--choice")) {
          opt.style.display = !q || clean(opt.textContent).toLowerCase().includes(q) ? "" : "none";
        }
      }
    }

    async function onChange(event: Event) {
      const input = event.target as HTMLInputElement;
      if (input.type === "radio" && input.closest("#formEngine")) {
        for (const r of $$<HTMLInputElement>(input.closest('[role="radiogroup"]') ?? root!, 'input[type="radio"]')) {
          r.closest(".form-check")?.classList.toggle("radio-selected", r.checked);
        }
      }
      if (input.type === "checkbox" && section === "newsletters-group") {
        if (input === selectAllBox(root!)) {
          for (const item of newsletterItems(root!)) {
            item.checked = input.checked;
            syncCheckbox(item);
          }
        }
        syncCheckbox(input);
        syncSelectAll(root!);
      }
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeChoices();
    }

    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => layoutSliders(root!));
    };

    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      root.removeEventListener("change", onChange);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [account, section, reloadProfile]);

  if (!ready) return <div className="account-loading">Loading your SAP account…</div>;
  if (!account) return <AccountGate path={pathname} />;

  return (
    <>
      <div ref={rootRef} className="clone-dashboard">
        {children}
      </div>
      {interestsOpen && (
        <InterestsDialog
          initial={interests}
          onClose={() => setInterestsOpen(false)}
          onSaved={(next) => {
            setInterests(next);
            if (rootRef.current) renderInterests(rootRef.current, next);
            setInterestsOpen(false);
            toast(rootRef.current!, "Your interests have been saved.");
            notifyChange();
          }}
        />
      )}
    </>
  );
}
