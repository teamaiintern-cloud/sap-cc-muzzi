"""Provider selection and normalized-stream tests (no network)."""

import asyncio

import pytest

from app.ai.base import AIUpstreamError, CompletionRequest, Message, StreamEvent, ToolCall
from app.ai.factory import clear_provider_cache, get_provider
from app.ai.providers.gemini import GeminiProvider
from app.ai.providers.local import LocalProvider, _contextual_query
from app.ai.providers.mock import MockProvider
from app.config import Settings
from app.services.guide_index import GuideIndex
from app.ai.resilience import stream_with_retries


def _settings(**overrides):
    base = dict(
        _env_file=None,
        environment="development",
        ai_provider="gemini",
        ai_model="gemini-3.5-flash-lite",
        gemini_api_key="",
        openai_api_key="",
        assistant_allow_local_fallback=True,
    )
    base.update(overrides)
    return Settings(**base)


def _doc(path, title, body=""):
    return {
        "key": path.lstrip("/"),
        "path": path,
        "title": title,
        "description": "",
        "kind": "product",
        "headings": [],
        "body": body,
        "bodySource": "html",
        "tokenCount": 0,
    }


def test_gemini_without_key_falls_back_to_local():
    clear_provider_cache()
    provider = get_provider(_settings())
    assert isinstance(provider, LocalProvider)
    assert provider.mode == "local"


def test_openai_without_key_falls_back_to_local():
    clear_provider_cache()
    provider = get_provider(_settings(ai_provider="openai"))
    assert isinstance(provider, LocalProvider)


def test_no_fallback_reports_unavailable():
    clear_provider_cache()
    provider = get_provider(_settings(assistant_allow_local_fallback=False))
    assert provider.configured is False
    assert provider.mode == "unavailable"


def test_mock_stream_normalizes_text_tool_calls_and_done():
    provider = MockProvider(
        text="Hello there.",
        tool_calls=[ToolCall("t1", "suggest_pages", {"paths": ["/products/hcm"]})],
    )

    async def collect():
        events = []
        async for event in provider.stream(
            CompletionRequest(messages=[Message(role="user", content="hi")])
        ):
            events.append(event)
        return events

    events = asyncio.run(collect())
    assert "".join(e.text for e in events if e.type == "text") == "Hello there."
    assert [e.tool_call.name for e in events if e.type == "tool_call"] == ["suggest_pages"]
    assert events[-1].type == "done"


def test_local_provider_answers_from_index():
    index = GuideIndex.from_docs([_doc("/products/hcm", "SAP HCM", "HR payroll employees")])
    provider = LocalProvider(index=index)

    async def collect():
        text = ""
        async for event in provider.stream(
            CompletionRequest(messages=[Message(role="user", content="HR software")])
        ):
            if event.type == "text":
                text += event.text
        return text

    answer = asyncio.run(collect())
    assert "SAP HCM" in answer
    assert "HR" in answer


def test_local_provider_uses_previous_topic_for_short_follow_up():
    messages = [
        Message(role="user", content="What does SAP SuccessFactors do?"),
        Message(role="assistant", content="It is a human capital management suite."),
        Message(role="user", content="Tell me more"),
    ]
    query = _contextual_query(messages, "Tell me more")
    assert "SAP SuccessFactors" in query
    assert "Tell me more" in query


def test_learning_questions_prioritize_sap_learning_page():
    index = GuideIndex.from_docs(
        [
            _doc(
                "/content/sap-learning-class-in-person-virtual",
                "SAP Learning Class",
                "Scheduled live instructor-led SAP courses in a classroom or virtual setting.",
            ),
            _doc(
                "/learning",
                "SAP Learning | Courses, Journeys, and Certification",
                "Explore SAP learning journeys, courses, and role-based skills.",
            ),
            _doc(
                "/training-certification",
                "Training Courses, Certification, and Learning Programs",
                "Explore training and certification programs.",
            ),
            _doc(
                "/training-certification/sap-certification",
                "SAP Certification",
                "Prepare for an SAP certification.",
            ),
        ]
    )
    provider = LocalProvider(index=index)

    assert (
        provider._pick("Tell me about SAP Learning Class in-person vs virtual")[0]["path"]
        == "/content/sap-learning-class-in-person-virtual"
    )
    assert provider._pick("SAP Learning journeys")[0]["path"] == "/learning"
    assert (
        provider._pick("Where can I get SAP certification?")[0]["path"]
        == "/training-certification"
    )


def test_stream_retries_only_before_first_event():
    calls = 0

    async def flaky():
        nonlocal calls
        calls += 1
        if calls == 1:
            raise AIUpstreamError()
        yield StreamEvent(type="text", text="ok")

    async def collect():
        return [
            event
            async for event in stream_with_retries(
                flaky, max_retries=1, base_delay=0
            )
        ]

    events = asyncio.run(collect())
    assert calls == 2
    assert events[0].text == "ok"


def test_stream_does_not_retry_after_partial_output():
    calls = 0

    async def partial_then_fail():
        nonlocal calls
        calls += 1
        yield StreamEvent(type="text", text="partial")
        raise AIUpstreamError()

    async def collect():
        events = []
        async for event in stream_with_retries(
            partial_then_fail, max_retries=2, base_delay=0
        ):
            events.append(event)
        return events

    with pytest.raises(AIUpstreamError):
        asyncio.run(collect())
    assert calls == 1


def test_gemini_tool_replay_preserves_thought_signature():
    from google.genai import types

    part = types.Part(
        function_call=types.FunctionCall(
            name="search_site",
            args={"query": "learning"},
        ),
        thought_signature=b"signature-test-value",
    )
    call = GeminiProvider._tool_calls_from_parts([part])[0]
    provider = GeminiProvider(_settings(gemini_api_key="test-key"))
    contents = provider._contents(
        [Message(role="assistant", tool_calls=[call])]
    )

    replayed = contents[0].parts[0]
    assert replayed.function_call.name == "search_site"
    assert replayed.thought_signature == b"signature-test-value"
