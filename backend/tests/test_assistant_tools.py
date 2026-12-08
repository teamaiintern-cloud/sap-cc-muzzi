"""Unit tests for assistant action validation and safe paths."""

from app.ai.base import ToolCall
from app.ai.tools import (
    english_variant,
    normalize_path,
    page_section,
    prefer_english,
    validate_action_call,
)
from app.services.guide_index import GuideIndex


def _doc(path, title, body="", headings=None, kind="product", description=""):
    return {
        "key": path.lstrip("/") or "index",
        "path": path,
        "title": title,
        "description": description,
        "kind": kind,
        "headings": headings or [],
        "body": body,
        "bodySource": "html",
        "tokenCount": 0,
    }


def _index():
    return GuideIndex.from_docs(
        [
            _doc(
                "/products/hcm",
                "SAP SuccessFactors HCM",
                body="HR employees payroll talent",
                headings=[{"level": 1, "text": "Autonomous HCM", "anchor": "overview"}],
                description="Human capital management software.",
            ),
            _doc(
                "/about",
                "About SAP",
                body="SAP company information",
                kind="company",
                description="Company information.",
            ),
            _doc(
                "/mena-ar/about",
                "حول SAP",
                body="SAP company",
                kind="company",
            ),
        ]
    )


def test_normalize_path_accepts_internal_paths():
    assert normalize_path("/products/hcm") == "/products/hcm"
    assert normalize_path("/products/hcm/") == "/products/hcm"
    assert normalize_path("/") == "/"


def test_normalize_path_rejects_unsafe_values():
    for value in [
        "http://evil.example",
        "https://evil.example",
        "//evil.example",
        "javascript:alert(1)",
        "/a/../b",
        "/%2e%2e/b",
        "/a%2fb",
        "/a?x=1",
        "/a#frag",
        "\\windows\\system32",
        "products/hcm",
        "",
        None,
        123,
    ]:
        assert normalize_path(value) is None, value


def test_navigate_action_is_validated_and_normalized():
    index = _index()
    call = ToolCall(
        id="c1",
        name="navigate",
        arguments={"path": "/products/hcm", "anchor": "overview", "reason": "HR"},
    )
    action = validate_action_call(index, call)
    assert action is not None
    assert action["type"] == "navigate"
    assert action["path"] == "/products/hcm"
    assert action["anchor"] == "overview"
    assert action["highlight"] is True


def test_navigate_rejects_external_unknown_and_unsafe_anchors():
    index = _index()
    assert validate_action_call(index, ToolCall("1", "navigate", {"path": "https://x"})) is None
    assert validate_action_call(index, ToolCall("1", "navigate", {"path": "/not-a-page"})) is None
    assert (
        validate_action_call(
            index, ToolCall("1", "navigate", {"path": "/products/hcm", "anchor": "bad anchor!"})
        )
        is None
    )
    assert (
        validate_action_call(
            index,
            ToolCall("1", "navigate", {"path": "/products/hcm", "anchor": "not-a-real-section"}),
        )
        is None
    )


def test_suggest_pages_filters_and_limits():
    index = _index()
    call = ToolCall(
        "s1",
        "suggest_pages",
        {"paths": ["/products/hcm", "https://evil", "/about", "/products/hcm"], "reason": "x"},
    )
    action = validate_action_call(index, call)
    assert action is not None
    assert [item["path"] for item in action["items"]] == ["/products/hcm", "/about"]


def test_scroll_to_requires_anchor():
    index = _index()
    assert validate_action_call(index, ToolCall("s", "scroll_to", {"anchor": ""})) is None
    action = validate_action_call(
        index,
        ToolCall("s", "scroll_to", {"anchor": "overview"}),
        current_path="/products/hcm",
    )
    assert action is not None
    assert action["type"] == "scroll_to"


def test_page_section_returns_bounded_text():
    index = _index()
    section = page_section(index, "/products/hcm", "overview")
    assert section is not None
    assert section["title"] == "SAP SuccessFactors HCM"
    assert "payroll" in section["text"]


def test_localised_result_maps_to_english_page():
    index = _index()
    result = english_variant(index, {"path": "/mena-ar/about", "title": "حول SAP"})
    assert result["path"] == "/about"
    assert result["title"] == "About SAP"


def test_prefer_english_keeps_english_first():
    results = [{"path": "/mena-ar/about"}, {"path": "/about"}]
    assert [item["path"] for item in prefer_english(results)] == ["/about", "/mena-ar/about"]
