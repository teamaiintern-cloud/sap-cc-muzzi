// sap.com's result slider (ResourceCenterDynamic and other card sliders) on
// captured pages. The captured markup is the desktop render: pages of 8 cards
// with numbered or dotted pagination, none of it wired up. sap.com re-groups the
// same cards per breakpoint, which this reproduces:
//   >= 980px  desktop grouping (as captured), pages slide via `left`
//   640-979px 4 cards per page (2 x 2)
//   < 640px   1 card per page, swiped sideways, with a scroll bar under it,
//             and the filter bar collapsed to "N results" + "Filter & Sort"

const C = {
  container: "Slider__container--bR0r9",
  slider: "Slider__slider--ua2Od",
  wrapper: "Slider__pageWrapper--ncWw2",
  page: "Slider__page--ILC7O",
  column: "Slider__column--o4xUU",
  pagination: "Slider__pagination--bM51F",
  numberedActive: "List__isActive--ZfN50",
  dotsActive: "Dots__itemActive--S9hVt",
  disabled: "Button__disabled--WyAKr",
  scrollBar: "ScrollBar__container--Z8rOC",
  scrollThumb: "ScrollBar__scroll--JOQij",
  enlarged: "EnlargedFilterPanel__container--LX21a",
  enlargedResults: "EnlargedFilterPanel__results--_NZ7m",
};
const PAGE_GAP = 50; // .Slider__page margin-inline-end
const PHONE_PEEK = 26; // a phone page leaves part of the next card visible

type SliderState = {
  columns: HTMLElement[];
  desktopPerPage: number;
  perPage: number;
  page: number;
  itemTemplate: HTMLElement | null;
};
const states = new WeakMap<HTMLElement, SliderState>();

const pageCount = (state: SliderState) => Math.max(1, Math.ceil(state.columns.length / state.perPage));

function perPageFor(state: SliderState) {
  const width = window.innerWidth;
  if (width < 640) return 1;
  if (width < 980) return Math.min(4, state.desktopPerPage);
  return state.desktopPerPage;
}

function rebuildPages(container: HTMLElement, state: SliderState) {
  const wrapper = container.querySelector<HTMLElement>(`.${C.wrapper}`);
  if (!wrapper) return;
  const total = pageCount(state);
  const pages: HTMLElement[] = [];
  for (let index = 0; index < total; index += 1) {
    const page = document.createElement("div");
    page.className = C.page;
    page.setAttribute("role", "group");
    page.setAttribute("aria-roledescription", "slide");
    page.setAttribute("aria-label", `${index + 1} of ${total}`);
    const grid = document.createElement("div");
    grid.className = "Grid__container--LFiYT";
    const row = document.createElement("div");
    row.className = "Slider__row--qDqZt Grid__row--SkLLf ";
    state.columns.slice(index * state.perPage, (index + 1) * state.perPage).forEach((column) => row.appendChild(column));
    grid.appendChild(row);
    page.appendChild(grid);
    pages.push(page);
  }
  wrapper.replaceChildren(...pages);
}

function rebuildPagination(container: HTMLElement, state: SliderState) {
  const list = container.querySelector<HTMLElement>(`.${C.pagination} ul`);
  if (!list || !state.itemTemplate) return;
  const items = Array.from({ length: pageCount(state) }, (_, index) => {
    const item = state.itemTemplate!.cloneNode(true) as HTMLElement;
    item.dataset.slideIndex = String(index);
    item.querySelectorAll<HTMLElement>("[data-slide-index]").forEach((el) => (el.dataset.slideIndex = String(index)));
    // The page number is the only all-digit text node.
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (/^\s*\d+\s*$/.test(node.textContent ?? "")) node.textContent = String(index + 1);
    }
    return item;
  });
  list.replaceChildren(...items);
}

function phoneMode(container: HTMLElement, state: SliderState, on: boolean) {
  const slider = container.querySelector<HTMLElement>(`.${C.slider}`);
  const wrapper = container.querySelector<HTMLElement>(`.${C.wrapper}`);
  const pagination = container.querySelector<HTMLElement>(`.${C.pagination}`);
  if (!slider || !wrapper) return;

  if (pagination) pagination.style.display = on ? "none" : "";
  let bar = container.querySelector<HTMLElement>(`:scope > div > .clone-scrollbar, .clone-scrollbar`);
  if (on) {
    slider.style.overflowX = "auto";
    slider.style.scrollSnapType = "x mandatory";
    slider.style.scrollbarWidth = "none";
    wrapper.style.left = "0px";
    const pageWidth = slider.clientWidth - PHONE_PEEK;
    wrapper.querySelectorAll<HTMLElement>(`.${C.page}`).forEach((page) => {
      page.style.flex = `0 0 ${pageWidth}px`;
      page.style.width = `${pageWidth}px`;
      page.style.marginInlineEnd = "0px";
      page.style.scrollSnapAlign = "start";
    });
    if (!bar) {
      bar = document.createElement("div");
      bar.className = `${C.scrollBar} clone-scrollbar`;
      bar.style.position = "relative";
      const thumb = document.createElement("div");
      thumb.className = C.scrollThumb;
      thumb.style.position = "absolute";
      bar.appendChild(thumb);
      slider.after(bar);
      slider.addEventListener("scroll", () => syncScrollBar(container), { passive: true });
    }
    bar.style.display = "";
    syncScrollBar(container);
  } else {
    slider.style.overflowX = "";
    slider.style.scrollSnapType = "";
    slider.style.scrollbarWidth = "";
    slider.scrollLeft = 0;
    wrapper.querySelectorAll<HTMLElement>(`.${C.page}`).forEach((page) => {
      page.style.flex = "";
      page.style.width = "";
      page.style.marginInlineEnd = "";
      page.style.scrollSnapAlign = "";
    });
    if (bar) bar.style.display = "none";
  }
  collapseFilters(container, on || filtersOverflow(container));
  void state;
}

// sap.com also collapses the filter bar when its filters don't fit on one
// line (e.g. at tablet width on pages with many filters).
function filtersOverflow(container: HTMLElement) {
  const root = container.closest("[data-component-name]") ?? container.parentElement;
  const enlarged = root?.querySelector<HTMLElement>(`.${C.enlarged}`);
  const bar = enlarged?.querySelector<HTMLElement>("[class*='FilterBar__container']");
  if (!enlarged || !bar) return false;
  const shown = enlarged.style.display;
  enlarged.style.display = "";
  const lineHeight = (bar.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
  const wraps = lineHeight > 0 && bar.offsetHeight > lineHeight * 1.5;
  enlarged.style.display = shown;
  return wraps;
}

function syncScrollBar(container: HTMLElement) {
  const slider = container.querySelector<HTMLElement>(`.${C.slider}`);
  const thumb = container.querySelector<HTMLElement>(`.clone-scrollbar .${C.scrollThumb}`);
  const bar = thumb?.parentElement;
  if (!slider || !thumb || !bar) return;
  const ratio = slider.clientWidth / Math.max(slider.scrollWidth, 1);
  const width = Math.max(32, bar.clientWidth * ratio);
  const max = slider.scrollWidth - slider.clientWidth;
  thumb.style.width = `${width}px`;
  thumb.style.left = `${max > 0 ? (slider.scrollLeft / max) * (bar.clientWidth - width) : 0}px`;
}

// Phones: the filter bar becomes "N results" and a "Filter & Sort" button
// that opens the full filter bar.
function collapseFilters(container: HTMLElement, on: boolean) {
  const root = container.closest('[data-component-name]') ?? container.parentElement;
  const enlarged = root?.querySelector<HTMLElement>(`.${C.enlarged}`);
  if (!enlarged) return;
  let mini = root!.querySelector<HTMLElement>(".MinimizedFilterPanel__buttonContainer--ysIEN");
  if (on && !mini) {
    const count = enlarged.querySelector(`.${C.enlargedResults}`)?.textContent?.trim() ?? "";
    mini = document.createElement("div");
    mini.className = "MinimizedFilterPanel__buttonContainer--ysIEN";
    mini.innerHTML =
      `<div class="ResultsCount__root--yMbea">${count}</div>` +
      `<button type="button" tabindex="0" class="Button__button--Dgp43 buttonOpener Opener__buttonOpener--GvWxE Button__m--_yNbO Button__primary--JIEDv" aria-haspopup="dialog" aria-expanded="false"><span>Filter &amp; Sort</span></button>`;
    enlarged.before(mini);
  }
  if (mini) mini.style.display = on ? "" : "none";
  enlarged.style.display = on && mini?.querySelector("button")?.getAttribute("aria-expanded") !== "true" ? "none" : "";
}

function position(container: HTMLElement, state: SliderState) {
  if (window.innerWidth < 640) return;
  const wrapper = container.querySelector<HTMLElement>(`.${C.wrapper}`);
  const slider = container.querySelector<HTMLElement>(`.${C.slider}`);
  if (!wrapper || !slider) return;
  wrapper.style.left = `${-state.page * (slider.clientWidth + PAGE_GAP)}px`;
  const pagination = container.querySelector<HTMLElement>(`.${C.pagination}`);
  pagination?.querySelectorAll<HTMLElement>("ul > li").forEach((item, index) => {
    const active = index === state.page;
    item.classList.toggle(C.numberedActive, active && item.className.includes("List__item"));
    item.classList.toggle(C.dotsActive, active && item.className.includes("Dots__item"));
    const button = item.querySelector("button");
    if (button) {
      button.setAttribute("aria-current", active ? "page" : "");
      button.setAttribute("aria-label", active ? `Page ${index + 1}` : "");
    }
  });
  const last = pageCount(state) - 1;
  pagination?.querySelectorAll<HTMLElement>("button[class*='arrowLeft'], button[class*='arrowRight']").forEach((arrow) => {
    const disabled = arrow.className.includes("arrowLeft") ? state.page === 0 : state.page >= last;
    arrow.classList.toggle(C.disabled, disabled);
    arrow.setAttribute("aria-disabled", String(disabled));
    arrow.tabIndex = disabled ? -1 : 0;
  });
}

/** Group, size and position every captured slider for the current width. */
export function layoutSliders() {
  document.querySelectorAll<HTMLElement>(`.captured-page .${C.container}`).forEach((container) => {
    const wrapper = container.querySelector<HTMLElement>(`.${C.wrapper}`);
    if (!wrapper) return;
    let state = states.get(container);
    if (!state) {
      const pages = [...wrapper.querySelectorAll<HTMLElement>(`:scope > .${C.page}`)];
      const columns = pages.flatMap((page) => [...page.querySelectorAll<HTMLElement>(`.${C.column}`)]);
      if (!columns.length) return;
      const items = [...container.querySelectorAll<HTMLElement>(`.${C.pagination} ul > li`)];
      const template = (items[1] ?? items[0])?.cloneNode(true) as HTMLElement | undefined;
      template?.classList.remove(C.numberedActive, C.dotsActive);
      state = {
        columns,
        desktopPerPage: pages[0].querySelectorAll(`.${C.column}`).length || columns.length,
        perPage: pages[0].querySelectorAll(`.${C.column}`).length || columns.length,
        page: 0,
        itemTemplate: template ?? null,
      };
      states.set(container, state);
    }
    const perPage = perPageFor(state);
    if (perPage !== state.perPage) {
      state.perPage = perPage;
      state.page = 0;
      rebuildPages(container, state);
      rebuildPagination(container, state);
    }
    phoneMode(container, state, window.innerWidth < 640);
    position(container, state);
  });
}

/** Pagination clicks and the phone "Filter & Sort" button; true if handled. */
export function handleSliderClick(target: HTMLElement): boolean {
  const filterButton = target.closest<HTMLButtonElement>(".captured-page .Opener__buttonOpener--GvWxE");
  if (filterButton) {
    const open = filterButton.getAttribute("aria-expanded") !== "true";
    filterButton.setAttribute("aria-expanded", String(open));
    const root = filterButton.closest('[data-component-name]');
    const enlarged = root?.querySelector<HTMLElement>(`.${C.enlarged}`);
    if (enlarged) enlarged.style.display = open ? "" : "none";
    return true;
  }

  const container = target.closest<HTMLElement>(`.captured-page .${C.container}`);
  const state = container ? states.get(container) : undefined;
  if (!container || !state) return false;
  const last = pageCount(state) - 1;

  const arrow = target.closest<HTMLElement>(`.${C.pagination} button[class*='arrowLeft'], .${C.pagination} button[class*='arrowRight']`);
  if (arrow) {
    state.page = Math.max(0, Math.min(last, state.page + (arrow.className.includes("arrowLeft") ? -1 : 1)));
    position(container, state);
    return true;
  }
  const item = target.closest<HTMLElement>(`.${C.pagination} ul > li`);
  if (item) {
    const index = [...item.parentElement!.children].indexOf(item);
    state.page = Math.max(0, Math.min(last, index));
    position(container, state);
    return true;
  }
  return false;
}
