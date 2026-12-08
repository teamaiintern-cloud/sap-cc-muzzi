"""Tool schemas, validation, and safe read-only execution.

The model can never execute arbitrary JavaScript.  It can only propose one of
the small, validated actions below; the browser re-validates and runs them.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import unquote

from ..services.guide_index import GuideIndex, slugify
from .base import ToolCall

MAX_PATH = 300
MAX_QUERY = 400
MAX_REASON = 300
MAX_LABEL = 120
MAX_SECTION_CHARS = 1800
MAX_SUGGESTIONS = 5

# Localised captures rank alongside English pages in BM25. For the default
# English assistant, show English pages first.
_LOCALE_PREFIXES = (
    "/mena-ar/",
    "/mena/",
    "/sea/",
    "/germany/",
    "/canada/",
    "/africa/",
    "/apac/",
    "/emea/",
    "/latam/",
    "/nordics/",
)


def is_localized_path(path: str) -> bool:
    return any(path.startswith(prefix) for prefix in _LOCALE_PREFIXES)


def prefer_english(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Stable sort that keeps English pages ahead of localised captures."""
    return sorted(results, key=lambda item: is_localized_path(item.get("path", "")))


def english_variant(index: GuideIndex, item: dict[str, Any]) -> dict[str, Any]:
    """Map a localised result to the same English page when it exists."""
    path = item.get("path", "")
    for prefix in _LOCALE_PREFIXES:
        if path.startswith(prefix):
            candidate = "/" + path[len(prefix) :]
            doc = index.get_by_path(candidate)
            if doc:
                return {
                    "path": doc.get("path", candidate),
                    "title": doc.get("title", ""),
                    "description": doc.get("description", ""),
                    "kind": doc.get("kind", "other"),
                    "score": item.get("score", 0.0),
                    "anchor": None,
                    "sectionText": (doc.get("body") or "")[:1200],
                    "snippet": (doc.get("body") or doc.get("description") or "")[:240],
                }
    return item

READ_ONLY_TOOLS = {"search_site", "get_page_section", "list_page_headings"}
ACTION_TOOLS = {"navigate", "scroll_to", "suggest_pages", "request_lead_form"}

_PATH_RE = re.compile(r"^/[A-Za-z0-9._~/%+\-]*$")
_ANCHOR_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:\-]{0,199}$")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _fn(name: str, description: str, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required,
            },
        },
    }


TOOL_DEFINITIONS: list[dict[str, Any]] = [
    _fn(
        "search_site",
        "Search the cloned SAP website and return the most relevant pages and sections.",
        {
            "query": {"type": "string", "description": "What to search for."},
            "kind": {
                "type": "string",
                "description": "Optional page kind: product, industry, support, community, learning, company.",
            },
            "limit": {"type": "integer", "description": "Results to return (1-8)."},
        },
        ["query"],
    ),
    _fn(
        "get_page_section",
        "Read a bounded section of one website page, optionally around an anchor.",
        {
            "path": {"type": "string", "description": "Internal page path, e.g. /products/hcm."},
            "anchor": {"type": "string", "description": "Optional section anchor."},
        },
        ["path"],
    ),
    _fn(
        "list_page_headings",
        "List the headings and section anchors of one website page.",
        {"path": {"type": "string", "description": "Internal page path."}},
        ["path"],
    ),
    _fn(
        "navigate",
        "Propose opening an internal website page and optionally highlighting a section. "
        "Use only when the visitor explicitly asks to open, go to, or show a page.",
        {
            "path": {"type": "string", "description": "Internal page path."},
            "anchor": {"type": "string", "description": "Optional section anchor to scroll to."},
            "highlight": {"type": "boolean", "description": "Highlight the section after scrolling."},
            "label": {"type": "string", "description": "Short button label."},
            "reason": {"type": "string", "description": "Why this page is relevant."},
        },
        ["path"],
    ),
    _fn(
        "scroll_to",
        "Propose scrolling to a section on the current page.",
        {
            "path": {"type": "string", "description": "Optional internal page path."},
            "anchor": {"type": "string", "description": "Section anchor on the page."},
            "highlight": {"type": "boolean", "description": "Highlight the section."},
            "reason": {"type": "string", "description": "Why this section is relevant."},
        },
        ["anchor"],
    ),
    _fn(
        "suggest_pages",
        "Offer up to five relevant internal pages as clickable recommendations.",
        {
            "paths": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Internal page paths.",
            },
            "reason": {"type": "string", "description": "Why these pages are relevant."},
        },
        ["paths"],
    ),
    _fn(
        "request_lead_form",
        "Ask the interface to show the consented consultation form. "
        "Never collect personal details in the chat itself.",
        {"reason": {"type": "string", "description": "Why a consultation would help."}},
        ["reason"],
    ),
]


def openai_tool_definitions() -> list[dict[str, Any]]:
    """Tools in OpenAI's chat-completions shape (also usable as a base for Gemini)."""
    return TOOL_DEFINITIONS


def gemini_function_declarations() -> list[dict[str, Any]]:
    """The inner ``function`` objects; the Gemini adapter wraps these."""
    return [item["function"] for item in TOOL_DEFINITIONS]


def _clean(value: Any, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    value = _CONTROL_RE.sub("", value).strip()
    return value[:limit]


def normalize_path(path: Any) -> str | None:
    """Return a safe, same-origin internal path or ``None``."""
    if not isinstance(path, str):
        return None
    value = path.strip()
    if not value or len(value) > MAX_PATH:
        return None
    if "#" in value or "?" in value or "\\" in value:
        return None
    if not value.startswith("/") or value.startswith("//"):
        return None
    if "://" in value or value.lower().startswith("javascript:"):
        return None
    if not _PATH_RE.fullmatch(value):
        return None
    segments = [segment for segment in value.split("/") if segment]
    for segment in segments:
        try:
            decoded = unquote(segment, errors="strict")
        except (UnicodeDecodeError, ValueError):
            return None
        if decoded in (".", "..") or "/" in decoded or "\\" in decoded:
            return None
    normalized = "/" + "/".join(segments)
    return normalized or "/"


def is_known_path(index: GuideIndex, path: str, current_path: str | None = None) -> bool:
    if current_path and path == normalize_path(current_path):
        return True
    return index.get_by_path(path) is not None


def is_valid_anchor(anchor: Any) -> bool:
    if not isinstance(anchor, str):
        return False
    return bool(_ANCHOR_RE.fullmatch(anchor.strip()))


def anchor_exists(index: GuideIndex, path: str, anchor: str) -> bool:
    doc = index.get_by_path(path)
    if not doc:
        return False
    for heading in doc.get("headings", []):
        known = heading.get("anchor")
        if known and str(known) == anchor:
            return True
        if slugify(heading.get("text", "")) == anchor:
            return True
    return False


def page_section(index: GuideIndex, path: str, anchor: str | None = None) -> dict[str, Any] | None:
    doc = index.get_by_path(path)
    if not doc:
        return None
    headings = doc.get("headings", [])
    heading = None
    if anchor:
        heading = next(
            (
                item
                for item in headings
                if item.get("anchor") == anchor or slugify(item.get("text", "")) == anchor
            ),
            None,
        )
    if heading is None and headings:
        heading = next((item for item in headings if item.get("level") == 1), headings[0])
    heading_text = (heading or {}).get("text") or doc.get("title", "")
    body = (doc.get("body") or "").strip()
    text = body
    if heading_text and body:
        position = body.lower().find(str(heading_text).lower())
        if position > 0:
            start = max(0, position - 250)
            text = body[start : start + MAX_SECTION_CHARS]
        else:
            text = body[:MAX_SECTION_CHARS]
    else:
        text = body[:MAX_SECTION_CHARS] or (doc.get("description") or "")
    return {
        "path": doc.get("path", path),
        "title": doc.get("title", ""),
        "anchor": (heading or {}).get("anchor") or anchor,
        "heading": heading_text,
        "text": _clean(text, MAX_SECTION_CHARS),
    }


def list_headings(index: GuideIndex, path: str, limit: int = 40) -> dict[str, Any] | None:
    doc = index.get_by_path(path)
    if not doc:
        return None
    items = [
        {
            "level": int(item.get("level") or 0),
            "text": _clean(item.get("text", ""), 200),
            "anchor": item.get("anchor") or slugify(item.get("text", "")),
        }
        for item in doc.get("headings", [])[:limit]
        if item.get("text")
    ]
    return {"path": doc.get("path", path), "title": doc.get("title", ""), "headings": items}


def execute_read_tool(index: GuideIndex, call: ToolCall) -> dict[str, Any]:
    """Run one read-only tool. Never performs navigation or side effects."""
    args = call.arguments or {}
    if call.name == "search_site":
        query = _clean(args.get("query"), MAX_QUERY)
        if not query:
            return {"error": "A search query is required."}
        kind = _clean(args.get("kind"), 40) or None
        try:
            limit = int(args.get("limit", 6))
        except (TypeError, ValueError):
            limit = 6
        limit = max(1, min(limit, 8))
        results = [english_variant(index, item) for item in index.search(query, limit=limit, kind=kind)]
        return {
            "query": query,
            "results": [
                {
                    "path": item.get("path", ""),
                    "title": item.get("title", ""),
                    "description": item.get("description", ""),
                    "kind": item.get("kind", "other"),
                    "anchor": item.get("anchor"),
                    "sectionText": _clean(item.get("sectionText") or "", 700),
                    "snippet": _clean(item.get("snippet") or "", 400),
                }
                for item in results
            ],
        }
    if call.name == "get_page_section":
        path = normalize_path(args.get("path"))
        anchor = args.get("anchor")
        if not path:
            return {"error": "A valid internal page path is required."}
        if anchor is not None and not is_valid_anchor(anchor):
            return {"error": "Invalid section anchor."}
        section = page_section(index, path, anchor if isinstance(anchor, str) else None)
        return section or {"error": "That page was not found on this website."}
    if call.name == "list_page_headings":
        path = normalize_path(args.get("path"))
        if not path:
            return {"error": "A valid internal page path is required."}
        headings = list_headings(index, path)
        return headings or {"error": "That page was not found on this website."}
    return {"error": f"Unknown tool: {call.name}"}


def _action_base(call: ToolCall) -> dict[str, Any]:
    return {"id": call.id, "reason": _clean((call.arguments or {}).get("reason"), MAX_REASON)}


def validate_action_call(
    index: GuideIndex,
    call: ToolCall,
    current_path: str | None = None,
) -> dict[str, Any] | None:
    """Turn a model tool call into a safe action payload, or reject it."""
    args = call.arguments or {}

    if call.name == "navigate":
        path = normalize_path(args.get("path"))
        if not path or not is_known_path(index, path, current_path):
            return None
        anchor = args.get("anchor")
        if anchor is not None and not is_valid_anchor(anchor):
            return None
        doc = index.get_by_path(path)
        if anchor and doc and not anchor_exists(index, path, anchor.strip()):
            return None
        label = _clean(args.get("label"), MAX_LABEL) or _clean((doc or {}).get("title"), MAX_LABEL) or path
        return {
            **_action_base(call),
            "type": "navigate",
            "path": path,
            "anchor": anchor.strip() if isinstance(anchor, str) else None,
            "highlight": bool(args.get("highlight", True)),
            "label": label,
        }

    if call.name == "scroll_to":
        anchor = args.get("anchor")
        if not is_valid_anchor(anchor):
            return None
        path = normalize_path(args.get("path")) if args.get("path") else normalize_path(current_path)
        if not path or not is_known_path(index, path, current_path):
            return None
        if index.get_by_path(path) and not anchor_exists(index, path, anchor.strip()):
            return None
        return {
            **_action_base(call),
            "type": "scroll_to",
            "path": path,
            "anchor": anchor.strip(),
            "highlight": bool(args.get("highlight", True)),
            "label": "Show this section",
        }

    if call.name == "suggest_pages":
        raw_paths = args.get("paths")
        if isinstance(raw_paths, str):
            raw_paths = [raw_paths]
        if not isinstance(raw_paths, list):
            return None
        items: list[dict[str, str]] = []
        seen: set[str] = set()
        for raw in raw_paths:
            path = normalize_path(raw)
            if not path or path in seen or not is_known_path(index, path, current_path):
                continue
            seen.add(path)
            doc = index.get_by_path(path)
            items.append(
                {
                    "path": path,
                    "title": _clean((doc or {}).get("title"), MAX_LABEL) or path,
                }
            )
            if len(items) >= MAX_SUGGESTIONS:
                break
        if not items:
            return None
        return {**_action_base(call), "type": "suggest_pages", "items": items}

    if call.name == "request_lead_form":
        return {
            **_action_base(call),
            "type": "open_lead_form",
            "label": "Talk to SAP",
        }

    return None


def action_tool_call(name: str, arguments: dict[str, Any], call_id: str = "") -> ToolCall:
    """Small helper used by the offline provider and tests."""
    return ToolCall(id=call_id or name, name=name, arguments=arguments)
