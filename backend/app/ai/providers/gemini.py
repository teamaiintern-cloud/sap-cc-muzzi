"""Gemini provider (Google Gen AI SDK).

The SDK is imported lazily so the backend and test suite run without it when
Gemini is not configured.
"""

from __future__ import annotations

import inspect
import uuid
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


class GeminiProvider(AIProvider):
    name = "gemini"
    mode = "gemini"
    configured = True

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.model = settings.ai_model
        self.timeout = settings.ai_timeout_seconds
        try:
            from google import genai  # type: ignore
        except ImportError as exc:  # pragma: no cover - depends on install
            raise AIError(
                "The Gemini SDK is not installed. Run: pip install google-genai"
            ) from exc
        self._genai = genai
        self._client = genai.Client(api_key=settings.gemini_api_key)

    # -- request conversion -------------------------------------------------
    def _config(self, req: CompletionRequest) -> Any:
        from google.genai import types  # type: ignore

        declarations = []
        for item in req.tools:
            fn = item.get("function", item)
            declarations.append(
                types.FunctionDeclaration(
                    name=fn["name"],
                    description=fn.get("description", ""),
                    parameters=fn.get("parameters"),
                )
            )
        tools = [types.Tool(function_declarations=declarations)] if declarations else None
        return types.GenerateContentConfig(
            system_instruction=req.system,
            temperature=req.temperature,
            max_output_tokens=req.max_tokens,
            tools=tools,
        )

    def _contents(self, messages: list[Message]) -> Any:
        from google.genai import types  # type: ignore

        contents = []
        for message in messages:
            if message.role == "system":
                continue
            if message.role == "tool":
                contents.append(
                    types.Content(
                        role="user",
                        parts=[
                            types.Part(
                                function_response=types.FunctionResponse(
                                    name=message.name or "tool",
                                    response={"result": message.content},
                                )
                            )
                        ],
                    )
                )
                continue
            if message.role == "assistant":
                parts = []
                if message.content:
                    parts.append(types.Part(text=message.content))
                for call in message.tool_calls:
                    function_part: dict[str, Any] = {
                        "function_call": types.FunctionCall(
                            name=call.name,
                            args=call.arguments,
                        )
                    }
                    thought_signature = call.metadata.get("thought_signature")
                    if thought_signature:
                        function_part["thought_signature"] = thought_signature
                    parts.append(types.Part(**function_part))
                contents.append(types.Content(role="model", parts=parts))
                continue
            contents.append(
                types.Content(role="user", parts=[types.Part(text=message.content)])
            )
        return contents

    @staticmethod
    def _usage(meta: Any) -> Usage:
        if not meta:
            return Usage()
        prompt = int(getattr(meta, "prompt_token_count", 0) or 0)
        output = int(getattr(meta, "candidates_token_count", 0) or 0)
        total = int(getattr(meta, "total_token_count", 0) or 0) or (prompt + output)
        return Usage(input_tokens=prompt, output_tokens=output, total_tokens=total)

    @staticmethod
    def _tool_calls(function_calls: Any) -> list[ToolCall]:
        calls: list[ToolCall] = []
        for item in function_calls or []:
            calls.append(
                ToolCall(
                    id=str(getattr(item, "id", "") or f"gemini_{uuid.uuid4().hex[:12]}"),
                    name=str(getattr(item, "name", "") or ""),
                    arguments=dict(getattr(item, "args", None) or {}),
                )
            )
        return calls

    @staticmethod
    def _tool_calls_from_parts(parts: Any) -> list[ToolCall]:
        """Keep Gemini's thought signature with each function call for replay."""
        calls: list[ToolCall] = []
        for part in parts or []:
            function = getattr(part, "function_call", None)
            if not function:
                continue
            signature = getattr(part, "thought_signature", None)
            metadata = {"thought_signature": signature} if signature else {}
            calls.append(
                ToolCall(
                    id=str(getattr(function, "id", "") or f"gemini_{uuid.uuid4().hex[:12]}"),
                    name=str(getattr(function, "name", "") or ""),
                    arguments=dict(getattr(function, "args", None) or {}),
                    metadata=metadata,
                )
            )
        return calls

    @staticmethod
    def _map_error(exc: Exception) -> AIError:
        if isinstance(exc, AIError):
            return exc
        status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
        status_name = str(getattr(exc, "status", "") or "").upper()
        try:
            status_int = int(status) if status is not None else None
        except (TypeError, ValueError):
            status_int = None
        text = str(exc).lower()
        if (
            status_int == 429
            or status_name in {"RESOURCE_EXHAUSTED", "TOO_MANY_REQUESTS"}
            or "429" in text
            or "quota" in text
            or "rate limit" in text
        ):
            return AIRateLimited()
        if (
            status_int in (408, 504)
            or status_name in {"DEADLINE_EXCEEDED", "TIMEOUT"}
            or "timeout" in text
            or "timed out" in text
        ):
            return AITimeout()
        if (
            (status_int is not None and 500 <= status_int < 600)
            or status_name in {"UNAVAILABLE", "INTERNAL", "UNKNOWN"}
        ):
            return AIUpstreamError()
        if status_name in {"UNAUTHENTICATED", "PERMISSION_DENIED"} or status_int in (401, 403):
            return AIUpstreamError("Gemini rejected the key or project permissions.")
        if status_name == "NOT_FOUND" or status_int == 404:
            return AIUpstreamError("The configured Gemini model is not available to this project.")
        if status_name == "INVALID_ARGUMENT" or status_int == 400:
            return AIUpstreamError("Gemini rejected the request. Please try again.")
        return AIUpstreamError("The Gemini provider returned an unexpected response.")

    # -- protocol -----------------------------------------------------------
    async def complete(self, req: CompletionRequest) -> AIResponse:
        async def invoke() -> Any:
            try:
                return await with_timeout(
                    self._client.aio.models.generate_content(
                        model=req.model or self.model,
                        contents=self._contents(req.messages),
                        config=self._config(req),
                    ),
                    self.timeout,
                )
            except Exception as exc:  # noqa: BLE001 - map before retry policy
                raise self._map_error(exc) from exc

        try:
            response = await run_with_retries(
                invoke, max_retries=self.settings.ai_max_retries
            )
        except Exception as exc:  # noqa: BLE001 - mapped to a friendly AIError
            raise self._map_error(exc) from exc

        text = ""
        try:
            text = response.text or ""
        except Exception:  # noqa: BLE001 - some responses have no text part
            text = ""
        response_calls = []
        for candidate in getattr(response, "candidates", None) or []:
            content = getattr(candidate, "content", None)
            response_calls.extend(
                self._tool_calls_from_parts(getattr(content, "parts", None))
            )
        if not response_calls:
            response_calls = self._tool_calls(getattr(response, "function_calls", None))
        return AIResponse(
            text=text,
            tool_calls=response_calls,
            finish_reason=str(getattr(response, "finish_reason", "stop") or "stop").split(".")[-1].lower(),
            usage=self._usage(getattr(response, "usage_metadata", None)),
            raw=response,
        )

    async def stream(self, req: CompletionRequest) -> AsyncIterator[StreamEvent]:
        try:
            stream = self._client.aio.models.generate_content_stream(
                model=req.model or self.model,
                contents=self._contents(req.messages),
                config=self._config(req),
            )
            # google-genai versions have returned either the async iterator
            # directly or an awaitable that resolves to one. Support both.
            if inspect.isawaitable(stream):
                stream = await stream
            usage = Usage()
            finish = "stop"
            async for chunk in stream:
                text = ""
                try:
                    text = chunk.text or ""
                except Exception:  # noqa: BLE001
                    text = ""
                if text:
                    yield StreamEvent(type="text", text=text)
                calls = []
                for candidate in getattr(chunk, "candidates", None) or []:
                    content = getattr(candidate, "content", None)
                    calls.extend(
                        self._tool_calls_from_parts(getattr(content, "parts", None))
                    )
                if not calls:
                    calls = self._tool_calls(getattr(chunk, "function_calls", None))
                for call in calls:
                    yield StreamEvent(type="tool_call", tool_call=call)
                usage = self._usage(getattr(chunk, "usage_metadata", None)) or usage
                candidates = getattr(chunk, "candidates", None) or []
                if candidates:
                    reason = getattr(candidates[0], "finish_reason", None)
                    if reason:
                        finish = str(reason).split(".")[-1].lower()
            yield StreamEvent(type="done", finish_reason=finish, usage=usage)
        except Exception as exc:  # noqa: BLE001
            raise self._map_error(exc) from exc


__all__ = ["GeminiProvider", "run_with_retries"]
