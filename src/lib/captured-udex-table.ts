// Data tables on captured pages (<udex-table>, e.g. the embedded-localization
// finder and the ECCN matrix) hold their rows but none of the script that
// filters and pages them. This restores:
//   - filter menus (<udex-filter-menu>): pick a value, rows are filtered by
//     the column of the same name; chosen values appear as removable tags
//   - a free-text search box next to the table
//   - pagination (<udex-pagination>)
//   - the "Download the table" button (CSV of the matching rows)
// Tables often sit inside declarative shadow roots, so lookups go through
// event.composedPath() and each element's own root.

type Root = Document | ShadowRoot;
type TableState = {
  scope: ParentNode; // the table's block (or its shadow root): its pagination, filters, count
  table: HTMLElement;
  rows: HTMLElement[];
  heads: string[];
  pageSize: number;
  page: number;
  query: string;
  filters: Map<number, { name: string; label: string }>;
  matches: HTMLElement[];
};

const states = new WeakMap<Element, TableState>();
let dropdown: HTMLElement | null = null;

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const cellsOf = (row: Element) => [...row.querySelectorAll<HTMLElement>("udex-table-cell")];

function stateFor(table: HTMLElement): TableState {
  let state = states.get(table);
  if (state) return state;
  const rows = [...table.querySelectorAll<HTMLElement>("udex-table-row")];
  const shown = rows.filter((row) => !row.classList.contains("hidden") && row.style.display !== "none");
  state = {
    scope: scopeOf(table),
    table,
    rows,
    heads: [...table.querySelectorAll("udex-table-header-cell")].map((cell) => text(cell).toLowerCase()),
    // The capture shows the first page: its size is the page size.
    pageSize: shown.length && shown.length < rows.length ? shown.length : Math.max(rows.length, 1),
    page: 0,
    query: "",
    filters: new Map(),
    matches: rows,
  };
  states.set(table, state);
  return state;
}

// Controls belong to the table in the same page block; inside a component's
// shadow root (no blocks there) the shadow root is the scope.
const scopeOf = (el: Element): ParentNode => el.closest(".block") ?? (el.getRootNode() as Root);
const tableIn = (scope: ParentNode) => scope.querySelector<HTMLElement>("udex-table");
const isInteractive = (table: HTMLElement) =>
  Boolean(table.querySelector('[slot="noData"]') || scopeOf(table).querySelector("udex-pagination, udex-filter-menu"));

function columnFor(state: TableState, filterName: string) {
  const name = filterName.toLowerCase();
  const first = name.split(/[\s/]+/)[0];
  return state.heads.findIndex((head) => head && (name.includes(head) || head.includes(first)));
}

function apply(state: TableState) {
  const query = state.query.toLowerCase();
  state.matches = state.rows.filter((row) => {
    const cells = cellsOf(row);
    for (const [column, { label }] of state.filters) {
      if (text(cells[column]) !== label) return false;
    }
    return !query || text(row).toLowerCase().includes(query);
  });
  const pages = Math.max(1, Math.ceil(state.matches.length / state.pageSize));
  state.page = Math.min(state.page, pages - 1);
  const start = state.page * state.pageSize;
  const visible = new Set(state.matches.slice(start, start + state.pageSize));
  state.rows.forEach((row) => {
    const show = visible.has(row);
    row.classList.toggle("hidden", !show);
    row.style.display = show ? "" : "none";
  });

  const noData = state.table.querySelector<HTMLElement>('[slot="noData"]');
  if (noData) noData.style.display = state.matches.length ? "none" : "";
  const count = state.scope.querySelector<HTMLElement>("#results-count");
  if (count) count.textContent = (count.textContent ?? "").replace(/^\s*[\d,.]+/, String(state.matches.length));
  renderPagination(state, pages);
  renderTags(state);
}

function renderPagination(state: TableState, pages: number) {
  const pagination = state.scope.querySelector<HTMLElement>("udex-pagination");
  const list = pagination?.shadowRoot?.querySelector<HTMLElement>(".udex-pagination__list");
  if (!pagination || !list) return;
  pagination.style.display = pages > 1 ? "" : "none";
  pagination.setAttribute("pages", String(pages));
  pagination.setAttribute("current-page-index", String(state.page));
  const prev = list.querySelector<HTMLElement>(".udex-pagination__item--prev");
  const next = list.querySelector<HTMLElement>(".udex-pagination__item--next");
  list.querySelectorAll(".udex-pagination__item:not(.udex-pagination__item--prev):not(.udex-pagination__item--next)").forEach((li) => li.remove());
  const windowSize = 10;
  const first = Math.max(0, Math.min(state.page - 4, pages - windowSize));
  for (let index = first; index < Math.min(pages, first + windowSize); index++) {
    const li = document.createElement("li");
    li.className = "udex-pagination__item";
    const link = document.createElement("a");
    link.className = "udex-pagination__page";
    link.href = "#";
    link.setAttribute("index", String(index));
    link.setAttribute("aria-label", `Pagination page ${index + 1} of ${pages}${index === state.page ? ", Selected" : ""}`);
    if (index === state.page) {
      link.setAttribute("active", "");
      link.setAttribute("aria-current", "page");
    }
    const value = document.createElement("span");
    value.className = "udex-pagination__page--value";
    value.textContent = String(index + 1);
    link.append(value);
    li.append(link);
    list.insertBefore(li, next);
  }
  const setDisabled = (item: HTMLElement | null, disabled: boolean) => {
    const button = item?.querySelector("udex-button");
    button?.setAttribute("aria-disabled", String(disabled));
    if (item) {
      item.style.opacity = disabled ? "0.4" : "";
      item.style.pointerEvents = disabled ? "none" : "";
    }
  };
  setDisabled(prev, state.page === 0);
  setDisabled(next, state.page >= pages - 1);
}

function renderTags(state: TableState) {
  const tags = state.scope.querySelector<HTMLElement>("#filter-tags");
  if (!tags) return;
  tags.innerHTML = "";
  if (!state.filters.size) return;
  tags.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 16px";
  const chip = (label: string, onClick: () => void, plain = false) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "captured-table-tag";
    button.textContent = plain ? label : `${label}  ✕`;
    button.style.cssText = plain
      ? "border:0;background:none;color:#0070f2;cursor:pointer;font:inherit;font-size:14px;padding:4px 8px"
      : "border:1px solid #0070f2;border-radius:16px;background:#ebf8ff;color:#0040b0;cursor:pointer;font:inherit;font-size:14px;padding:4px 12px";
    button.addEventListener("click", onClick);
    tags.append(button);
  };
  for (const [column, { name, label }] of state.filters) {
    chip(`${name}: ${label}`, () => {
      state.filters.delete(column);
      state.page = 0;
      apply(state);
    });
  }
  chip("Clear all", () => {
    state.filters.clear();
    state.page = 0;
    apply(state);
  }, true);
}

function deepTables(root: Root, found: HTMLElement[] = []) {
  root.querySelectorAll<HTMLElement>("udex-table").forEach((table) => found.push(table));
  root.querySelectorAll<HTMLElement>("*").forEach((el) => {
    if (el.shadowRoot) deepTables(el.shadowRoot, found);
  });
  return found;
}

/**
 * Bring each interactive table into a consistent first state: the "no
 * results" message hidden when there are rows, and pagination that matches
 * the rows actually captured.
 */
export function initUdexTables() {
  for (const table of deepTables(document)) {
    if (isInteractive(table)) apply(stateFor(table));
  }
}

export function closeTableDropdown() {
  dropdown?.remove();
  dropdown = null;
}

function openDropdown(menu: HTMLElement, trigger: HTMLElement) {
  closeTableDropdown();
  const table = tableIn(scopeOf(menu));
  if (!table) return;
  const state = stateFor(table);
  const name = menu.getAttribute("filter-name") || text(trigger);
  const column = columnFor(state, name);
  if (column < 0) return;
  const labels = [...menu.querySelectorAll("udex-filter-menu-item")].map((item) => item.getAttribute("label") || text(item));
  const current = state.filters.get(column)?.label ?? "All";

  const box = document.createElement("div");
  box.className = "captured-table-dropdown";
  box.setAttribute("role", "listbox");
  const rect = trigger.getBoundingClientRect();
  box.style.cssText =
    `position:absolute;z-index:1000;left:${rect.left + window.scrollX}px;top:${rect.bottom + window.scrollY + 6}px;` +
    "width:320px;max-width:calc(100vw - 32px);background:#fff;border:1px solid #d5dadd;border-radius:12px;" +
    "box-shadow:0 8px 24px rgba(34,53,72,.18);padding:8px 0;font:14px/1.4 '72',Arial,sans-serif;color:#1d2d3e";
  const list = document.createElement("div");
  list.style.cssText = "max-height:280px;overflow:auto";
  if (labels.length > 8) {
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search";
    search.setAttribute("aria-label", `Search ${name}`);
    search.style.cssText = "display:block;width:calc(100% - 24px);margin:4px 12px 8px;padding:8px 12px;border:1px solid #8396a8;border-radius:8px;font:inherit";
    search.addEventListener("input", () => {
      const term = search.value.trim().toLowerCase();
      list.querySelectorAll<HTMLElement>("button").forEach((button) => {
        button.style.display = !term || button.textContent!.toLowerCase().includes(term) ? "" : "none";
      });
    });
    box.append(search);
    setTimeout(() => search.focus(), 0);
  }
  for (const label of labels) {
    const option = document.createElement("button");
    option.type = "button";
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", String(label === current));
    option.textContent = label;
    option.style.cssText =
      "display:block;width:100%;text-align:left;border:0;background:" + (label === current ? "#ebf8ff" : "none") +
      ";padding:10px 16px;cursor:pointer;font:inherit;color:inherit;" + (label === current ? "font-weight:700" : "");
    option.addEventListener("click", () => {
      if (label === "All") state.filters.delete(column);
      else state.filters.set(column, { name, label });
      state.page = 0;
      apply(state);
      closeTableDropdown();
    });
    list.append(option);
  }
  box.append(list);
  document.body.append(box);
  dropdown = box;
  trigger.setAttribute("aria-expanded", "true");
}

function downloadCsv(state: TableState) {
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const head = [...state.table.querySelectorAll("udex-table-header-cell")].map((cell) => quote(text(cell)));
  const lines = [head.join(","), ...state.matches.map((row) => cellsOf(row).map((cell) => quote(text(cell))).join(","))];
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${document.title.split(/[|:]/)[0].trim() || "table"}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Click handling. Returns true when the click belonged to a data table control. */
export function handleUdexTableClick(event: MouseEvent) {
  const path = event.composedPath().filter((node): node is HTMLElement => node instanceof HTMLElement);
  if (dropdown && path.includes(dropdown)) return true;
  closeTableDropdown();

  const trigger = path.find((el) => el.classList.contains("udex-filter-menu__trigger"));
  const menu = path.find((el) => el.tagName === "UDEX-FILTER-MENU");
  if (trigger && menu) {
    event.preventDefault();
    openDropdown(menu, trigger);
    return true;
  }

  const pagination = path.find((el) => el.tagName === "UDEX-PAGINATION");
  if (pagination) {
    const table = tableIn(scopeOf(pagination));
    if (!table) return false;
    event.preventDefault();
    const state = stateFor(table);
    const page = path.find((el) => el.classList.contains("udex-pagination__page"));
    if (page) state.page = Number(page.getAttribute("index") ?? 0);
    else if (path.some((el) => el.classList.contains("udex-pagination__item--prev"))) state.page = Math.max(0, state.page - 1);
    else if (path.some((el) => el.classList.contains("udex-pagination__item--next"))) state.page += 1;
    else return true;
    apply(state);
    table.scrollIntoView({ block: "start", behavior: "smooth" });
    return true;
  }

  const button = path.find((el) => el.tagName === "UDEX-BUTTON");
  if (button && /download the table/i.test(button.getAttribute("accessible-name") || text(button))) {
    const table = tableIn(scopeOf(button));
    if (!table) return false;
    event.preventDefault();
    downloadCsv(stateFor(table));
    return true;
  }
  return false;
}

// A search box that belongs to a table: the ECCN hero search, or a udex-search
// that is not inside a filter menu, in the same root as a table.
function tableForSearch(input: HTMLInputElement) {
  if (input.closest(".captured-table-dropdown")) return null;
  const host = (input.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
  const isUdex = host?.tagName === "UDEX-SEARCH";
  if (!isUdex && !input.classList.contains("hero__content__input")) return null;
  const owner = isUdex ? host! : input;
  const ownerRoot = owner.getRootNode() as Root;
  if (ownerRoot instanceof ShadowRoot && ownerRoot.host.tagName === "UDEX-FILTER-MENU") return null;
  return [...ownerRoot.querySelectorAll<HTMLElement>("udex-table")].find(isInteractive) ?? null;
}

// Trials and downloads: a udex-search above a list of download collections.
function filterCollections(input: HTMLInputElement) {
  const host = (input.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
  const block = host?.tagName === "UDEX-SEARCH" ? host.closest<HTMLElement>(".trials-and-downloads") : null;
  if (!block) return false;
  const term = input.value.trim().toLowerCase();
  let shown = 0;
  block.querySelectorAll<HTMLElement>(".trials-and-downloads__collection").forEach((item) => {
    const match = !term || text(item).toLowerCase().includes(term);
    item.style.display = match ? "" : "none";
    if (match) shown++;
  });
  const count = block.querySelector<HTMLElement>(".trials-and-downloads__results-count");
  if (count) count.textContent = term ? (shown ? `${shown} result${shown === 1 ? "" : "s"}` : `No results found for "${input.value.trim()}"`) : "";
  return true;
}

/** Enter in a captured search box (inside a shadow root) must not reload the page. */
export function handleUdexSearchKeyDown(event: KeyboardEvent) {
  if (event.key !== "Enter") return false;
  const input = event.composedPath()[0];
  if (!(input instanceof HTMLInputElement)) return false;
  const host = (input.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
  if (!tableForSearch(input) && !host?.closest?.(".trials-and-downloads")) return false;
  event.preventDefault();
  return true;
}

/** Typing in a table's search box filters its rows. */
export function handleUdexTableInput(event: Event) {
  const input = event.composedPath()[0];
  if (!(input instanceof HTMLInputElement)) return false;
  if (filterCollections(input)) return true;
  const table = tableForSearch(input);
  if (!table) return false;
  const state = stateFor(table);
  state.query = input.value.trim();
  state.page = 0;
  apply(state);
  return true;
}

/** Enter in a table's search box must not reload the page. */
export function handleUdexTableSubmit(event: Event) {
  const form = event.composedPath()[0];
  if (!(form instanceof HTMLFormElement)) return false;
  const input = form.querySelector<HTMLInputElement>("input");
  if (!input || !tableForSearch(input)) return false;
  event.preventDefault();
  return true;
}
