import { submitAssistantLead } from "@/lib/assistant";

// Captured sap.com contact / demo forms (Form.io + Choices.js markup) arrive
// without their scripts. This restores what the visitor needs: the dropdowns
// open, filter and pick a value, required fields are checked on Submit, and a
// valid form is sent to the assistant's lead endpoint.

const FORM = ".formio-form";
const CHOICES = ".formio-choices";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isShown = (el: HTMLElement) =>
  el.getClientRects().length > 0 &&
  !el.closest("[hidden]") &&
  getComputedStyle(el).visibility !== "hidden";

function setChoicesOpen(choices: HTMLElement, open: boolean) {
  choices.classList.toggle("is-open", open);
  choices.classList.toggle("is-focused", open);
  choices.setAttribute("aria-expanded", String(open));
  choices.querySelector(".choices__list--dropdown")?.classList.toggle("is-active", open);
  if (!open) return;
  const search = choices.querySelector<HTMLInputElement>(".choices__input--cloned");
  if (search) {
    search.value = "";
    filterChoices(search);
    search.focus();
  }
}

export function closeCapturedChoices(except?: Element | null) {
  document.querySelectorAll<HTMLElement>(`${CHOICES}.is-open`).forEach((choices) => {
    if (choices !== except) setChoicesOpen(choices, false);
  });
}

function filterChoices(search: HTMLInputElement) {
  const term = search.value.trim().toLowerCase();
  const list = search.closest(".choices__list--dropdown");
  list?.querySelectorAll<HTMLElement>(".choices__item--choice").forEach((item) => {
    item.style.display = !term || item.textContent?.toLowerCase().includes(term) ? "" : "none";
  });
}

function pickChoice(choices: HTMLElement, item: HTMLElement) {
  const label = item.textContent?.trim() ?? "";
  const select = choices.querySelector<HTMLSelectElement>("select");
  if (select) {
    let option = [...select.options].find((o) => o.text.trim() === label);
    if (!option) {
      option = new Option(label, item.dataset.value ?? label);
      select.add(option);
    }
    select.value = option.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const single = choices.querySelector<HTMLElement>(".choices__list--single");
  if (single) {
    single.innerHTML = "";
    const shown = document.createElement("div");
    shown.className = "choices__item choices__item--selectable";
    shown.textContent = label;
    single.append(shown);
  }
  const component = choices.closest<HTMLElement>(".formio-component");
  component?.classList.add("has-value");
  if (component) clearError(component);
  setChoicesOpen(choices, false);
}

function clearError(component: HTMLElement) {
  component.classList.remove("has-error");
  component.querySelector(".captured-form-error")?.remove();
}

function showError(component: HTMLElement, message: string) {
  clearError(component);
  component.classList.add("has-error");
  const error = document.createElement("div");
  error.className = "captured-form-error";
  error.setAttribute("role", "alert");
  error.textContent = message;
  component.append(error);
}

const fieldValue = (form: HTMLElement, name: string) => {
  const field = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="data[${name}]"]`);
  return field?.value.trim() ?? "";
};

function messageText(form: HTMLElement) {
  const editor = form.querySelector<HTMLElement>(".swf-textarea-editor");
  const textarea = form.querySelector<HTMLTextAreaElement>('textarea[name="data[MessageText]"]');
  return (editor?.innerText || textarea?.value || "").trim();
}

// Returns the first component that failed, or null when the form is valid.
function validate(form: HTMLElement): HTMLElement | null {
  let first: HTMLElement | null = null;
  form.querySelectorAll<HTMLElement>(".formio-component.required").forEach((component) => {
    if (!isShown(component)) return;
    clearError(component);
    let message = "";
    const radios = component.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    const checkbox = component.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const select = component.querySelector<HTMLSelectElement>("select");
    const editor = component.querySelector<HTMLElement>(".swf-textarea-editor");
    const input = component.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      'input:not([type="hidden"]):not(.choices__input--cloned), textarea'
    );
    if (radios.length) {
      if (![...radios].some((r) => r.checked)) message = "Please select an option.";
    } else if (checkbox) {
      if (!checkbox.checked) message = "Please confirm to continue.";
    } else if (select) {
      if (!select.value || select.selectedOptions[0]?.text.trim() === "Please select") message = "Please select a value.";
    } else if (editor) {
      if (!editor.innerText.trim()) message = "This field is required.";
    } else if (input) {
      const value = input.value.trim();
      if (!value) message = "This field is required.";
      else if (input.type === "email" && !EMAIL_RE.test(value)) message = "Please enter a valid e-mail address.";
    }
    if (message) {
      showError(component, message);
      first ??= component;
    }
  });
  return first;
}

async function submitForm(form: HTMLElement, button: HTMLButtonElement) {
  const invalid = validate(form);
  if (invalid) {
    invalid.scrollIntoView({ block: "center", behavior: "smooth" });
    invalid.querySelector<HTMLElement>("input, select, [contenteditable]")?.focus({ preventScroll: true });
    return;
  }
  const email = fieldValue(form, "Email");
  const fullName =
    [fieldValue(form, "FirstName"), fieldValue(form, "LastName")].filter(Boolean).join(" ") ||
    email.split("@")[0];
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Sending…";
  form.querySelector(".captured-form-status")?.remove();
  try {
    await submitAssistantLead({
      name: fullName.slice(0, 120),
      email,
      company: fieldValue(form, "CompanyName") || undefined,
      phone: fieldValue(form, "Phone") || undefined,
      message: messageText(form) || document.title,
      consent: true,
      consentVersion: "contact-form",
      pagePath: window.location.pathname,
    });
    const thanks = document.createElement("div");
    thanks.className = "captured-form-thanks";
    thanks.setAttribute("role", "status");
    thanks.innerHTML =
      "<h3>Thank you for contacting SAP</h3><p>We received your request and an SAP representative will get back to you soon.</p>";
    [...form.children].forEach((child) => ((child as HTMLElement).hidden = true));
    form.append(thanks);
    thanks.scrollIntoView({ block: "center", behavior: "smooth" });
  } catch {
    const status = document.createElement("div");
    status.className = "captured-form-error captured-form-status";
    status.setAttribute("role", "alert");
    status.textContent = "Your request could not be sent right now. Please try again.";
    button.closest(".formio-component")?.append(status);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

/** Click handling for captured forms. Returns true when the click was handled. */
export function handleCapturedFormClick(target: HTMLElement, event: MouseEvent) {
  const form = target.closest<HTMLElement>(FORM);
  if (!form) {
    closeCapturedChoices();
    return false;
  }
  const choices = target.closest<HTMLElement>(CHOICES);
  const item = target.closest<HTMLElement>(".choices__item--choice");
  if (choices && item) {
    event.preventDefault();
    pickChoice(choices, item);
    return true;
  }
  if (choices) {
    if (target.closest(".choices__input--cloned")) return true;
    event.preventDefault();
    const open = !choices.classList.contains("is-open");
    closeCapturedChoices(choices);
    setChoicesOpen(choices, open);
    return true;
  }
  closeCapturedChoices();
  const submit = target.closest<HTMLButtonElement>('button[type="submit"]');
  if (submit && !submit.disabled) {
    event.preventDefault();
    void submitForm(form, submit);
    return true;
  }
  return false;
}

/** Typing in a dropdown's search box filters it; typing in a field clears its error. */
export function handleCapturedFormInput(target: EventTarget | null) {
  if (!(target instanceof HTMLElement) || !target.closest(FORM)) return false;
  if (target instanceof HTMLInputElement && target.classList.contains("choices__input--cloned")) {
    filterChoices(target);
    return true;
  }
  const component = target.closest<HTMLElement>(".formio-component.has-error");
  if (component) clearError(component);
  return true;
}

/** The formio markup is not inside a <form>, but stop Enter in a field from doing anything odd. */
export function handleCapturedFormKeyDown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  if (!target?.closest?.(FORM)) return false;
  if (event.key === "Escape") {
    closeCapturedChoices();
    return true;
  }
  if (event.key === "Enter" && target.classList.contains("choices__input--cloned")) {
    event.preventDefault();
    const choices = target.closest<HTMLElement>(CHOICES);
    const first = choices?.querySelector<HTMLElement>('.choices__item--choice:not([style*="none"])');
    if (choices && first) pickChoice(choices, first);
    return true;
  }
  return false;
}
