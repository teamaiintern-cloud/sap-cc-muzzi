"""Orchestration for the grounded SAP assistant.

The service owns retrieval, prompt construction, the bounded tool loop, action
validation, and the SSE event vocabulary.  Providers only translate messages
to/from their vendor SDK.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, AsyncIterator

from ..config import Settings, get_settings
from ..schemas_assistant import (
    ActionItem,
    AssistantAction,
    AssistantLimits,
    AssistantStatus,
    ChatRequest,
    ChatResponse,
    Citation,
    UsageModel,
)
from ..services.guide_index import GuideIndex, get_index, tokenize
from .base import (
    AIError,
    AINotConfigured,
    AIProvider,
    AIRateLimited,
    CompletionRequest,
    Message,
    StreamEvent,
    ToolCall,
    Usage,
)
from .factory import get_provider
from .prompts import build_system_prompt, format_context, format_history
from .resilience import get_rate_limiter, get_token_budget, stream_with_retries
from .tools import (
    ACTION_TOOLS,
    READ_ONLY_TOOLS,
    english_variant,
    execute_read_tool,
    openai_tool_definitions,
    prefer_english,
    validate_action_call,
)

MAX_TOOL_ITERATIONS = 3
MAX_CONTEXT_PASSAGES = 6


class AssistantService:
    def __init__(
        self,
        settings: Settings | None = None,
        provider: AIProvider | None = None,
        index: GuideIndex | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.provider = provider or get_provider(self.settings)
        self.index = index or get_index()

    # -- status -------------------------------------------------------------
    def status(self) -> AssistantStatus:
        mode = self.provider.mode
        disclosure = "Answers are grounded in this website's content."
        if mode == "local":
            requested = self.settings.ai_provider.strip().lower()
            missing_key = {
                "openai": "OPENAI_API_KEY",
                "gemini": "GEMINI_API_KEY",
            }.get(requested)
            if missing_key:
                disclosure = (
                    f"Local knowledge mode: {missing_key} is not set, so answers come "
                    "directly from the website index. Add a provider key to enable conversational AI."
                )
            else:
                disclosure = "Local knowledge mode: answers come directly from this website's index."
        return AssistantStatus(
            enabled=self.settings.assistant_enabled,
            provider=self.provider.name,
            model=self.provider.model,
            mode=mode,
            configured=self.provider.configured,
            index_loaded=self.index.loaded,
            page_count=self.index.page_count,
            built_at=self.index.built_at,
            limits=AssistantLimits(
                max_message_chars=self.settings.assistant_max_message_chars,
                max_history_turns=self.settings.assistant_max_history_turns,
                rate_limit_per_minute=self.settings.assistant_rate_limit_per_minute,
                daily_token_budget=self.settings.assistant_daily_token_budget,
            ),
            disclosure=disclosure,
        )

    # -- preflight ----------------------------------------------------------
    def preflight(self, request: ChatRequest, client_key: str) -> None:
        if not self.settings.assistant_enabled:
            raise AINotConfigured("The assistant is currently disabled.")
        if not self.provider.configured:
            raise AINotConfigured(
                getattr(self.provider, "reason", "The AI provider is not configured.")
            )
        if len(request.message) > self.settings.assistant_max_message_chars:
            raise AINotConfigured(
                f"Please keep questions under {self.settings.assistant_max_message_chars} characters."
            )
        limiter = get_rate_limiter(self.settings)
        # Do not let callers evade the per-client limit by minting arbitrary
        # session IDs; session IDs are for UI continuity, not authorization.
        allowed, retry_after = limiter.check(client_key)
        if not allowed:
            error = AIRateLimited(
                "You're sending messages quickly. Please wait a moment and try again."
            )
            error.retry_after = int(retry_after)  # type: ignore[attr-defined]
            raise error
        get_token_budget(self.settings).check()

    # -- retrieval ----------------------------------------------------------
    def _page_doc(self, request: ChatRequest) -> dict[str, Any] | None:
        if request.page and request.page.path:
            doc = self.index.get_by_path(request.page.path)
            if doc:
                return doc
            return {
                "path": request.page.path,
                "title": request.page.title or request.page.path,
                "description": "",
                "headings": [],
                "body": "",
            }
        return None

    def _passages(self, request: ChatRequest) -> list[dict[str, Any]]:
        passages: list[dict[str, Any]] = []
        seen: set[tuple[str, str | None]] = set()

        page = self._page_doc(request)
        if page:
            key = (page.get("path", ""), None)
            seen.add(key)
            passages.append(
                {
                    "path": page.get("path", ""),
                    "title": page.get("title", ""),
                    "description": page.get("description", ""),
                    "anchor": None,
                    "sectionText": (page.get("body") or "")[:1400],
                }
            )

        results = self.index.search(request.message, limit=MAX_CONTEXT_PASSAGES)
        results = [english_variant(self.index, item) for item in results]
        if not request.locale or request.locale.lower().startswith("en"):
            results = prefer_english(results)
        for item in results:
            key = (item.get("path", ""), item.get("anchor"))
            if page and item.get("path") == page.get("path"):
                # The search found the current page too: it answers the question.
                passages[0]["matched"] = True
            if key in seen:
                continue
            seen.add(key)
            passages.append(item)
        return passages[:MAX_CONTEXT_PASSAGES]

    @staticmethod
    def _citation(item: dict[str, Any]) -> Citation:
        snippet = (
            item.get("sectionText")
            or item.get("snippet")
            or item.get("description")
            or ""
        )
        snippet = " ".join(str(snippet).split())[:240]
        return Citation(
            path=item.get("path", ""),
            title=item.get("title", ""),
            anchor=item.get("anchor"),
            snippet=snippet,
        )

    # -- prompt -------------------------------------------------------------
    def _messages(self, request: ChatRequest, system: str) -> list[Message]:
        messages: list[Message] = [
            Message(role="system", content=system),
        ]
        for turn in format_history(
            [turn.model_dump() for turn in request.history],
            self.settings.assistant_max_history_turns,
        ):
            messages.append(Message(role=turn["role"], content=turn["content"]))
        messages.append(Message(role="user", content=request.message))
        return messages

    # -- streaming ----------------------------------------------------------
    async def stream_chat(
        self, request: ChatRequest, client_key: str, preflight: bool = True
    ) -> AsyncIterator[dict[str, Any]]:
        conversation_id = request.conversation_id or uuid.uuid4().hex
        if preflight:
            try:
                self.preflight(request, client_key)
            except AIError as exc:
                yield _error_event(exc)
                return

        provider = self.provider
        mode = provider.mode
        yield {
            "event": "meta",
            "data": {
                "conversationId": conversation_id,
                "provider": provider.name,
                "model": provider.model,
                "mode": mode,
            },
        }

        passages = self._passages(request)
        current_path = request.page.path if request.page else None
        citations: list[Citation] = []
        # The visitor is already on the current page; listing it as a source
        # (the home page under every question) only hides the real matches,
        # unless the search found that page for this question too.
        seen_citations: set[str] = set()
        if current_path and not (passages and passages[0].get("matched")):
            seen_citations.add(current_path)
        for item in passages[:4]:
            citation = self._citation(item)
            key = citation.path
            if key in seen_citations or not citation.path:
                continue
            seen_citations.add(key)
            citations.append(citation)

        page = self._page_doc(request)
        system = build_system_prompt(page, format_context(passages))
        if request.locale and request.locale != "en":
            system += f"\nVisitor locale: {request.locale}."
        messages = self._messages(request, system)

        usage = Usage()
        actions: list[dict[str, Any]] = []
        seen_actions: set[tuple[str, str | None]] = set()
        answer_parts: list[str] = []
        finish_reason = "stop"

        try:
            for iteration in range(MAX_TOOL_ITERATIONS):
                req = CompletionRequest(
                    messages=messages,
                    system=system,
                    tools=openai_tool_definitions(),
                    temperature=self.settings.ai_temperature,
                    max_tokens=self.settings.ai_max_tokens,
                    model=self.settings.ai_model,
                )
                text_parts: list[str] = []
                tool_calls: list[ToolCall] = []
                iteration_usage = Usage()
                iteration_finish = "stop"

                async for event in stream_with_retries(
                    lambda: provider.stream(req),
                    max_retries=self.settings.ai_max_retries,
                ):
                    if event.type == "text" and event.text:
                        text_parts.append(event.text)
                        answer_parts.append(event.text)
                        yield {"event": "token", "data": {"text": event.text}}
                    elif event.type == "tool_call" and event.tool_call is not None:
                        tool_calls.append(event.tool_call)
                    elif event.type == "done":
                        iteration_usage = event.usage or Usage()
                        iteration_finish = event.finish_reason or "stop"

                usage.add(iteration_usage)
                finish_reason = iteration_finish
                text = "".join(text_parts)

                read_calls = [call for call in tool_calls if call.name in READ_ONLY_TOOLS]
                action_calls = [call for call in tool_calls if call.name in ACTION_TOOLS]

                for call in action_calls:
                    action = validate_action_call(
                        self.index,
                        call,
                        current_path=request.page.path if request.page else None,
                    )
                    if not action:
                        continue
                    key = (action.get("type", ""), action.get("path") or action.get("anchor"))
                    if key in seen_actions:
                        continue
                    seen_actions.add(key)
                    actions.append(action)

                    # Make sure a recommended/opened page is also a citation.
                    citation_paths: list[str] = []
                    if action.get("type") == "navigate" and action.get("path"):
                        citation_paths = [action["path"]]
                    elif action.get("type") == "suggest_pages":
                        citation_paths = [item.get("path", "") for item in action.get("items", [])]
                    for path in citation_paths:
                        doc = self.index.get_by_path(path)
                        if not doc:
                            continue
                        citation = Citation(
                            path=doc.get("path", path),
                            title=doc.get("title", ""),
                            anchor=None,
                            snippet=" ".join(str(doc.get("description") or "").split())[:240],
                        )
                        citation_key = citation.path
                        if citation_key in seen_citations:
                            continue
                        seen_citations.add(citation_key)
                        citations.append(citation)

                last_turn = iteration == MAX_TOOL_ITERATIONS - 1
                if not read_calls and action_calls and not text.strip() and not last_turn:
                    # The model chose pages but wrote nothing. Tell it the
                    # buttons will be shown and ask for the answer text, so the
                    # visitor gets an explanation and not just a list.
                    messages.append(
                        Message(role="assistant", content="", tool_calls=action_calls)
                    )
                    for call in action_calls:
                        messages.append(
                            Message(
                                role="tool",
                                name=call.name,
                                tool_call_id=call.id,
                                content=json.dumps({
                                    "status": "The interface shows this to the visitor "
                                    "after your reply. Now write the answer text for "
                                    "the visitor; do not call this tool again.",
                                }),
                            )
                        )
                    continue

                if not read_calls or last_turn:
                    break

                # Feed read-only results back to the model for one more turn.
                messages.append(
                    Message(
                        role="assistant",
                        content=text,
                        # Do not echo action calls into a follow-up model turn:
                        # only read tools are executed in this server-side loop,
                        # and each replayed tool call must have a matching result.
                        tool_calls=read_calls,
                    )
                )
                for call in read_calls:
                    result = execute_read_tool(self.index, call)
                    messages.append(
                        Message(
                            role="tool",
                            name=call.name,
                            tool_call_id=call.id,
                            content=json.dumps(result, ensure_ascii=False)[:8000],
                        )
                    )
                    if call.name == "search_site":
                        for item in result.get("results", [])[:3]:
                            citation = self._citation(item)
                            key = citation.path
                            if key in seen_citations or not citation.path:
                                continue
                            seen_citations.add(key)
                            citations.append(citation)

            # Sources go out once the answer is known. Page buttons already
            # show the recommendation; otherwise keep only the pages the
            # answer talks about, so an off-topic reply lists no search noise.
            answer_text = "".join(answer_parts)
            page_actions = any(a.get("type") in ("navigate", "suggest_pages") for a in actions)
            if answer_text.strip() and not page_actions:
                citations = [c for c in citations if _answer_mentions(answer_text, c)]
            for citation in citations:
                yield {"event": "citation", "data": citation.model_dump(by_alias=True)}

            # Emit validated actions only after the final model turn.
            for action in actions:
                yield {"event": "action", "data": action}

            if not answer_parts:
                # The model may answer only with an action (open or suggest a
                # page); then say so instead of claiming nothing was found.
                if any(a.get("type") == "navigate" for a in actions):
                    fallback = "Here is the page on this website that covers it."
                elif any(a.get("type") == "suggest_pages" for a in actions):
                    fallback = "These pages on this website cover it."
                elif any(a.get("type") == "open_lead_form" for a in actions):
                    fallback = (
                        "You can reach SAP's team through the secure contact form: "
                        "share your details there and they will get in touch."
                    )
                elif citations:
                    fallback = "These pages on this website are the closest match:"
                else:
                    fallback = (
                        "I couldn't find a confident answer in the website content. "
                        "Try a product name, or ask me to open the contact form for a human consultation."
                    )
                answer_parts.append(fallback)
                yield {"event": "token", "data": {"text": fallback}}

            budget = get_token_budget(self.settings)
            budget.consume(usage.total_tokens)
            yield {
                "event": "done",
                "data": {
                    "conversationId": conversation_id,
                    "finishReason": finish_reason,
                    "usage": _usage_dict(usage),
                    "citations": [item.model_dump(by_alias=True) for item in citations],
                    "actions": actions,
                    "provider": provider.name,
                    "model": provider.model,
                    "mode": mode,
                },
            }
        except AIError as exc:
            if exc.code == "not_configured":
                yield _error_event(exc)
                return
            # The AI provider is busy or dropped the answer part-way: still
            # help the visitor with the pages already chosen or found.
            for event in self._busy_fallback(
                passages, citations, actions, bool(answer_parts),
                conversation_id, provider, mode, current_path,
            ):
                yield event
        except Exception as exc:  # noqa: BLE001 - never leak internals to the browser
            yield _error_event(
                AIError("The assistant hit an unexpected error. Please try again.")
            )
            _ = exc

    def _busy_fallback(
        self,
        passages: list[dict[str, Any]],
        citations: list[Citation],
        actions: list[dict[str, Any]],
        partial: bool,
        conversation_id: str,
        provider: Any,
        mode: str,
        current_path: str | None,
    ) -> list[dict[str, Any]]:
        items: list[dict[str, str]] = []
        for item in passages:
            path = item.get("path", "")
            if not path or path == current_path or any(i["path"] == path for i in items):
                continue
            items.append({"path": path, "title": str(item.get("title") or path)[:120]})
            if len(items) >= 4:
                break
        events: list[dict[str, Any]] = [
            {"event": "citation", "data": item.model_dump(by_alias=True)} for item in citations
        ]
        chosen = list(actions)
        if items and not any(a.get("type") in ("navigate", "suggest_pages") for a in chosen):
            chosen.append({
                "id": "fallback-suggest",
                "reason": "",
                "type": "suggest_pages",
                "items": items,
            })
        events.extend({"event": "action", "data": action} for action in chosen)
        if partial:
            text = "\n\n(The answer was cut short. The pages below cover your question.)"
        elif chosen:
            text = (
                "The AI assistant is busy right now, so here are the pages on this "
                "website that best match your question:"
            )
        else:
            text = "The AI assistant is busy right now. Please try again in a moment."
        events.append({"event": "token", "data": {"text": text}})
        events.append({
            "event": "done",
            "data": {
                "conversationId": conversation_id,
                "finishReason": "provider_busy",
                "usage": _usage_dict(Usage()),
                "citations": [item.model_dump(by_alias=True) for item in citations],
                "actions": [e["data"] for e in events if e["event"] == "action"],
                "provider": provider.name,
                "model": provider.model,
                "mode": mode,
            },
        })
        return events

    async def collect_chat(self, request: ChatRequest, client_key: str) -> ChatResponse:
        answer: list[str] = []
        citations: list[Citation] = []
        actions: list[AssistantAction] = []
        meta: dict[str, Any] = {}
        usage = UsageModel()
        finish = "stop"

        async for event in self.stream_chat(request, client_key):
            kind = event["event"]
            data = event["data"]
            if kind == "token":
                answer.append(str(data.get("text", "")))
            elif kind == "citation":
                citations.append(Citation.model_validate(data))
            elif kind == "action":
                actions.append(AssistantAction.model_validate(data))
            elif kind == "meta":
                meta = data
            elif kind == "done":
                usage = UsageModel.model_validate(data.get("usage") or {})
                finish = str(data.get("finishReason", "stop"))
            elif kind == "error":
                code = data.get("code", "ai_error")
                message = data.get("message", "The assistant is unavailable right now.")
                if code == "rate_limited":
                    raise AIRateLimited(message)
                if code == "not_configured":
                    raise AINotConfigured(message)
                raise AIError(message)

        return ChatResponse(
            conversation_id=str(meta.get("conversationId") or uuid.uuid4().hex),
            answer="".join(answer).strip(),
            citations=citations,
            actions=actions,
            provider=str(meta.get("provider") or self.provider.name),
            model=str(meta.get("model") or self.provider.model),
            mode=str(meta.get("mode") or self.provider.mode),
            finish_reason=finish,
            usage=usage,
        )


def get_service() -> AssistantService:
    settings = get_settings()
    return AssistantService(
        settings=settings,
        provider=get_provider(settings),
        index=get_index(),
    )


_GENERIC_TERMS = {
    "sap", "solution", "software", "business", "product", "service", "cloud",
    "account", "learning", "management", "help", "customer", "story", "review",
}


def _answer_mentions(answer: str, citation: Citation) -> bool:
    """True when the answer talks about the page: it shares distinctive title
    words with it (two of them for a title that has three or more)."""
    title_terms = set(tokenize(citation.title)) - _GENERIC_TERMS
    shared = title_terms & set(tokenize(answer))
    return len(shared) >= (2 if len(title_terms) >= 3 else 1)


def _usage_dict(usage: Usage) -> dict[str, int]:
    return {
        "inputTokens": usage.input_tokens,
        "outputTokens": usage.output_tokens,
        "totalTokens": usage.total_tokens,
    }


def _error_event(exc: AIError) -> dict[str, Any]:
    return {
        "event": "error",
        "data": {
            "code": exc.code,
            "message": exc.message,
        },
    }
