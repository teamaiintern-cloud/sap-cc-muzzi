// Client helper for the FastAPI assistant. The API key never reaches the
// browser: this module only talks to our own backend.

import { API_URL, readSession } from "./api";

// Same backend as the rest of the site unless a separate one is configured.
export const ASSISTANT_API_URL = (
  process.env.NEXT_PUBLIC_ASSISTANT_API_URL || API_URL
).replace(/\/$/, "");

export type AssistantMode = "gemini" | "openai" | "local" | "unavailable" | string;

export type AssistantLimits = {
  maxMessageChars: number;
  maxHistoryTurns: number;
  rateLimitPerMinute: number;
  dailyTokenBudget: number;
};

export type AssistantStatus = {
  enabled: boolean;
  provider: string;
  model: string;
  mode: AssistantMode;
  configured: boolean;
  indexLoaded: boolean;
  pageCount: number;
  builtAt?: string | null;
  limits: AssistantLimits;
  disclosure: string;
};

export type AssistantCitation = {
  path: string;
  title: string;
  anchor?: string | null;
  snippet: string;
};

export type AssistantAction = {
  type: "navigate" | "scroll_to" | "suggest_pages" | "open_lead_form";
  id?: string;
  path?: string | null;
  anchor?: string | null;
  highlight?: boolean;
  label?: string | null;
  reason?: string | null;
  items?: { path: string; title: string }[];
};

export type AssistantPage = {
  path: string;
  title?: string;
  heading?: string;
};

export type AssistantHistoryTurn = {
  role: "user" | "assistant";
  content: string;
};

export type ChatPayload = {
  message: string;
  conversationId?: string;
  sessionId?: string;
  page?: AssistantPage;
  history?: AssistantHistoryTurn[];
  locale?: string;
};

export type StreamHandlers = {
  onMeta?: (data: { conversationId: string; provider: string; model: string; mode: string }) => void;
  onToken?: (text: string) => void;
  onCitation?: (citation: AssistantCitation) => void;
  onAction?: (action: AssistantAction) => void;
  onDone?: (data: {
    conversationId: string;
    finishReason: string;
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  }) => void;
  onError?: (error: { code: string; message: string }) => void;
};

export type LeadPayload = {
  name: string;
  email: string;
  company?: string;
  phone?: string;
  message?: string;
  consent: boolean;
  consentVersion?: string;
  conversationId?: string;
  pagePath?: string;
};

const SESSION_KEY = "sap-assistant-session";

export function getAssistantSessionId(): string {
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `s-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    window.localStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return "anon";
  }
}

function authHeaders(): Record<string, string> {
  const session = readSession();
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const data = await response.json();
    const detail = data?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
    if (typeof data?.message === "string") return data.message;
  } catch {}
  return `The assistant is unavailable (${response.status}).`;
}

export async function getAssistantStatus(signal?: AbortSignal): Promise<AssistantStatus> {
  const response = await fetch(`${ASSISTANT_API_URL}/assistant/status`, {
    method: "GET",
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return (await response.json()) as AssistantStatus;
}

export async function streamAssistantChat(
  payload: ChatPayload,
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(`${ASSISTANT_API_URL}/assistant/chat?stream=true`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...authHeaders(),
    },
    body: JSON.stringify({
      ...payload,
      sessionId: payload.sessionId || getAssistantSessionId(),
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  if (!response.body) {
    throw new Error("The assistant returned an empty response.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatch = (event: string, data: unknown) => {
    const value = data as Record<string, unknown>;
    if (event === "meta") {
      handlers.onMeta?.(value as never);
    } else if (event === "token") {
      handlers.onToken?.(String(value.text || ""));
    } else if (event === "citation") {
      handlers.onCitation?.(value as never);
    } else if (event === "action") {
      handlers.onAction?.(value as never);
    } else if (event === "done") {
      handlers.onDone?.(value as never);
    } else if (event === "error") {
      handlers.onError?.({
        code: String(value.code || "ai_error"),
        message: String(value.message || "The assistant is unavailable right now."),
      });
    }
  };

  const drain = (flush = false) => {
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary).replace(/\r/g, "");
      buffer = buffer.slice(boundary + 2);
      if (block.trim()) parseBlock(block, dispatch);
      boundary = buffer.indexOf("\n\n");
    }
    if (flush && buffer.trim()) {
      parseBlock(buffer.replace(/\r/g, ""), dispatch);
      buffer = "";
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      drain();
    }
    buffer += decoder.decode();
    drain(true);
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(block: string, dispatch: (event: string, data: unknown) => void) {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (!dataLines.length) return;
  try {
    dispatch(event, JSON.parse(dataLines.join("\n")));
  } catch {
    // Ignore malformed keepalive/partial frames.
  }
}

export async function submitAssistantLead(payload: LeadPayload): Promise<{
  ok: boolean;
  id?: string;
  persisted?: boolean;
  message?: string;
}> {
  const response = await fetch(`${ASSISTANT_API_URL}/assistant/lead`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...authHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return (await response.json()) as { ok: boolean; id?: string; persisted?: boolean; message?: string };
}

export async function submitAssistantFeedback(payload: {
  conversationId?: string;
  messageId?: string;
  rating?: "up" | "down";
  comment?: string;
}): Promise<void> {
  await fetch(`${ASSISTANT_API_URL}/assistant/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  }).catch(() => undefined);
}
