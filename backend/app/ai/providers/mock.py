"""Deterministic provider used by unit/API tests. No key, no network."""

from __future__ import annotations

import re
from typing import AsyncIterator

from ..base import AIResponse, CompletionRequest, StreamEvent, ToolCall, Usage


class MockProvider:
    name = "mock"
    mode = "mock"
    configured = True

    def __init__(
        self,
        text: str = "This is a grounded test answer.",
        tool_calls: list[ToolCall] | None = None,
    ) -> None:
        self.model = "mock-1"
        self._text = text
        self._tool_calls = list(tool_calls or [])

    async def complete(self, req: CompletionRequest) -> AIResponse:
        return AIResponse(
            text=self._text,
            tool_calls=list(self._tool_calls),
            finish_reason="stop",
            usage=Usage(input_tokens=10, output_tokens=10, total_tokens=20),
        )

    async def stream(self, req: CompletionRequest) -> AsyncIterator[StreamEvent]:
        for token in re.findall(r"\S+\s*", self._text):
            yield StreamEvent(type="text", text=token)
        for call in self._tool_calls:
            yield StreamEvent(type="tool_call", tool_call=call)
        yield StreamEvent(
            type="done",
            finish_reason="stop",
            usage=Usage(input_tokens=10, output_tokens=10, total_tokens=20),
        )
