// Local stand-ins for the two overlays sap.com opens from the Contact us
// panel. Ask Joule is a chat window (no assistant is connected). Call me now
// is the request-a-call form. Neither sends data off the page.

const COUNTRIES = [
  "Pakistan",
  "United States",
  "United Kingdom",
  "Germany",
  "India",
  "United Arab Emirates",
  "Saudi Arabia",
  "Canada",
  "Australia",
  "France",
  "Singapore",
  "Other",
];

const TOPICS = [
  "Industry Sales Inquiry",
  "Product Sales Inquiry",
  "Support",
  "Technology Trends",
  "Training and Enablement",
];

const INDUSTRIES = [
  "Please select",
  "Aerospace and Defense",
  "Automotive",
  "Banking",
  "Chemicals",
  "Consumer Products",
  "Healthcare",
  "High Tech",
  "Insurance",
  "Life Sciences",
  "Public Sector",
  "Retail",
  "Telecommunications",
  "Utilities",
  "Other",
];

const RELATIONSHIPS = [
  "Please select",
  "Customer",
  "Prospective customer",
  "Partner",
  "SAP employee",
  "Student",
  "Press",
  "Other",
];

function field(label: string, control: string) {
  return `<label class="sap-call-field"><span>${label}</span>${control}</label>`;
}

function select(name: string, options: string[], selected?: string) {
  return `<select name="${name}" required>${options
    .map((option) => `<option value="${option === "Please select" ? "" : option}"${option === selected ? " selected" : ""}>${option}</option>`)
    .join("")}</select>`;
}

function ensureChat() {
  let panel = document.querySelector<HTMLElement>(".sap-joule-chat");
  if (panel) return panel;
  panel = document.createElement("section");
  panel.className = "sap-joule-chat";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Chat now");
  panel.innerHTML =
    `<header class="sap-joule-chat-bar">` +
    `<strong>Chat now</strong>` +
    `<span class="sap-joule-chat-tools">` +
    `<button type="button" data-chat="min" aria-label="Minimize chat">&#8964;</button>` +
    `<button type="button" data-chat="close" aria-label="Close chat">&times;</button>` +
    `</span></header>` +
    `<div class="sap-joule-chat-body">` +
    `<p class="sap-joule-time"></p>` +
    `<p class="sap-joule-joined">Digital Assistant joined the chat.</p>` +
    `<div class="sap-joule-log"></div>` +
    `</div>` +
    `<form class="sap-joule-composer">` +
    `<input name="message" type="text" placeholder="Type a message here" autocomplete="off" aria-label="Type a message">` +
    `<button type="submit" aria-label="Send">&#10148;</button>` +
    `</form>` +
    `<button type="button" class="sap-joule-end" data-chat="end">End Chat</button>`;
  document.body.appendChild(panel);
  return panel;
}

function seedChat(panel: HTMLElement) {
  const time = panel.querySelector(".sap-joule-time");
  if (time) {
    time.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  const log = panel.querySelector(".sap-joule-log");
  if (!log || log.childElementCount > 0) return;
  log.innerHTML =
    `<div class="sap-joule-row"><span class="sap-joule-avatar" aria-hidden="true">DA</span>` +
    `<p class="sap-joule-bubble">Any information collected here will be used solely for this conversation. Your chat may be monitored or recorded for quality, training and security purposes. For further details see our <a href="/about/legal/privacy">privacy statement</a>.</p></div>` +
    `<div class="sap-joule-row"><span class="sap-joule-avatar" aria-hidden="true">DA</span><p class="sap-joule-bubble">Welcome to SAP.</p></div>` +
    `<div class="sap-joule-row"><span class="sap-joule-avatar" aria-hidden="true">DA</span><p class="sap-joule-bubble">Please give me a brief description of how we can help you today.</p></div>`;
}

export function openJouleChat() {
  // The real assistant is a React widget. It listens for this cancelable event
  // and calls preventDefault() when it takes over. Routes where it is hidden
  // (standalone apps) keep the original static chat as a fallback.
  if (typeof window !== "undefined") {
    const event = new CustomEvent("sap:assistant-open", { cancelable: true });
    const handled = !window.dispatchEvent(event);
    if (handled) return;
  }
  const panel = ensureChat();
  seedChat(panel);
  panel.hidden = false;
  panel.classList.remove("is-min");
  panel.querySelector<HTMLInputElement>("input")?.focus();
}

function ensureCallForm() {
  let overlay = document.querySelector<HTMLElement>(".sap-call-form");
  if (overlay) return overlay;
  overlay = document.createElement("div");
  overlay.className = "sap-call-form";
  overlay.hidden = true;
  overlay.innerHTML =
    `<section role="dialog" aria-labelledby="sap-call-title">` +
    `<header><h2 id="sap-call-title">Request a Call</h2><button type="button" data-call="close" aria-label="Close">&times;</button></header>` +
    `<form class="sap-call-body">` +
    `<h3>Thank you for your interest in SAP</h3>` +
    `<p class="sap-call-intro">Please complete this form, and we’ll contact you within 5 minutes during office hours. You can also schedule a call at your convenience.</p>` +
    `<div class="sap-call-grid">` +
    field("I would like to meet about", select("topic", TOPICS)) +
    field("Industry", select("industry", INDUSTRIES)) +
    field("Business e-mail address", `<input name="email" type="email" required autocomplete="email">`) +
    field("Country/Region", select("country", COUNTRIES, "Pakistan")) +
    field("First Name", `<input name="first" type="text" required autocomplete="given-name">`) +
    field("Last Name", `<input name="last" type="text" required autocomplete="family-name">`) +
    field("Company", `<input name="company" type="text" required autocomplete="organization">`) +
    field("Relationship to SAP", select("relationship", RELATIONSHIPS)) +
    field("Phone", `<input name="phone" type="tel" required autocomplete="tel">`) +
    `</div>` +
    field("Your message", `<textarea name="message" rows="4"></textarea>`) +
    `<p class="sap-call-note">SAP will use the data provided hereunder in accordance with the <a href="/about/legal/privacy">Privacy Statement</a>.</p>` +
    `<p class="sap-call-error" hidden>Please complete the required fields.</p>` +
    `<button type="submit" class="sap-call-submit">Submit</button>` +
    `</form></section>`;
  document.body.appendChild(overlay);
  return overlay;
}

export function openCallForm() {
  const overlay = ensureCallForm();
  const form = overlay.querySelector("form");
  const thanks = overlay.querySelector(".sap-call-thanks");
  thanks?.remove();
  if (form) form.hidden = false;
  overlay.hidden = false;
}

function replyToChat(panel: HTMLElement, text: string) {
  const log = panel.querySelector(".sap-joule-log");
  if (!log) return;
  const mine = document.createElement("p");
  mine.className = "sap-joule-mine";
  mine.textContent = text;
  const row = document.createElement("div");
  row.className = "sap-joule-row";
  row.innerHTML =
    `<span class="sap-joule-avatar" aria-hidden="true">DA</span>` +
    `<p class="sap-joule-bubble">Thanks. Use Call me now if you would like a call back, or Contact us to send a message.</p>`;
  log.append(mine, row);
  log.parentElement?.scrollTo({ top: log.parentElement.scrollHeight });
}

function showCallThanks(overlay: HTMLElement) {
  const form = overlay.querySelector("form");
  if (form) form.hidden = true;
  if (overlay.querySelector(".sap-call-thanks")) return;
  const note = document.createElement("div");
  note.className = "sap-call-thanks";
  note.innerHTML =
    `<h3>Thank you</h3><p>We have received your request.</p>`;
  overlay.querySelector("section")?.appendChild(note);
}

export function handleContactOverlayClick(target: HTMLElement, event: MouseEvent) {
  const chatButton = target.closest<HTMLElement>(".sap-joule-chat [data-chat]");
  if (chatButton) {
    event.preventDefault();
    const panel = chatButton.closest<HTMLElement>(".sap-joule-chat");
    if (!panel) return true;
    if (chatButton.dataset.chat === "min") panel.classList.toggle("is-min");
    else {
      panel.hidden = true;
      panel.classList.remove("is-min");
    }
    return true;
  }
  const callButton = target.closest<HTMLElement>(".sap-call-form [data-call]");
  if (callButton) {
    event.preventDefault();
    const overlay = callButton.closest<HTMLElement>(".sap-call-form");
    if (overlay) overlay.hidden = true;
    return true;
  }
  return false;
}

export function handleContactOverlaySubmit(event: Event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return false;
  if (form.closest(".sap-joule-chat")) {
    event.preventDefault();
    const input = form.querySelector<HTMLInputElement>("input");
    const text = input?.value.trim() ?? "";
    if (!text) return true;
    const panel = form.closest<HTMLElement>(".sap-joule-chat");
    if (panel) replyToChat(panel, text);
    if (input) input.value = "";
    return true;
  }
  if (form.closest(".sap-call-form")) {
    event.preventDefault();
    const overlay = form.closest<HTMLElement>(".sap-call-form");
    const error = form.querySelector<HTMLElement>(".sap-call-error");
    if (!form.checkValidity()) {
      if (error) error.hidden = false;
      form.reportValidity();
      return true;
    }
    if (error) error.hidden = true;
    if (overlay) showCallThanks(overlay);
    form.reset();
    return true;
  }
  return false;
}

export function closeContactOverlays() {
  const chat = document.querySelector<HTMLElement>(".sap-joule-chat");
  const form = document.querySelector<HTMLElement>(".sap-call-form");
  const open = Boolean((chat && !chat.hidden) || (form && !form.hidden));
  if (chat) {
    chat.hidden = true;
    chat.classList.remove("is-min");
  }
  if (form) form.hidden = true;
  return open;
}
