"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { CONTACT_FLYOUT_CONTENT } from "@/data/contact-flyout";
import {
  closeContactOverlays,
  handleContactOverlayClick,
  handleContactOverlaySubmit,
  openCallForm,
  openJouleChat,
} from "@/lib/contact-overlays";
import VIDEO_SOURCES from "@/data/video-sources.json";
import { handleSliderClick, layoutSliders } from "@/lib/captured-slider";
import {
  closeCapturedChoices,
  handleCapturedFormClick,
  handleCapturedFormInput,
  handleCapturedFormKeyDown,
} from "@/lib/captured-forms";
import { closeLightbox, handleLightboxClick } from "@/lib/captured-lightbox";
import {
  closeTableDropdown,
  handleUdexTableClick,
  handleUdexTableInput,
  handleUdexSearchKeyDown,
  handleUdexTableSubmit,
  initUdexTables,
} from "@/lib/captured-udex-table";

// A captured page has sap.com's finished DOM and CSS but none of the
// JavaScript that drives it. This restores what that JavaScript does, by
// toggling the same classes sap.com toggles, so the captured CSS animates
// exactly as on the live site:
//   - embedded video players (play button -> HLS player with subtitles)
//   - tabs / vertical tabs
//   - FAQ accordions
//   - secondary navigation dropdowns and the breadcrumb dropdown
//   - card sliders (src/lib/captured-slider.ts)
//   - the floating "Contact us" side panel
//   - scroll-linked overlay scrollbars

type ScrollTimelineConstructor = new (options: {
  source: Element;
  axis: "x" | "y";
}) => AnimationTimeline;

type VideoJsPlayer = {
  addClass: (className: string) => void;
  dispose: () => void;
  play: () => Promise<unknown> | void;
};

type VideoJsFactory = (
  element: HTMLVideoElement,
  options: Record<string, unknown>
) => VideoJsPlayer;

// asset id (the play link's data-asset-id) -> HLS stream and subtitle tracks
// ("lang;label;url"), from each page's sap.com page model.
const VIDEOS = VIDEO_SOURCES as Record<string, { src: string; tracks: string[]; poster?: string }>;

const VIDEO_OPTIONS = JSON.stringify({
  poster: "",
  disablePictureInPicture: true,
  html5: { vhs: { limitRenditionByPlayerDimensions: false, enableLowInitialPlaylist: false } },
  crossOrigin: "anonymous",
  userActions: { hotkeys: true },
  controls: true,
});

const TAB_ACTIVE = "Tabs__active--ECNLz";
const VERTICAL_ACTIVE = "VerticalTabs__active--quRB8";
const ACCORDION_ACTIVE = "AccordionItemCommon__active--OpHr3";

const animatedBars = new WeakSet<Element>();

// sap.com's React components switch to smaller variants below its 1280 / 980 /
// 640px breakpoints by re-rendering with other classes. Captured pages hold the
// desktop render, so swap the same classes. Recorded by comparing live pages
// at 1440px with 1100, 768 and 375px.
type ResponsiveRule = { max: number; el: string; remove: string[]; add: string[] };
const RESPONSIVE_RULES: ResponsiveRule[] = [
  { max: 1279, el: "NavigationLinkList__root--Ew3VD", remove: ["NavigationLinkList__large--Weh4X"], add: ["NavigationLinkList__small--stkH3"] },
  { max: 1279, el: "NavigationLink__root--GjMXX", remove: ["NavigationLink__large--IbWzF"], add: ["NavigationLink__small--aF_E5"] },
  { max: 1279, el: "NavigationLink__icon--K0TIO", remove: ["NavigationLink__large--IbWzF"], add: ["NavigationLink__small--aF_E5"] },
  {
    max: 1279,
    el: "NavigationLink__label--Tc5li",
    remove: ["Headline__root--lKpRX", "Headline__headline-xxs--MKrVj", "Headline__medium--irDyM"],
    add: ["Body__root--FCOOV", "Body__body-s--Qs841"],
  },
  { max: 1279, el: "TilePromoItem__headline--TVisb", remove: ["Headline__headline-s--cO80X"], add: ["Headline__headline-xs--Stfad"] },
  { max: 1279, el: "Tabs__buttonWrapper--Zg5HE", remove: ["Tabs__hidden--igrBL"], add: [] },
  { max: 1279, el: "Flyout__opener--i_uwb", remove: [], add: ["Flyout__square--vZfjv"] },
  { max: 979, el: "TilePromoItem__button--lZicU", remove: ["Button__l--wew_t"], add: ["Button__m--_yNbO"] },
  { max: 979, el: "TextItem__title--fbWFy", remove: ["Headline__headline-xxs--MKrVj"], add: ["Headline__headline-xxxs--ix9XF"] },
  { max: 639, el: "Flyout__opener--i_uwb", remove: [], add: ["Flyout__mobile--QEmEQ"] },
];
const RESPONSIVE_BREAKPOINTS = [...new Set(RESPONSIVE_RULES.map((rule) => rule.max))];

// Sizes sap.com's scripts compute from the current width (captured pages hold
// the values computed at the capture's width):
//   - card image boxes ("several boxes") get min-height from their width and
//     the image's aspect ratio
//   - the image placeholder a tab shows under its title on phones and tablets
//     is sized to the tab's width at 16:9
// Images captured before they loaded keep sap.com's "not loaded" class, which
// hides them; sap.com removes it on load.
function revealLoadedImages() {
  document
    .querySelectorAll<HTMLImageElement>(".captured-page img.Image__imageNotLoaded--pmYvl")
    .forEach((img) => {
      const reveal = () => img.classList.remove("Image__imageNotLoaded--pmYvl");
      if (img.complete && img.naturalWidth) reveal();
      else img.addEventListener("load", reveal, { once: true });
    });
}

function applyComputedSizes() {
  document
    .querySelectorAll<HTMLElement>(".captured-page .LayoutItems__root--txMzu")
    .forEach((layout) => {
      // One min-height for every card in the layout: the tallest image as
      // rendered there (an image is never upscaled past its rendition width),
      // so logo cards share the cover images' box.
      const boxes = [...layout.querySelectorAll<HTMLElement>("[class*='VisualContent__severalBoxes']")];
      if (!boxes.length) return;
      const images = boxes
        .map((box) => box.querySelector<HTMLImageElement>("img:not(.Image__placeholder--Oj7M3)"))
        .filter((img): img is HTMLImageElement => !!img);
      const size = () => {
        // The image's own rendered height (covers scale with the card, logos
        // keep their fixed CSS height).
        const heights = images.filter((img) => img.naturalWidth).map((img) => img.getBoundingClientRect().height);
        const height = heights.length ? Math.max(...heights) : 0;
        boxes.forEach((box) => {
          box.style.minHeight = height ? `${height}px` : "";
        });
      };
      size();
      images.forEach((img) => {
        if (!img.complete) img.addEventListener("load", size, { once: true });
      });
    });
  // Embedded video previews: a thumbnail that was still a lazy placeholder
  // at capture time gets the video's poster (sap.com loads it on scroll),
  // and the play button is sized to 20% of the preview's height.
  document
    .querySelectorAll<HTMLElement>(".captured-page .EmbeddedVideoPlayer__videoWrapper--aQeot")
    .forEach((wrapper) => {
      const link = wrapper.querySelector<HTMLAnchorElement>("a[data-react-embedded-video]");
      const poster = VIDEOS[link?.dataset.assetId ?? ""]?.poster;
      const placeholder = link?.querySelector<HTMLElement>(".Image__placeholderWrapper--bvUrM");
      if (link && poster && placeholder && !link.querySelector("img:not(.Image__placeholder--Oj7M3)")) {
        // sap.com's renditions of the poster for each breakpoint (the same
        // crops its other card images use).
        const rendition = (size: string) =>
          `${poster}/_jcr_content/renditions/original.adapt.${size}.false.false.false.false.jpg`;
        placeholder.outerHTML =
          `<div class="Image__wrapper--g1IpI"><div><picture class="Image__pictureAlignment--ceI11" style="position: static;">` +
          `<source srcset="${rendition("361_203")}, ${rendition("722_406")} 2x" media="(max-width: 639px)">` +
          `<source srcset="${rendition("883_455")}" media="(max-width: 979px)">` +
          `<img loading="lazy" class="EmbeddedVideoPlayer__videoImage--vzpAn" src="${rendition("568_319")}" ` +
          `srcset="${rendition("568_319")}, ${rendition("1136_638")} 2x" alt=""></picture></div></div>`;
        link.querySelector("img")?.addEventListener("load", () => window.dispatchEvent(new Event("resize")), { once: true });
      }
      const icon = wrapper.querySelector<HTMLElement>("[class*='EmbeddedVideoPlayer__playIcon']");
      const height = wrapper.getBoundingClientRect().height;
      if (icon && height) {
        const size = `${height * 0.2}px`;
        icon.style.fontSize = size;
        icon.style.width = size;
        icon.style.height = size;
      }
    });
  // Stacked promo tiles: the desktop render sets two columns
  // (width: calc(50% - 24px)); below 980px sap.com renders them full width.
  const narrow = window.innerWidth < 980;
  document
    .querySelectorAll<HTMLElement>('.captured-page .VerticalTilePromo__root--k3TZx > [data-component-name="TilePromoItem"]')
    .forEach((tile) => {
      if (tile.dataset.desktopWidth === undefined) tile.dataset.desktopWidth = tile.style.width;
      tile.style.width = narrow ? "100%" : tile.dataset.desktopWidth;
    });
  document
    .querySelectorAll<HTMLImageElement>(".captured-page .Tabs__tabContent--kBDJk img.Image__placeholder--Oj7M3")
    .forEach((img) => {
      const width = img.closest<HTMLElement>(".Tabs__tabContent--kBDJk")?.offsetWidth ?? 0;
      if (!width) return;
      img.style.width = `${width}px`;
      img.style.height = `${(width * 9) / 16}px`;
    });
}

function applyResponsiveVariants() {
  const width = window.innerWidth;
  for (const rule of RESPONSIVE_RULES) {
    const active = width <= rule.max;
    document.querySelectorAll<HTMLElement>(`.captured-page .${rule.el}`).forEach((element) => {
      // Only touch elements that carry the desktop variant (or this rule's swap).
      const hasDesktop = rule.remove.every((c) => element.classList.contains(c));
      const hasSmall = rule.add.length > 0 && rule.add.every((c) => element.classList.contains(c));
      if (active && (hasDesktop || !rule.remove.length)) {
        element.classList.remove(...rule.remove);
        element.classList.add(...rule.add);
      } else if (!active && (hasSmall || !rule.add.length)) {
        element.classList.remove(...rule.add);
        element.classList.add(...rule.remove);
      }
    });
  }
}

export default function CapturedRuntimeEnhancer() {
  const pathname = usePathname();
  const animationsRef = useRef<Animation[]>([]);
  const playersRef = useRef<VideoJsPlayer[]>([]);

  // Per page: scroll-linked scrollbars, and a video named in ?video=.
  // useLayoutEffect: apply responsive variants + reveal images + sizes before
  // first paint so the captured CSS doesn't visibly flip (reduces CLS/FOUC).
  useLayoutEffect(() => {
    let frame = 0;
    let timer = 0;

    const attachScrollAnimations = () => {
      const ScrollTimeline = (
        window as unknown as { ScrollTimeline?: ScrollTimelineConstructor }
      ).ScrollTimeline;
      if (!ScrollTimeline || typeof KeyframeEffect === "undefined") return;

      document.querySelectorAll<HTMLElement>(".os-scrollbar").forEach((bar) => {
        if (animatedBars.has(bar)) return;
        const host =
          bar.parentElement?.closest<HTMLElement>('[data-overlayscrollbars="host"]') ??
          bar.parentElement;
        const source = host?.querySelector<HTMLElement>("[data-overlayscrollbars-viewport]");
        if (!source) return;

        const axis = bar.classList.contains("os-scrollbar-horizontal") ? "x" : "y";
        const effect = new KeyframeEffect(
          bar,
          [{ "--os-scroll-percent": "0" }, { "--os-scroll-percent": "1" }] as Keyframe[],
          { duration: "auto", easing: "linear" }
        );
        const animation = new Animation(
          effect,
          new ScrollTimeline({ source, axis }) as unknown as AnimationTimeline
        );
        animation.play();
        animatedBars.add(bar);
        animationsRef.current.push(animation);
      });
    };

    revealLoadedImages();
    // Responsive variants: now, and whenever the window crosses a breakpoint.
    applyResponsiveVariants();
    const queries = RESPONSIVE_BREAKPOINTS.map((max) => window.matchMedia(`(max-width: ${max}px)`));
    queries.forEach((query) => query.addEventListener("change", applyResponsiveVariants));
    // Width-derived sizes: after the variants apply, and on every resize.
    let sizeFrame = 0;
    const onResize = () => {
      window.cancelAnimationFrame(sizeFrame);
      sizeFrame = window.requestAnimationFrame(() => {
        layoutSliders();
        applyComputedSizes();
      });
    };
    onResize();
    window.addEventListener("resize", onResize);

    // If React re-creates the captured markup (e.g. recovering from a
    // hydration mismatch), the fresh copy has the desktop classes and sizes
    // again: re-apply everything once the DOM settles.
    let settleTimer = 0;
    const reapply = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        revealLoadedImages();
        applyResponsiveVariants();
        layoutSliders();
        applyComputedSizes();
        initUdexTables();
      }, 120);
    };
    const observer = new MutationObserver((records) => {
      if (records.some((record) => [...record.addedNodes].some((node) => node instanceof HTMLElement && node.childElementCount > 0))) {
        reapply();
      }
    });
    document.querySelectorAll(".captured-page").forEach((page) => observer.observe(page, { childList: true, subtree: true }));
    const pageParent = document.querySelector(".captured-page")?.parentElement;
    if (pageParent) observer.observe(pageParent, { childList: true });

    frame = window.requestAnimationFrame(() => {
      attachScrollAnimations();
      showGroupTab(window.location.hash.replace(/^#/, ""));
      initUdexTables();
      // sap.com links straight to a playing video with ?video=<asset id>.
      const queryId = new URLSearchParams(window.location.search).get("video");
      if (!queryId) return;
      const anchor = [...document.querySelectorAll<HTMLAnchorElement>("a[data-react-embedded-video]")]
        .find((item) => item.dataset.assetId === queryId);
      // Let React finish hydrating the captured body before replacing any of it.
      if (anchor) timer = window.setTimeout(() => openVideo(anchor, playersRef.current), 500);
    });

    return () => {
      queries.forEach((query) => query.removeEventListener("change", applyResponsiveVariants));
      window.removeEventListener("resize", onResize);
      observer.disconnect();
      window.clearTimeout(settleTimer);
      window.cancelAnimationFrame(sizeFrame);
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      animationsRef.current.forEach((animation) => animation.cancel());
      animationsRef.current = [];
      playersRef.current.forEach((player) => player.dispose());
      playersRef.current = [];
    };
  }, [pathname]);

  // Click behaviour: one delegated listener for every captured page.
  useEffect(() => {
    const closePopovers = (except?: Element | null) => {
      document
        .querySelectorAll<HTMLElement>(
          ".captured-page .dropdown-nested-nav-tabs-btn.open, .captured-page .dropdown-breadcrumbs-btn.open"
        )
        .forEach((button) => {
          if (button === except) return;
          setPopover(button, false);
        });
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (handleContactOverlayClick(target, event)) return;
      if (handleUdexTableClick(event)) return;
      const headerJoule = target.closest<HTMLElement>("#askJouleProxy");
      if (headerJoule) {
        event.preventDefault();
        openJouleChat();
        return;
      }

      // The captured footer renders its Ask Joule item as a role=link span
      // inside an advisor column (not the #askJouleProxy button above).
      const footerJoule = target.closest<HTMLElement>(".advisor");
      if (footerJoule?.textContent?.trim() === "Ask Joule") {
        event.preventDefault();
        openJouleChat();
        return;
      }

      if (handleCapturedFormClick(target, event)) return;
      if (handleLightboxClick(target, event)) return;

      if (!target.closest(".captured-page")) {
        closePopovers();
        closeEventFilterMenus();
        closeUdexSecondaryMenus();
        return;
      }
      if (handleUdexSecondaryNav(event)) return;
      if (handleCommunityEventFilters(target, event)) return;

      // Embedded video: replace the poster with the player.
      const videoLink = target.closest<HTMLAnchorElement>("a[data-react-embedded-video]");
      if (videoLink && VIDEOS[videoLink.dataset.assetId ?? ""]) {
        event.preventDefault();
        event.stopPropagation();
        openVideo(videoLink, playersRef.current);
        return;
      }

      // Card sliders: pagination and the phone "Filter & Sort" button.
      if (handleSliderClick(target)) {
        event.preventDefault();
        return;
      }

      const groupTab = target.closest<HTMLButtonElement>("[data-group-tab]");
      if (groupTab) {
        event.preventDefault();
        const id = groupTab.dataset.groupTab || "activity";
        showGroupTab(id);
        const nextHash = `#${id}`;
        if (window.location.hash !== nextHash) history.replaceState(null, "", nextHash);
        return;
      }

      // Tabs and vertical tabs.
      const tabButton = target.closest<HTMLButtonElement>(".Tabs__tabButton--LoQ0y");
      if (tabButton) {
        activateTab(tabButton);
        return;
      }

      // FAQ accordion.
      const opener = target.closest<HTMLButtonElement>(".AccordionItemCommon__opener--jl1dQ");
      const accordionItem = opener?.closest<HTMLElement>('[role="listitem"]');
      if (opener && accordionItem) {
        event.preventDefault();
        const open = opener.getAttribute("aria-expanded") !== "true";
        accordionItem.classList.toggle(ACCORDION_ACTIVE, open);
        opener.setAttribute("aria-expanded", String(open));
        return;
      }

      // Partner reviews: "Show more" / "Show less" (the CSS keys off .truncated).
      const reviewToggle = target.closest<HTMLElement>(".product-reviews__review__more, .product-reviews__review__less");
      const reviewText = reviewToggle?.closest<HTMLElement>(".product-reviews__review__text");
      if (reviewToggle && reviewText) {
        event.preventDefault();
        const expand = reviewToggle.classList.contains("product-reviews__review__more");
        reviewText.classList.toggle("truncated", !expand);
        reviewText.querySelector(".product-reviews__review__more")?.setAttribute("aria-hidden", String(expand));
        reviewText.querySelector(".product-reviews__review__less")?.setAttribute("aria-hidden", String(!expand));
        return;
      }

      // Secondary navigation and breadcrumb dropdowns.
      const dropdown = target.closest<HTMLElement>(
        ".dropdown-nested-nav-tabs-btn, .dropdown-breadcrumbs-btn"
      );
      if (dropdown) {
        const open = !dropdown.classList.contains("open");
        closePopovers(dropdown);
        setPopover(dropdown, open);
        return;
      }
      if (!target.closest(".dropdown-nested-nav-tabs-popover, .dropdown-breadcrumbs-popover")) {
        closePopovers();
      }

      const contactAction = target.closest<HTMLElement>("[data-contact-action]");
      if (contactAction) {
        event.preventDefault();
        closeFlyout();
        if (contactAction.dataset.contactAction === "joule") openJouleChat();
        if (contactAction.dataset.contactAction === "call") openCallForm();
        return;
      }

      // Floating "Contact us" button.
      const flyoutOpener = target.closest<HTMLElement>(".Flyout__opener--i_uwb");
      if (flyoutOpener) {
        toggleFlyout(flyoutOpener);
        return;
      }
      if (!target.closest(".Flyout__content--opPgp")) closeFlyout();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (handleCapturedFormKeyDown(event)) return;
      if (handleUdexSearchKeyDown(event)) return;
      if (event.key !== "Escape") return;
      if (closeLightbox()) return;
      closeCapturedChoices();
      closeTableDropdown();
      closePopovers();
      closeFlyout();
      closeContactOverlays();
      closeEventFilterMenus();
    };

    const onInput = (event: Event) => {
      const input = event.target;
      if (handleCapturedFormInput(input)) return;
      if (handleUdexTableInput(event)) return;
      if (input instanceof HTMLInputElement && input.closest(".custom-event-content")) {
        filterEventMenu(input);
      }
    };

    const onSubmit = (event: Event) => {
      if (handleUdexTableSubmit(event)) return;
      handleContactOverlaySubmit(event);
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("input", onInput);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("input", onInput);
      document.removeEventListener("submit", onSubmit);
      closeTableDropdown();
    };
  }, []);

  return null;
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  "united states": ["usa", "u.s.", "u.s.a."],
  germany: ["deutschland"],
  mexico: ["méxico"],
  poland: ["polska"],
  brazil: ["brasil"],
  japan: ["日本"],
  spain: ["españa"],
  netherlands: ["nederland"],
  switzerland: ["schweiz", "suisse"],
  austria: ["österreich"],
};

function eventControls(): HTMLElement | null {
  return document.querySelector(".custom-events-controls-container");
}

type UdexNavEntry = {
  title?: string;
  path?: string;
  items?: { title?: string; path?: string }[];
};

function closeUdexSecondaryMenus(except?: HTMLElement) {
  document.querySelectorAll("udex-secondary-navigation-item").forEach((node) => {
    if (!(node instanceof HTMLElement) || node === except) return;
    node.removeAttribute("is-open");
    node.shadowRoot?.querySelector(".udex-secondary-navigation__dropdown")?.remove();
    node.shadowRoot?.querySelector("button")?.setAttribute("aria-expanded", "false");
  });
}

function handleUdexSecondaryNav(event: MouseEvent): boolean {
  const button = event.composedPath().find((node): node is HTMLButtonElement => {
    return (
      node instanceof HTMLButtonElement &&
      node.classList.contains("udex-secondary-navigation__item") &&
      node.getAttribute("aria-haspopup") === "true"
    );
  });
  if (!button) {
    const insideMenu = event.composedPath().some((node) => {
      return node instanceof HTMLElement && node.classList.contains("udex-secondary-navigation__dropdown");
    });
    if (!insideMenu) closeUdexSecondaryMenus();
    return false;
  }

  const root = button.getRootNode();
  const host = root instanceof ShadowRoot ? root.host : null;
  if (!(host instanceof HTMLElement) || host.hasAttribute("_is-mobile-menu-opener")) return false;

  const tree = host.getRootNode();
  const nav = tree instanceof ShadowRoot ? tree.host : host.closest("udex-secondary-navigation");
  let entries: UdexNavEntry[] = [];
  try {
    entries = JSON.parse(nav?.getAttribute("nav-items") || "[]") as UdexNavEntry[];
  } catch {
    return false;
  }
  const label = (button.textContent || "").replace(/\s+/g, " ").trim();
  const entry = entries.find((item) => item.title === label);
  const links = entry?.items?.filter((item) => item.title && item.path) ?? [];
  if (!links.length || !host.shadowRoot) return false;

  event.preventDefault();
  const open = host.hasAttribute("is-open");
  closeUdexSecondaryMenus();
  if (open) return true;

  const menu = document.createElement("div");
  menu.className = "udex-secondary-navigation__dropdown";
  const list = document.createElement("ul");
  list.className = "udex-secondary-navigation__dropdown-list";
  for (const item of links) {
    const row = document.createElement("li");
    const link = document.createElement("a");
    link.className = "udex-secondary-navigation__dropdown-item";
    link.href = item.path || "#";
    link.textContent = item.title || "";
    link.style.cssText =
      "display:flex;padding:12px 16px;color:#223548;font-size:14px;line-height:1.1;text-decoration:none;font-family:\"72 Brand Variable\",Arial,Helvetica,sans-serif;";
    link.addEventListener("mouseenter", () => {
      link.style.color = "#0057D2";
    });
    link.addEventListener("mouseleave", () => {
      link.style.color = "#223548";
    });
    row.appendChild(link);
    list.appendChild(row);
  }
  menu.appendChild(list);
  host.shadowRoot.appendChild(menu);
  host.setAttribute("is-open", "");
  button.setAttribute("aria-expanded", "true");
  return true;
}

function closeEventFilterMenus() {
  document.querySelectorAll<HTMLElement>(".custom-event-content").forEach((panel) => {
    panel.style.display = "none";
  });
  document.querySelectorAll<HTMLElement>(".event-dropdown").forEach((button) => {
    button.setAttribute("aria-expanded", "false");
  });
}

function filterEventMenu(input: HTMLInputElement) {
  const panel = input.closest(".custom-event-content");
  if (!panel) return;
  const query = input.value.trim().toLowerCase();
  panel.querySelectorAll<HTMLElement>("li.searchable").forEach((row) => {
    const text = row.textContent?.toLowerCase() ?? "";
    row.style.display = !query || text.includes(query) ? "" : "none";
  });
  input.parentElement?.querySelector("button")?.classList.toggle("hidden", query.length === 0);
}

function selectedFilterValues(panelId: string): string[] {
  const panel = document.getElementById(panelId);
  if (!panel) return [];
  return [...panel.querySelectorAll<HTMLAnchorElement>("a.selected[data-value]")]
    .map((anchor) => anchor.dataset.value ?? "")
    .filter(Boolean);
}

function locationMatchesCountry(location: string, countryName: string): boolean {
  const loc = location.toLowerCase();
  const name = countryName.toLowerCase().trim();
  const aliases = [name, ...(COUNTRY_ALIASES[name] ?? [])];
  const tokens = loc.split(/[,，]/).map((part) => part.trim());
  return aliases.some((alias) => {
    if (alias.length <= 3) return tokens.includes(alias);
    return tokens.some((token) => token === alias || token.endsWith(alias)) || loc.includes(alias);
  });
}

function syncEventPills() {
  const list = document.querySelector<HTMLElement>(".custom-pills-container");
  if (!list) return;
  list.querySelectorAll(".event-pill").forEach((pill) => pill.remove());
  const clear = list.querySelector(".custom-clear-all-pill");
  document.querySelectorAll<HTMLElement>(".custom-event-content").forEach((panel) => {
    panel.querySelectorAll<HTMLAnchorElement>("a.selected[data-value]").forEach((anchor) => {
      const value = anchor.dataset.value ?? "";
      if (!value) return;
      const label = anchor.textContent?.trim() ?? value;
      const item = document.createElement("li");
      item.className = "event-pill lia-search-filter-bread-crumb-item";
      const text = document.createElement("span");
      text.className = "lia-search-filter-bread-crumb-link";
      text.textContent = label;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "lia-filter-delete-icon";
      remove.dataset.element = `#${panel.id}`;
      remove.dataset.value = value;
      const sr = document.createElement("span");
      sr.className = "sr-only";
      sr.textContent = `Remove the filter: ${label}`;
      remove.append(sr);
      item.append(text, remove);
      if (clear) list.insertBefore(item, clear);
      else list.append(item);
    });
  });
  if (clear instanceof HTMLElement) clear.style.display = list.querySelector(".event-pill") ? "" : "none";
}

function clearEventFilters() {
  document.querySelectorAll<HTMLElement>(".custom-event-content").forEach((panel) => {
    const all = panel.querySelector<HTMLAnchorElement>('a[data-value=""]');
    panel.querySelectorAll("a[data-value]").forEach((option) => option.classList.remove("selected"));
    if (all) all.classList.add("selected");
  });
  syncEventPills();
  applyEventFilters();
}

function applyEventFilters() {
  const controls = eventControls();
  if (!controls) return;
  const types = selectedFilterValues("typeContent");
  const countries = [...(document.getElementById("countryContent")?.querySelectorAll<HTMLAnchorElement>("a.selected[data-value]") ?? [])]
    .filter((anchor) => anchor.dataset.value)
    .map((anchor) => anchor.textContent?.trim() ?? "");
  const tags = [...(document.getElementById("managedTagContent")?.querySelectorAll<HTMLAnchorElement>("a.selected[data-value]") ?? [])]
    .filter((anchor) => anchor.dataset.value)
    .map((anchor) => (anchor.textContent?.trim() ?? "").toLowerCase());
  const labels = [...(document.getElementById("labelContent")?.querySelectorAll<HTMLAnchorElement>("a.selected[data-value]") ?? [])]
    .filter((anchor) => anchor.dataset.value)
    .map((anchor) => (anchor.textContent?.trim() ?? "").toLowerCase());
  const statuses = selectedFilterValues("statusContent");

  let shown = 0;
  document.querySelectorAll<HTMLElement>(".message-tile-event-container").forEach((tile) => {
    const board = tile.querySelector(".custom-event-postedin a")?.getAttribute("href") ?? "";
    const location = tile.querySelector(".custom-event-location")?.textContent ?? "";
    const statusClass = tile.querySelector(".custom-event-status")?.className ?? "";
    const tileLabels = [...tile.querySelectorAll<HTMLElement>("[data-value-attached]")].map((node) =>
      (node.dataset.valueAttached ?? "").toLowerCase()
    );
    const text = tile.innerText.toLowerCase();
    const typeOk = !types.length || types.some((value) => board.includes(value));
    const countryOk = !countries.length || countries.some((name) => locationMatchesCountry(location, name));
    const tagOk = !tags.length || tags.some((tag) => text.includes(tag));
    const labelOk = !labels.length || labels.some((label) => tileLabels.includes(label));
    const statusOk = !statuses.length || statuses.some((status) => statusClass.includes(status));
    const match = typeOk && countryOk && tagOk && labelOk && statusOk;
    tile.style.display = match ? "" : "none";
    if (match) shown += 1;
  });

  const host = document.querySelector(".message-tile-event-container")?.parentElement;
  let empty = document.getElementById("sap-events-filter-empty");
  if (shown === 0 && host) {
    if (!empty) {
      empty = document.createElement("p");
      empty.id = "sap-events-filter-empty";
      empty.textContent = "No events match the selected filters.";
      host.prepend(empty);
    }
    empty.hidden = false;
  } else if (empty) {
    empty.hidden = true;
  }
}

function chooseEventFilter(anchor: HTMLAnchorElement) {
  const panel = anchor.closest<HTMLElement>(".custom-event-content");
  if (!panel) return;
  const value = anchor.dataset.value ?? "";
  const multi = anchor.classList.contains("square");
  if (!value || !multi) {
    panel.querySelectorAll("a[data-value]").forEach((option) => option.classList.remove("selected"));
    anchor.classList.add("selected");
  } else {
    anchor.classList.toggle("selected");
    const any = [...panel.querySelectorAll<HTMLAnchorElement>("a.square.selected")].some((option) => option.dataset.value);
    const all = panel.querySelector<HTMLAnchorElement>('a[data-value=""]');
    if (any) all?.classList.remove("selected");
    else all?.classList.add("selected");
  }
  syncEventPills();
  applyEventFilters();
}

function handleCommunityEventFilters(target: HTMLElement, event: MouseEvent): boolean {
  if (!eventControls()) return false;

  const dropdown = target.closest<HTMLButtonElement>(".event-dropdown");
  if (dropdown) {
    event.preventDefault();
    const panel = document.getElementById(dropdown.dataset.attached ?? "");
    const willOpen = !panel || panel.style.display === "none";
    closeEventFilterMenus();
    if (panel && willOpen) {
      panel.style.display = "block";
      dropdown.setAttribute("aria-expanded", "true");
    }
    return true;
  }

  const option = target.closest<HTMLAnchorElement>(".custom-event-content a[data-value]");
  if (option) {
    event.preventDefault();
    chooseEventFilter(option);
    return true;
  }

  const clear = target.closest<HTMLButtonElement>(".custom-search-container button");
  if (clear) {
    event.preventDefault();
    const input = clear.parentElement?.querySelector<HTMLInputElement>("input");
    if (input) {
      input.value = "";
      filterEventMenu(input);
      input.focus();
    }
    return true;
  }

  const clearAll = target.closest<HTMLAnchorElement>(".custom-clear-all");
  if (clearAll) {
    event.preventDefault();
    clearEventFilters();
    return true;
  }

  const remove = target.closest<HTMLButtonElement>(".lia-filter-delete-icon");
  if (remove?.dataset.value) {
    event.preventDefault();
    const panel = document.querySelector<HTMLElement>(remove.dataset.element ?? "");
    const anchor = [...(panel?.querySelectorAll<HTMLAnchorElement>("a[data-value]") ?? [])].find(
      (item) => item.dataset.value === remove.dataset.value
    );
    if (anchor?.classList.contains("selected")) chooseEventFilter(anchor);
    return true;
  }

  if (!target.closest(".custom-events-controls-container")) closeEventFilterMenus();
  return false;
}

function showGroupTab(id: string) {
  const root = document.querySelector<HTMLElement>("[data-group-tabs]");
  if (!root) return;
  const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-group-tab]")];
  const panels = [...root.querySelectorAll<HTMLElement>("[data-group-panel]")];
  const selected = tabs.some((tab) => tab.dataset.groupTab === id) ? id : "activity";
  tabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.groupTab === selected)));
  panels.forEach((panel) => panel.classList.toggle("is-active", panel.dataset.groupPanel === selected));
}

function activateTab(button: HTMLButtonElement) {
  const group = button.closest<HTMLElement>(".Tabs__tabs--rRraH");
  if (!group) return;
  const containers = [...group.querySelectorAll<HTMLElement>(".Tabs__tabContainer--G48TE")];
  const index = containers.findIndex((container) => container.contains(button));
  if (index < 0) return;

  containers.forEach((container, itemIndex) => {
    const active = itemIndex === index;
    container
      .querySelectorAll<HTMLElement>(
        ".Tabs__tabWrapper--rwkuF, .Tabs__tabButton--LoQ0y, .Tabs__animationWrapper--WHwdS, .Tabs__tabContent--kBDJk"
      )
      .forEach((element) => element.classList.toggle(TAB_ACTIVE, active));
    container
      .querySelector(".Tabs__tabButton--LoQ0y")
      ?.setAttribute("aria-expanded", String(active));
    container
      .querySelectorAll<HTMLElement>(".Tabs__animationWrapper--WHwdS")
      .forEach((element) => element.setAttribute("aria-hidden", String(!active)));
    container.querySelectorAll<HTMLAnchorElement>("a").forEach((link) => {
      link.tabIndex = active ? 0 : -1;
    });
  });

  // Vertical tabs also show the matching panel beside the list.
  group
    .closest('[data-component-name="VerticalTabs"]')
    ?.querySelectorAll<HTMLElement>(".VerticalTabs__contentWrapper--zYd1a")
    .forEach((wrapper, wrapperIndex) => wrapper.classList.toggle(VERTICAL_ACTIVE, wrapperIndex === index));
}

function setPopover(button: HTMLElement, open: boolean) {
  const popover = button.parentElement?.querySelector<HTMLElement>(
    ":scope > .dropdown-nested-nav-tabs-popover, :scope > .dropdown-breadcrumbs-popover"
  );
  button.classList.toggle("open", open);
  button.setAttribute("aria-expanded", String(open));
  popover?.classList.toggle("open", open);
}

function toggleFlyout(opener: HTMLElement) {
  const container = opener.closest<HTMLElement>(".captured-body") ?? opener.parentElement;
  if (!container) return;
  let portal = container.querySelector<HTMLElement>(":scope > .Flyout__portal--BRmwK");
  if (!portal) {
    // sap.com renders the panel on first open, at the end of the page.
    portal = document.createElement("div");
    portal.className = "Flyout__portal--BRmwK";
    portal.innerHTML = `<div class="Flyout__content--opPgp">${CONTACT_FLYOUT_CONTENT}</div>`;
    container.appendChild(portal);
    // Let the closed state paint first so the panel slides in.
    portal.getBoundingClientRect();
  }
  const open = !opener.classList.contains("Flyout__active--SqrgJ");
  setFlyout(opener, portal, open);
}

function closeFlyout() {
  const opener = document.querySelector<HTMLElement>(".captured-page .Flyout__opener--i_uwb.Flyout__active--SqrgJ");
  const portal = document.querySelector<HTMLElement>(".captured-page .Flyout__portal--BRmwK");
  if (opener && portal) setFlyout(opener, portal, false);
}

function setFlyout(opener: HTMLElement, portal: HTMLElement, open: boolean) {
  opener.classList.toggle("Flyout__active--SqrgJ", open);
  opener.setAttribute("aria-expanded", String(open));
  portal.classList.toggle("Flyout__portalActive--_jAym", open);
  portal
    .querySelector(".Flyout__content--opPgp")
    ?.classList.toggle("Flyout__contentActive--WWJWo", open);
}

// Swap a video poster link for sap.com's embedded player (the same wrapper
// classes and udex-media-player sizing), playing the HLS stream with video.js.
function openVideo(anchor: HTMLAnchorElement, players: VideoJsPlayer[]) {
  const wrapper = anchor.closest<HTMLElement>(".EmbeddedVideoPlayer__videoWrapper--aQeot");
  const assetId = anchor.dataset.assetId ?? "";
  const video = VIDEOS[assetId];
  if (!wrapper || !video || wrapper.querySelector("udex-media-player")) return;

  const url = new URL(window.location.href);
  url.searchParams.set("video", assetId);
  window.history.replaceState(window.history.state, "", url);

  const root = document.createElement("div");
  root.className = "VideoPlayerCommon__root--TNnT5 VideoContent__roundedCorners--_PGkh";
  const inner = document.createElement("div");
  inner.className = "VideoPlayerCommon__wrapper--kVKXO VideoPlayerCommon__isEmbedded--M2n_A";

  const sizeStyle = document.createElement("style");
  sizeStyle.textContent =
    "udex-media-player{--udex-media-player-height:100%;--udex-media-player-mobile-width:100%;--udex-media-player-mobile-height:100%}" +
    "udex-media-player .udex-media-player__video{height:100%}";

  const host = document.createElement("udex-media-player");
  host.setAttribute("source", video.src);
  host.setAttribute("type", "application/x-mpegURL");
  host.setAttribute("aspect-ratio", "16:9");
  host.setAttribute("options", VIDEO_OPTIONS);
  host.setAttribute("width", "100%");
  host.setAttribute("height", "0");

  inner.append(sizeStyle, host);
  root.appendChild(inner);
  wrapper.replaceChildren(root);
  // The preview-centering class (a row flex box) would shrink the player to
  // zero width; sap.com drops it once the player is shown.
  wrapper.className = wrapper.className.replace(/\s*EmbeddedVideoPlayer__alignVideoPreview--\w+/, "");

  const shadow = host.attachShadow({ mode: "open" });
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/captured/styles/live/video-js.min.css";
  const hostStyle = document.createElement("style");
  hostStyle.textContent =
    ":host{display:block;width:100%;height:100%;background:#000}" +
    ".video-js,.udex-media-player__video{width:100%;height:100%}";
  const element = document.createElement("video");
  element.className = "video-js vjs-16-9 vjs-fluid";
  element.setAttribute("playsinline", "");
  element.crossOrigin = "anonymous";
  shadow.append(css, hostStyle, element);

  // Subtitles: English on by default, as on sap.com.
  video.tracks.forEach((entry) => {
    const [srclang, label, src] = entry.split(";");
    const track = document.createElement("track");
    track.kind = "subtitles";
    track.src = src;
    track.srclang = srclang;
    track.label = label;
    if (srclang.startsWith("en")) track.default = true;
    element.appendChild(track);
  });

  void (async () => {
    try {
      const videoModule = await import("video.js");
      if (!element.isConnected) return;
      const videojs = (videoModule.default ?? videoModule) as unknown as VideoJsFactory;
      const player = videojs(element, {
        controls: true,
        autoplay: true,
        fluid: true,
        responsive: true,
        preload: "auto",
        crossOrigin: "anonymous",
        sources: [{ src: video.src, type: "application/x-mpegURL" }],
        html5: { vhs: { limitRenditionByPlayerDimensions: false, enableLowInitialPlaylist: false } },
      });
      player.addClass("vjs-big-play-centered");
      players.push(player);
      void player.play()?.catch?.(() => undefined);
    } catch (error) {
      console.warn("Video could not start", error);
    }
  })();
}

