"""OpenAI provider. Selected with ``AI_PROVIDER=openai``; no frontend changes."""

from __future__ import annotations

import json
from typing import Any, AsyncIterator

from ...config import Settings
from ..base import (
    AIError,
    AIProvider,
    AIResponse,
    AITimeout,
    AIUpstreamError,
    AIRateLimited,
    CompletionRequest,
    Message,
    StreamEvent,
    ToolCall,
    Usage,
)
from ..resilience import run_with_retries, with_timeout

MAX_TOOL_JSON = 8000


class OpenAIProvider(AIProvider):
    name = "openai"
    mode = "openai"
    configured = True

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.model = settings.ai_model
        self.timeout = settings.ai_timeout_seconds
        try:
            from openai import AsyncOpenAI  # type: ignore
        except ImportError as exc:  # pragma: no cover - depends on install
            raise AIError(
                "The OpenAI SDK is not installed. Run: pip install openai"
            ) from exc
        self._client = AsyncOpenAI(
            api_key=settings.openai_api_key,
            timeout=settings.ai_timeout_seconds,
        )

    # -- conversion ---------------------------------------------------------
    def _messages(self, messages: list[Message]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for message in messages:
            if message.role == "tool":
                out.append(
                    {
                        "role": "tool",
                        "tool_call_id": message.tool_call_id or "tool",
                        "content": message.content,
                    }
                )
                continue
            if message.role == "assistant" and message.tool_calls:
                out.append(
                    {
                        "role": "assistant",
                        "content": message.content or None,
                        "tool_calls": [
                            {
                                "id": call.id,
                                "type": "function",
                                "function": {
                                    "name": call.name,
                                    "arguments": json.dumps(call.arguments, ensure_ascii=False),
                                },
                            }
                            for call in message.tool_calls
                        ],
                    }
                )
                continue
            if message.role in ("system", "user", "assistant"):
                out.append({"role": message.role, "content": message.content})
        return out

    @staticmethod
    def _usage(value: Any) -> Usage:
        if not value:
            return Usage()
        prompt = int(getattr(value, "prompt_tokens", 0) or 0)
        output = int(getattr(value, "completion_tokens", 0) or 0)
        total = int(getattr(value, "total_tokens", 0) or 0) or (prompt + output)
        return Usage(input_tokens=prompt, output_tokens=output, total_tokens=total)

    @staticmethod
    def _map_error(exc: Exception) -> AIError:
        if isinstance(exc, AIError):
            return exc
        status = getattr(exc, "status_code", None) or getattr(exc, "status", None)
        try:
            status_int = int(status) if status is not None else None
        except (TypeError, ValueError):
            status_int = None
        text = str(exc).lower()
        if status_int == 429 or "429" in text or "rate limit" in text:
            return AIRateLimited()
        if status_int in (408, 504) or "timeout" in text or "timed out" in text:
            return AITimeout()
        if status_int is not None and 500 <= status_int < 600:
            return AIUpstreamError()
        return AIUpstreamError("The OpenAI provider returned an unexpected response.")

    # -- protocol -----------------------------------------------------------
    async def complete(self, req: CompletionRequest) -> AIResponse:
        async def invoke() -> Any:
            try:
                return await with_timeout(
                    self._client.chat.completions.create(
                        model=req.model or self.model,
                        messages=self._messages(req.messages),
                        tools=req.tools or None,
                        tool_choice="auto" if req.tools else None,
                        temperature=req.temperature,
                        max_tokens=req.max_tokens,
                    ),
                    self.timeout,
                )
            except Exception as exc:  # noqa: BLE001 - map before retry policy
                raise self._map_error(exc) from exc

        try:
            response = await run_with_retries(
                invoke, max_retries=self.settings.ai_max_retries
            )
        except Exception as exc:  # noqa: BLE001
            raise self._map_error(exc) from exc

        choice = response.choices[0] if response.choices else None
        message = getattr(choice, "message", None)
        calls: list[ToolCall] = []
        for item in getattr(message, "tool_calls", None) or []:
            function = getattr(item, "function", None)
            try:
                arguments = json.loads(getattr(function, "arguments", "") or "{}")
            except (TypeError, ValueError):
                arguments = {}
            calls.append(
                ToolCall(
                    id=str(getattr(item, "id", "") or ""),
                    name=str(getattr(function, "name", "") or ""),
                    arguments=dict(arguments) if isinstance(arguments, dict) else {},
                )
            )
        return AIResponse(
            text=getattr(message, "content", "") or "",
            tool_calls=calls,
            finish_reason=str(getattr(choice, "finish_reason", "stop") or "stop"),
            usage=self._usage(getattr(response, "usage", None)),
            raw=response,
        )

    async def stream(self, req: CompletionRequest) -> AsyncIterator[StreamEvent]:
        try:
            stream = await self._client.chat.completions.create(
                model=req.model or self.model,
                messages=self._messages(req.messages),
                tools=req.tools or None,
                tool_choice="auto" if req.tools else None,
                temperature=req.temperature,
                max_tokens=req.max_tokens,
                stream=True,
                stream_options={"include_usage": True},
            )
            usage = Usage()
            finish = "stop"
            pending: dict[int, dict[str, str]] = {}
            async for chunk in stream:
                choices = getattr(chunk, "choices", None) or []
                choice = choices[0] if choices else None
                delta = getattr(choice, "delta", None)
                if delta is not None:
                    text = getattr(delta, "content", None)
                    if text:
                        yield StreamEvent(type="text", text=text)
                    for item in getattr(delta, "tool_calls", None) or []:
                        index = int(getattr(item, "index", 0) or 0)
                        entry = pending.setdefault(index, {"id": "", "name": "", "arguments": ""})
                        item_id = getattr(item, "id", None)
                        if item_id:
                            entry["id"] = str(item_id)
                        function = getattr(item, "function", None)
                        if function is not None:
                            if getattr(function, "name", None):
                                entry["name"] = str(function.name)
                            if getattr(function, "arguments", None):
                                entry["arguments"] += str(function.arguments)
                if choice is not None and getattr(choice, "finish_reason", None):
                    finish = str(choice.finish_reason)
                if getattr(chunk, "usage", None):
                    usage = self._usage(chunk.usage)

            for index in sorted(pending):
                entry = pending[index]
                if not entry["name"]:
                    continue
                try:
                    arguments = json.loads(entry["arguments"][:MAX_TOOL_JSON] or "{}")
                except (TypeError, ValueError):
                    arguments = {}
                yield StreamEvent(
                    type="tool_call",
                    tool_call=ToolCall(
                        id=entry["id"] or f"openai_{index}",
                        name=entry["name"],
                        arguments=dict(arguments) if isinstance(arguments, dict) else {},
                    ),
                )
            yield StreamEvent(type="done", finish_reason=finish, usage=usage)
        except Exception as exc:  # noqa: BLE001
            raise self._map_error(exc) from exc
