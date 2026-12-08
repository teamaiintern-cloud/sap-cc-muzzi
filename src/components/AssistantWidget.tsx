"use client";

// Grounded SAP website assistant.
//
// The widget only renders validated actions returned by our backend. It never
// evaluates model output as code: navigation is limited to internal paths and
// section anchors, and personal details are only collected in the consented
// lead form.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  getAssistantStatus,
  streamAssistantChat,
  submitAssistantFeedback,
  submitAssistantLead,
  type AssistantAction,
  type AssistantCitation,
  type AssistantStatus,
} from "@/lib/assistant";

const OPEN_EVENT = "sap:assistant-open";
const HIGHLIGHT_CLASS = "sap-ai-highlight";
const HIGHLIGHT_MS = 4200;
const CONSENT_VERSION = "2026-12";
const MAX_LEAD_MESSAGE = 2000;

const WELCOME_PROMPTS = [
  "What is SAP?",
  "Which SAP solution fits HR?",
  "Show me SAP S/4HANA",
  "I'd like to talk to SAP",
];

const HIDDEN_PREFIXES = [
  "/profile",
  "/notifications",
  "/sap-for-me",
  "/region-switch",
  "/checkout",
  "/login",
  "/signup",
];

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: AssistantCitation[];
  actions: AssistantAction[];
  streaming?: boolean;
  failed?: boolean;
  feedback?: "up" | "down";
};

type LeadState = {
  name: string;
  email: string;
  company: string;
  phone: string;
  message: string;
  consent: boolean;
};

const EMPTY_LEAD: LeadState = {
  name: "",
  email: "",
  company: "",
  phone: "",
  message: "",
  consent: false,
};

function isAssistantAllowed(pathname: string | null): boolean {
  const path = (pathname || "/").replace(/\/$/, "") || "/";
  return !HIDDEN_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
}

function safeInternalPath(path: string | null | undefined): string | null {
  if (typeof path !== "string") return null;
  const value = path.trim();
  if (
    !value ||
    value.length > 300 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[?#\\\x00-\x1f\x7f]/.test(value) ||
    !/^\/[A-Za-z0-9._~/%+\-]*$/.test(value)
  ) {
    return null;
  }
  for (const segment of value.split("/").filter(Boolean)) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) {
      return null;
    }
  }
  return value.replace(/\/$/, "") || "/";
}

function normalizePath(path: string | null | undefined): string {
  return safeInternalPath(path) || "/";
}

function safeAnchor(anchor: string | null | undefined): string | null {
  if (typeof anchor !== "string") return null;
  const value = anchor.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:\-]{0,199}$/.test(value) ? value : null;
}

function deepGetById(id: string, root: ParentNode = document): HTMLElement | null {
  const escaped = id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const direct = root.querySelector<HTMLElement>(`[id="${escaped}"]`);
  if (direct) return direct;
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (element.shadowRoot) {
      const nested = deepGetById(id, element.shadowRoot);
      if (nested) return nested;
    }
  }
  return null;
}

function scrollToTarget(
  anchor: string,
  highlight: boolean,
  timers: number[],
  attempt = 0
): void {
  const safeId = safeAnchor(anchor);
  if (!safeId) return;
  const element = deepGetById(safeId);
  if (element) {
    element.scrollIntoView({ behavior: "smooth", block: "start" });
    if (highlight) {
      const previousOutline = element.style.outline;
      const previousOutlineOffset = element.style.outlineOffset;
      element.classList.add(HIGHLIGHT_CLASS);
      // Inline fallback also works when the captured target is inside a
      // shadow root, where the global assistant stylesheet cannot penetrate.
      element.style.outline = "3px solid #f0ab00";
      element.style.outlineOffset = "5px";
      timers.push(
        window.setTimeout(() => {
          element.classList.remove(HIGHLIGHT_CLASS);
          element.style.outline = previousOutline;
          element.style.outlineOffset = previousOutlineOffset;
        }, HIGHLIGHT_MS)
      );
    }
    return;
  }
  // Captured pages can stream in after client-side navigation.
  if (attempt < 24) {
    timers.push(
      window.setTimeout(
        () => scrollToTarget(safeId, highlight, timers, attempt + 1),
        250
      )
    );
  }
}

function newId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

function isEmbeddedAssistant(): boolean {
  return typeof window !== "undefined" && window.parent !== window;
}

function postEmbeddedNavigation(path: string, anchor?: string | null, highlight = true): void {
  if (!isEmbeddedAssistant()) return;
  window.parent.postMessage(
    { type: "sap-assistant-navigate", path, anchor: safeAnchor(anchor), highlight },
    window.location.origin
  );
}

function modeLabel(status: AssistantStatus | null): string {
  if (!status) return "Website assistant";
  if (status.mode === "local") return "Website index mode";
  if (status.mode === "gemini") return `Gemini · ${status.model}`;
  if (status.mode === "openai") return `OpenAI · ${status.model}`;
  return status.provider || "Website assistant";
}

function renderAnswer(content: string) {
  // The page buttons and Sources carry the links: show a markdown link as its
  // text, and drop bare source numbers such as "[5]".
  const text = content
    .replace(/\[([^\]\n]+)\]\((?:\/|https?:\/\/)[^)\s]*\)/g, "$1")
    .replace(/ ?\[\d+(?:,\s*\d+)*\]/g, "");
  const blocks = text.split(/\n{2,}/);
  return blocks.map((block, blockIndex) => {
    const lines = block.split("\n");
    return (
      <p key={blockIndex}>
        {lines.map((line, lineIndex) => (
          <span key={lineIndex}>
            {lineIndex > 0 && <br />}
            {renderInline(line)}
          </span>
        ))}
      </p>
    );
  });
}

function renderInline(line: string) {
  const parts = line.split("**");
  return parts.map((part, index) =>
    index % 2 === 1 ? <strong key={index}>{part}</strong> : <span key={index}>{part}</span>
  );
}

function dedupeCitations(
  current: AssistantCitation[],
  incoming: AssistantCitation
): AssistantCitation[] {
  if (current.some((item) => item.path === incoming.path)) return current;
  return [...current, incoming];
}

// When the answer comes with page buttons, those buttons are the
// recommendation; a second "Sources" list would repeat them or add the
// weaker search matches the assistant chose not to suggest.
function shownSources(message: ChatMessage): AssistantCitation[] {
  const pageButtons = message.actions.some(
    (action) => action.type === "navigate" || action.type === "suggest_pages"
  );
  return pageButtons ? [] : message.citations;
}

function dedupeActions(
  current: AssistantAction[],
  incoming: AssistantAction
): AssistantAction[] {
  const key = `${incoming.type}|${incoming.path || ""}|${incoming.anchor || ""}`;
  if (
    current.some(
      (item) =>
        `${item.type}|${item.path || ""}|${item.anchor || ""}` === key &&
        !(item.type === "suggest_pages" && incoming.type === "suggest_pages")
    )
  ) {
    return current;
  }
  const items = incoming.items || [];
  return [
    ...current,
    {
      ...incoming,
      items: items.filter(
        (item) => !current.some((existing) =>
          (existing.items || []).some((known) => known.path === item.path)
        )
      ),
    },
  ].filter((item) => item.type !== "suggest_pages" || (item.items || []).length > 0);
}

export default function AssistantWidget() {
  const pathname = usePathname();
  const router = useRouter();
  const allowed = isAssistantAllowed(pathname);
  const allowedRef = useRef(allowed);

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [leadOpen, setLeadOpen] = useState(false);
  const [lead, setLead] = useState<LeadState>(EMPTY_LEAD);
  const [leadState, setLeadState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [leadError, setLeadError] = useState("");

  const conversationIdRef = useRef<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const pendingNavRef = useRef<{ path: string; anchor?: string | null; highlight: boolean } | null>(
    null
  );
  const timersRef = useRef<number[]>([]);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const normalizedPath = normalizePath(pathname);

  useEffect(() => {
    allowedRef.current = allowed;
  }, [allowed]);

  // "Ask Joule" and the contact flyout dispatch this browser event; the old
  // static chat stays as a fallback on routes where the assistant is hidden.
  useEffect(() => {
    const onOpen = (event: Event) => {
      if (!allowedRef.current) return;
      event.preventDefault();
      document.querySelector<HTMLElement>(".sap-joule-chat")?.setAttribute("hidden", "");
      setOpen(true);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!isEmbeddedAssistant()) return;
    document.documentElement.dataset.sapAssistantEmbed = "true";
    document.body.dataset.sapAssistantEmbed = "true";
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === "sap-assistant-open") setOpen(true);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      delete document.documentElement.dataset.sapAssistantEmbed;
      delete document.body.dataset.sapAssistantEmbed;
    };
  }, []);

  useEffect(() => {
    if (!isEmbeddedAssistant()) return;
    window.parent.postMessage(
      { type: "sap-assistant-size", open },
      window.location.origin
    );
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (leadOpen) setLeadOpen(false);
        else setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [leadOpen, open]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      abortRef.current?.abort();
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    if (!open || status || statusError) return;
    const controller = new AbortController();
    getAssistantStatus(controller.signal)
      .then((value) => setStatus(value))
      .catch(() => {
        if (!controller.signal.aborted) setStatusError(true);
      });
    return () => controller.abort();
  }, [open, status, statusError]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, leadOpen]);

  const applyPendingNavigation = useCallback(() => {
    const pending = pendingNavRef.current;
    if (!pending || normalizePath(pending.path) !== normalizedPath) return;
    pendingNavRef.current = null;
    if (pending.anchor) {
      scrollToTarget(pending.anchor, pending.highlight, timersRef.current);
    }
  }, [normalizedPath]);

  useEffect(() => {
    applyPendingNavigation();
  }, [applyPendingNavigation]);

  const navigate = useCallback(
    (path: string | null | undefined, anchor?: string | null, highlight = true) => {
      const target = safeInternalPath(path);
      if (!target) return;
      const safeSection = safeAnchor(anchor);
      if (isEmbeddedAssistant()) {
        postEmbeddedNavigation(target, safeSection, highlight);
        return;
      }
      pendingNavRef.current = { path: target, anchor: safeSection, highlight };
      if (target === normalizedPath) {
        applyPendingNavigation();
      } else {
        router.push(target);
      }
    },
    [applyPendingNavigation, normalizedPath, router]
  );

  const runAction = useCallback(
    (action: AssistantAction) => {
      if (action.type === "navigate") {
        navigate(action.path, action.anchor, action.highlight !== false);
      } else if (action.type === "scroll_to") {
        if (isEmbeddedAssistant() && action.anchor) {
          postEmbeddedNavigation(
            safeInternalPath(action.path) || normalizedPath,
            action.anchor,
            action.highlight !== false
          );
          return;
        }
        if (action.path && normalizePath(action.path) !== normalizedPath) {
          navigate(action.path, action.anchor, action.highlight !== false);
        } else if (action.anchor) {
          scrollToTarget(action.anchor, action.highlight !== false, timersRef.current);
        }
      } else if (action.type === "open_lead_form") {
        setLeadState("idle");
        setLeadError("");
        setLeadOpen(true);
      }
    },
    [navigate, normalizedPath]
  );

  const send = useCallback(
    async (value: string) => {
      const message = value.trim();
      if (!message || busy) return;

      const assistantId = newId("a");
      const userMessage: ChatMessage = {
        id: newId("u"),
        role: "user",
        content: message,
        citations: [],
        actions: [],
      };
      const history = messages
        .filter((item) => item.content.trim())
        .slice(-(status?.limits.maxHistoryTurns ?? 8))
        .map((item) => ({ role: item.role, content: item.content.slice(0, 2000) }));

      setMessages((current) => [
        ...current,
        userMessage,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          citations: [],
          actions: [],
          streaming: true,
        },
      ]);
      setInput("");
      setBusy(true);

      const controller = new AbortController();
      abortRef.current = controller;
      let received = false;
      // A page the visitor asked to open, or the contact form they asked for;
      // it opens once the answer is complete.
      let openPage: AssistantAction | null = null;
      let streamError = "";
      let contextPath = normalizedPath;
      let contextTitle = typeof document !== "undefined" ? document.title : undefined;
      let contextLocale = typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";
      if (isEmbeddedAssistant()) {
        try {
          contextPath = safeInternalPath(window.parent.location.pathname) || contextPath;
          contextTitle = window.parent.document.title || contextTitle;
          contextLocale = window.parent.document.documentElement.lang || contextLocale;
        } catch {
          // A cross-origin parent is ignored; captured pages are normally same-origin.
        }
      }

      try {
        await streamAssistantChat(
          {
            message,
            conversationId: conversationIdRef.current,
            page: { path: contextPath, title: contextTitle },
            history,
            locale: contextLocale,
          },
          {
            onMeta: (meta) => {
              if (meta.conversationId) conversationIdRef.current = meta.conversationId;
            },
            onToken: (text) => {
              received = true;
              setMessages((current) =>
                current.map((item) =>
                  item.id === assistantId
                    ? { ...item, content: item.content + text }
                    : item
                )
              );
            },
            onCitation: (citation) => {
              setMessages((current) =>
                current.map((item) =>
                  item.id === assistantId
                    ? { ...item, citations: dedupeCitations(item.citations, citation) }
                    : item
                )
              );
            },
            onAction: (action) => {
              if ((action.type === "navigate" || action.type === "open_lead_form") && !openPage) {
                openPage = action;
              }
              setMessages((current) =>
                current.map((item) =>
                  item.id === assistantId
                    ? { ...item, actions: dedupeActions(item.actions, action) }
                    : item
                )
              );
            },
            onError: (error) => {
              streamError = error.message;
            },
          },
          controller.signal
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          streamError =
            error instanceof Error
              ? error.message
              : "The assistant is unavailable right now.";
        }
      } finally {
        if (controller.signal.aborted) {
          setMessages((current) =>
            current.map((item) =>
              item.id === assistantId
                ? {
                    ...item,
                    content: `${item.content}${item.content ? "\n\n" : ""}(Response stopped.)`,
                    streaming: false,
                  }
                : item
            )
          );
        } else {
          setMessages((current) =>
            current.map((item) => {
              if (item.id !== assistantId) return item;
              let content = item.content;
              if (streamError) {
                content = content
                  ? `${content}\n\n${streamError}`
                  : streamError;
              }
              if (!content) {
                content =
                  "I couldn't find a confident answer in the website content. Try a product name, or ask me to open the contact form for a human consultation.";
              }
              return {
                ...item,
                content,
                streaming: false,
                failed: Boolean(streamError) && !received,
              };
            })
          );
        }
        setBusy(false);
        abortRef.current = null;
        if (openPage && !controller.signal.aborted) runAction(openPage);
      }
    },
    [busy, messages, normalizedPath, runAction, status?.limits.maxHistoryTurns]
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    conversationIdRef.current = undefined;
    setMessages([]);
    setInput("");
    setBusy(false);
    setLeadOpen(false);
    setLead(EMPTY_LEAD);
    setLeadState("idle");
    setLeadError("");
  }, []);

  const openLead = useCallback(() => {
    setLeadState("idle");
    setLeadError("");
    setLeadOpen(true);
  }, []);

  const submitLead = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (leadState === "sending") return;
      if (!lead.name.trim() || !lead.email.trim()) {
        setLeadError("Please add your name and business email.");
        setLeadState("error");
        return;
      }
      if (!lead.consent) {
        setLeadError("Please tick the consent box before submitting.");
        setLeadState("error");
        return;
      }
      setLeadState("sending");
      setLeadError("");
      try {
        const result = await submitAssistantLead({
          name: lead.name.trim(),
          email: lead.email.trim(),
          company: lead.company.trim() || undefined,
          phone: lead.phone.trim() || undefined,
          message: lead.message.trim().slice(0, MAX_LEAD_MESSAGE) || undefined,
          consent: true,
          consentVersion: CONSENT_VERSION,
          conversationId: conversationIdRef.current,
          pagePath: normalizedPath,
        });
        if (!result.ok || result.persisted === false) {
          setLeadError(
            result.message || "We couldn't store your request. Please contact SAP directly."
          );
          setLeadState("error");
          return;
        }
        setLeadState("sent");
        setLead(EMPTY_LEAD);
      } catch (error) {
        setLeadError(
          error instanceof Error ? error.message : "We couldn't send your request. Please try again."
        );
        setLeadState("error");
      }
    },
    [lead, leadState, normalizedPath]
  );

  const rate = useCallback(
    (messageId: string, rating: "up" | "down") => {
      setMessages((current) =>
        current.map((item) => (item.id === messageId ? { ...item, feedback: rating } : item))
      );
      void submitAssistantFeedback({
        conversationId: conversationIdRef.current,
        messageId,
        rating,
      });
    },
    []
  );

  const composerHint = useMemo(() => {
    if (statusError) return "Assistant backend is not reachable.";
    if (status && !status.enabled) return "The assistant is currently disabled.";
    if (status && !status.configured) return "The assistant is not configured yet.";
    return null;
  }, [status, statusError]);

  if (!allowed) return null;

  return (
    <div className="sap-ai-root">
      {!open && (
        <button
          type="button"
          className="sap-ai-launcher"
          onClick={() => setOpen(true)}
          aria-label="Open the SAP website assistant"
        >
          <span className="sap-ai-launcher-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20">
              <path
                fill="currentColor"
                d="M12 2a8 8 0 0 0-8 8c0 2.2.9 4.2 2.4 5.7L5 22l5.2-1.6c.6.1 1.2.2 1.8.2a8 8 0 1 0 0-16Zm-3.2 9.4a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Zm3.2 0a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Zm3.2 0a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Z"
              />
            </svg>
          </span>
          <span>Ask SAP</span>
        </button>
      )}

      {open && (
        <section
          className="sap-ai-panel"
          role="dialog"
          aria-label="SAP website assistant"
          aria-modal="false"
        >
          <header className="sap-ai-header">
            <div className="sap-ai-heading">
              <span className="sap-ai-avatar" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20">
                  <path
                    fill="currentColor"
                    d="M12 2a8 8 0 0 0-8 8c0 2.2.9 4.2 2.4 5.7L5 22l5.2-1.6c.6.1 1.2.2 1.8.2a8 8 0 1 0 0-16Z"
                  />
                </svg>
              </span>
              <span>
                <strong>SAP Assistant</strong>
                <small>
                  {statusError ? "Offline" : modeLabel(status)}
                  {status ? " · grounded in this site" : ""}
                </small>
              </span>
            </div>
            <div className="sap-ai-header-tools">
              <button type="button" onClick={reset} aria-label="Start a new conversation">
                New
              </button>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant">
                &times;
              </button>
            </div>
          </header>

          <div className="sap-ai-body" ref={logRef} aria-live="polite">
            {messages.length === 0 && (
              <div className="sap-ai-welcome">
                <p className="sap-ai-eyebrow">Welcome</p>
                <h2>How can I help with SAP?</h2>
                <p>
                  I can explain SAP products, find the right page on this website, and help you
                  ask for a consultation. Answers are grounded in the pages here.
                </p>
                {status?.disclosure && <p className="sap-ai-disclosure">{status.disclosure}</p>}
                <div className="sap-ai-prompts">
                  {WELCOME_PROMPTS.map((prompt) => (
                    <button key={prompt} type="button" onClick={() => void send(prompt)}>
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) => (
              <article
                key={message.id}
                className={
                  message.role === "user" ? "sap-ai-msg sap-ai-msg-user" : "sap-ai-msg sap-ai-msg-bot"
                }
              >
                <div className="sap-ai-bubble">
                  {message.role === "assistant" ? (
                    <>
                      {message.content ? renderAnswer(message.content) : null}
                      {message.streaming && <span className="sap-ai-typing" aria-label="Thinking" />}
                    </>
                  ) : (
                    <p>{message.content}</p>
                  )}
                </div>

                {message.role === "assistant" && shownSources(message).length > 0 && (
                  <div className="sap-ai-sources">
                    <span>Sources</span>
                    {shownSources(message).slice(0, 6).map((citation) => (
                      <button
                        key={`${citation.path}#${citation.anchor || ""}`}
                        type="button"
                        onClick={() => navigate(citation.path, citation.anchor, true)}
                        title={citation.snippet || citation.path}
                      >
                        {citation.title || citation.path}
                      </button>
                    ))}
                  </div>
                )}

                {message.role === "assistant" && message.actions.length > 0 && (
                  <div className="sap-ai-actions">
                    {message.actions.map((action, index) => {
                      if (action.type === "suggest_pages") {
                        return (action.items || []).map((item) => (
                          <button
                            key={`${message.id}-${item.path}`}
                            type="button"
                            className="sap-ai-chip"
                            onClick={() => navigate(item.path, null, false)}
                          >
                            {item.title}
                          </button>
                        ));
                      }
                      return (
                        <button
                          key={`${message.id}-${action.type}-${index}`}
                          type="button"
                          className="sap-ai-action"
                          onClick={() => runAction(action)}
                        >
                          {action.type === "open_lead_form"
                            ? action.label || "Talk to SAP"
                            : action.type === "scroll_to"
                              ? action.label || "Show this section"
                              : action.label || "Open page"}
                        </button>
                      );
                    })}
                  </div>
                )}

                {message.role === "assistant" && !message.streaming && message.content && (
                  <div className="sap-ai-feedback">
                    <span>Was this helpful?</span>
                    <button
                      type="button"
                      className={message.feedback === "up" ? "is-on" : ""}
                      aria-label="Helpful"
                      onClick={() => rate(message.id, "up")}
                    >
                      &#128077;
                    </button>
                    <button
                      type="button"
                      className={message.feedback === "down" ? "is-on" : ""}
                      aria-label="Not helpful"
                      onClick={() => rate(message.id, "down")}
                    >
                      &#128078;
                    </button>
                    {message.failed && <span className="sap-ai-inline-error">Connection issue</span>}
                  </div>
                )}
              </article>
            ))}

            {leadOpen && (
              <div className="sap-ai-lead">
                {leadState === "sent" ? (
                  <div className="sap-ai-lead-success" role="status">
                    <h3>Thank you</h3>
                    <p>
                      Your request has been received. An SAP specialist will follow up using the
                      details you provided.
                    </p>
                    <button type="button" onClick={() => setLeadOpen(false)}>
                      Back to chat
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="sap-ai-lead-head">
                      <h3>Talk to SAP</h3>
                      <button
                        type="button"
                        onClick={() => setLeadOpen(false)}
                        aria-label="Close form"
                      >
                        &times;
                      </button>
                    </div>
                    <p className="sap-ai-lead-intro">
                      Share your details and consent, and we&apos;ll route you to the right SAP
                      specialist. This form is never pre-filled from the chat.
                    </p>
                    <form onSubmit={submitLead} noValidate>
                      <label>
                        <span>Full name *</span>
                        <input
                          value={lead.name}
                          autoComplete="name"
                          required
                          maxLength={120}
                          onChange={(event) => setLead({ ...lead, name: event.target.value })}
                        />
                      </label>
                      <label>
                        <span>Business email *</span>
                        <input
                          type="email"
                          value={lead.email}
                          autoComplete="email"
                          required
                          maxLength={254}
                          onChange={(event) => setLead({ ...lead, email: event.target.value })}
                        />
                      </label>
                      <div className="sap-ai-lead-row">
                        <label>
                          <span>Company</span>
                          <input
                            value={lead.company}
                            autoComplete="organization"
                            maxLength={200}
                            onChange={(event) => setLead({ ...lead, company: event.target.value })}
                          />
                        </label>
                        <label>
                          <span>Phone</span>
                          <input
                            type="tel"
                            value={lead.phone}
                            autoComplete="tel"
                            maxLength={40}
                            onChange={(event) => setLead({ ...lead, phone: event.target.value })}
                          />
                        </label>
                      </div>
                      <label>
                        <span>What would you like help with?</span>
                        <textarea
                          rows={3}
                          value={lead.message}
                          maxLength={MAX_LEAD_MESSAGE}
                          onChange={(event) => setLead({ ...lead, message: event.target.value })}
                        />
                      </label>
                      <label className="sap-ai-consent">
                        <input
                          type="checkbox"
                          checked={lead.consent}
                          onChange={(event) => setLead({ ...lead, consent: event.target.checked })}
                        />
                        <span>
                          I consent to SAP contacting me about this request. See the{" "}
                          <a href="/about/legal/privacy" target="_blank" rel="noreferrer">
                            privacy statement
                          </a>
                          .
                        </span>
                      </label>
                      {leadError && <p className="sap-ai-lead-error">{leadError}</p>}
                      <button
                        type="submit"
                        className="sap-ai-lead-submit"
                        disabled={leadState === "sending"}
                      >
                        {leadState === "sending" ? "Sending…" : "Request a consultation"}
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}
          </div>

          <form
            className="sap-ai-composer"
            onSubmit={(event) => {
              event.preventDefault();
              if (busy) {
                stop();
              } else {
                void send(input);
              }
            }}
          >
            <button
              type="button"
              className="sap-ai-lead-open"
              onClick={openLead}
              aria-label="Talk to SAP"
              title="Talk to SAP"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H8l-4 4V5a1 1 0 0 1 1-1Zm3 5a1 1 0 1 0 0 2h10a1 1 0 1 0 0-2H7Zm0 4a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2H7Z"
                />
              </svg>
            </button>
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={composerHint || "Ask about SAP products, services, or training"}
              aria-label="Message"
              maxLength={status?.limits.maxMessageChars ?? 1000}
              autoComplete="off"
            />
            <button
              type="submit"
              className={busy ? "sap-ai-send is-stop" : "sap-ai-send"}
              aria-label={busy ? "Stop response" : "Send message"}
              disabled={Boolean(composerHint) && !busy}
            >
              {busy ? (
                <span className="sap-ai-stop-square" aria-hidden="true" />
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M3.4 20.4 21.8 12 3.4 3.6l.1 6.6L15 12 3.5 13.8l-.1 6.6Z"
                  />
                </svg>
              )}
            </button>
          </form>
          <p className="sap-ai-footnote">
            Answers come from this website&apos;s content. Do not share passwords or sensitive
            personal data in chat.
          </p>
        </section>
      )}
    </div>
  );
}
