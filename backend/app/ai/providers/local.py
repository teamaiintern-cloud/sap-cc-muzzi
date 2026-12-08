"""Offline provider backed by the local BM25F guide index.

It keeps the assistant fully usable (and testable) before a Gemini key is
added.  It is intentionally transparent: the status endpoint reports
``mode: "local"`` and the widget shows that it is using the website index.
"""

from __future__ import annotations

import re
from typing import Any, AsyncIterator

from ...services.guide_index import GuideIndex, get_index
from ..base import AIProvider, AIResponse, CompletionRequest, Message, StreamEvent, ToolCall, Usage
from ..tools import action_tool_call, english_variant, prefer_english

_GREETING = re.compile(r"^(hi|hello|hey|salam|assalam|assalamualaikum|good (morning|afternoon|evening))\b", re.I)
_OPEN = re.compile(r"\b(open|go to|goto|show me|take me|navigate|le chalo|kholo|dikhao)\b", re.I)
_CONTACT = re.compile(r"\b(contact|consult|consultation|demo|talk|call me|sales|specialist|rabta|baat)\b", re.I)
_WHAT_IS_SAP = re.compile(r"\b(what is sap|sap kya|about sap|sap meaning|define sap)\b", re.I)
_MODULES = re.compile(r"\b(module|modules|sap modules|components)\b", re.I)
_LEARNING_CLASS = re.compile(
    r"\b(sap learning class|learning class|classroom training|in[- ]person.{0,30}virtual)\b",
    re.I,
)
_LEARNING = re.compile(
    r"\b(sap learning|learning journey|learning journeys|learning path|learning paths|learn sap)\b",
    re.I,
)
_FOLLOW_UP = re.compile(
    r"\b(more|that|those|them|it|this|also|same|what about|tell me|explain further)\b",
    re.I,
)

_CURATED: list[tuple[re.Pattern[str], str]] = [
    (_WHAT_IS_SAP, "/about/what-is-sap"),
    (_LEARNING_CLASS, "/content/sap-learning-class-in-person-virtual"),
    (_LEARNING, "/learning"),
    (_MODULES, "/topics/erp/erp-applications"),
    (re.compile(r"\b(joule|ai assistant|sap ai|artificial intelligence)\b", re.I), "/products/artificial-intelligence"),
    (re.compile(r"\b(training|certification|course|learn sap|seekhna)\b", re.I), "/training-certification"),
    (re.compile(r"\b(support|help|ticket|madad)\b", re.I), "/services-support"),
]


def _tokens(text: str) -> list[str]:
    return re.findall(r"\S+\s*", text)


class LocalProvider(AIProvider):
    name = "local"
    mode = "local"
    configured = True

    def __init__(self, index: GuideIndex | None = None, model: str = "site-index") -> None:
        self._index = index
        self.model = model

    @property
    def index(self) -> GuideIndex:
        return self._index or get_index()

    def _pick(self, query: str) -> list[dict[str, Any]]:
        for pattern, path in _CURATED:
            if pattern.search(query):
                doc = self.index.get_by_path(path)
                if doc:
                    results = self.index.search(doc.get("title", query), limit=4)
                    merged = [
                        {
                            "path": doc.get("path", path),
                            "title": doc.get("title", ""),
                            "description": doc.get("description", ""),
                            "anchor": None,
                            "sectionText": (doc.get("body") or "")[:900],
                        }
                    ]
                    for item in results:
                        if item.get("path") != doc.get("path"):
                            merged.append(english_variant(self.index, item))
                    return merged[:4]
        return prefer_english(
            [english_variant(self.index, item) for item in self.index.search(query, limit=4)]
        )

    def _answer(self, query: str, retrieval_query: str | None = None) -> tuple[str, list[ToolCall]]:
        if _GREETING.search(query.strip()):
            doc = self.index.get_by_path("/about/what-is-sap")
            title = (doc or {}).get("title", "What is SAP?")
            text = (
                "Hello! I'm SAP Guide, the assistant for this website. "
                "I can explain SAP products, find relevant pages, and help you ask for a consultation.\n\n"
                f"A good place to start is “{title}”. "
                "You can ask me things like “What is SAP?”, “I need HR software”, "
                "or “Open the training page”."
            )
            return text, [self._suggest(["/about/what-is-sap", "/products", "/training-certification"])]

        results = self._pick(retrieval_query or query)
        actions: list[ToolCall] = []

        if not results:
            text = (
                "I couldn't find that in the website content I have. "
                "Try a product name such as SAP S/4HANA, SuccessFactors, Ariba, or SAP Business Technology Platform, "
                "or ask for a human consultation and I'll open the contact form."
            )
            if _CONTACT.search(query):
                actions.append(action_tool_call("request_lead_form", {"reason": "Visitor asked for a consultation."}))
            return text, actions

        top = results[0]
        title = top.get("title") or top.get("path", "")
        path = top.get("path", "")
        description = (top.get("description") or "").strip()
        section = (top.get("sectionText") or top.get("snippet") or "").strip()
        section = re.sub(r"\s+", " ", section)
        if len(section) > 520:
            section = section[:520].rsplit(" ", 1)[0].rstrip(" ,;:") + "…"

        lines = [f"Here's what I found on the SAP website for “{query.strip()}”."]
        lines.append("")
        lines.append(title)
        if description:
            lines.append(description)
        if section and section.lower() not in description.lower():
            lines.append(section)
        lines.append("")

        others = [item for item in results[1:4] if item.get("path") != path]
        if others:
            lines.append("Related pages:")
            for item in others:
                lines.append(f"• {item.get('title') or item.get('path')}")
            lines.append("")

        if _OPEN.search(query):
            actions.append(
                action_tool_call(
                    "navigate",
                    {
                        "path": path,
                        "anchor": top.get("anchor"),
                        "highlight": True,
                        "label": f"Open {title}",
                        "reason": "The visitor asked to open this page.",
                    },
                )
            )
            lines.append(f"I can open {title} for you using the button below.")
        else:
            lines.append(f"Would you like me to open “{title}”? I can also suggest a related page or connect you with SAP.")

        if _CONTACT.search(query):
            actions.append(action_tool_call("request_lead_form", {"reason": "Visitor asked to talk to SAP."}))
        elif others:
            actions.append(self._suggest([path] + [item.get("path", "") for item in others[:2]]))
        else:
            actions.append(self._suggest([path]))

        return "\n".join(lines).strip(), actions

    def _suggest(self, paths: list[str]) -> ToolCall:
        return action_tool_call("suggest_pages", {"paths": [p for p in paths if p], "reason": "Relevant website pages."})

    @staticmethod
    def _usage(req: CompletionRequest, text: str) -> Usage:
        prompt = sum(len(message.content) for message in req.messages) // 4
        output = len(text) // 4
        return Usage(input_tokens=prompt, output_tokens=output, total_tokens=prompt + output)

    async def complete(self, req: CompletionRequest) -> AIResponse:
        query = _last_user_message(req.messages)
        text, calls = self._answer(query, _contextual_query(req.messages, query))
        return AIResponse(
            text=text,
            tool_calls=calls,
            finish_reason="stop",
            usage=self._usage(req, text),
        )

    async def stream(self, req: CompletionRequest) -> AsyncIterator[StreamEvent]:
        query = _last_user_message(req.messages)
        text, calls = self._answer(query, _contextual_query(req.messages, query))
        for token in _tokens(text):
            yield StreamEvent(type="text", text=token)
        for call in calls:
            yield StreamEvent(type="tool_call", tool_call=call)
        yield StreamEvent(type="done", finish_reason="stop", usage=self._usage(req, text))


def _last_user_message(messages: list[Message]) -> str:
    for message in reversed(messages):
        if message.role == "user" and message.content:
            return message.content
    return ""


def _contextual_query(messages: list[Message], current: str) -> str:
    """Use a short follow-up together with the prior user topic for retrieval."""
    if not current or not (_FOLLOW_UP.search(current) or len(current.split()) <= 3):
        return current
    previous_user_turns: list[str] = []
    for message in reversed(messages):
        if message.role == "user" and message.content.strip() != current.strip():
            previous_user_turns.append(message.content.strip())
            if len(previous_user_turns) == 2:
                break
    if not previous_user_turns:
        return current
    previous_user_turns.reverse()
    return " ".join(previous_user_turns + [current])
