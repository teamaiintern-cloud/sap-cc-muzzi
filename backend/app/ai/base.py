"""Provider-independent AI primitives for the SAP assistant.

Everything in this module is deliberately vendor neutral: the rest of the
backend only ever sees these types.  Gemini/OpenAI-specific translation lives
in ``app.ai.providers``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Literal, Protocol

Role = Literal["system", "user", "assistant", "tool"]


class AIError(Exception):
    """Base class for every recoverable AI failure."""

    code = "ai_error"
    status_code = 502
    retryable = False

    def __init__(self, message: str = "The assistant is unavailable right now.") -> None:
        super().__init__(message)
        self.message = message


class AINotConfigured(AIError):
    code = "not_configured"
    status_code = 503
    retryable = False

    def __init__(self, message: str = "The AI provider is not configured.") -> None:
        super().__init__(message)


class AIRateLimited(AIError):
    code = "rate_limited"
    status_code = 429
    retryable = True

    def __init__(self, message: str = "The assistant is busy. Please try again shortly.") -> None:
        super().__init__(message)


class AITimeout(AIError):
    code = "timeout"
    status_code = 504
    retryable = True

    def __init__(self, message: str = "The assistant took too long to respond.") -> None:
        super().__init__(message)


class AIUpstreamError(AIError):
    code = "upstream_error"
    status_code = 502
    retryable = True

    def __init__(self, message: str = "The assistant could not reach its AI provider.") -> None:
        super().__init__(message)


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any] = field(default_factory=dict)
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass
class Message:
    role: Role
    content: str = ""
    name: str | None = None
    tool_call_id: str | None = None
    tool_calls: list[ToolCall] = field(default_factory=list)


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0

    def add(self, other: "Usage") -> None:
        self.input_tokens += other.input_tokens
        self.output_tokens += other.output_tokens
        self.total_tokens += other.total_tokens


@dataclass
class CompletionRequest:
    messages: list[Message]
    system: str | None = None
    tools: list[dict[str, Any]] = field(default_factory=list)
    temperature: float = 0.3
    max_tokens: int = 800
    model: str | None = None


@dataclass
class AIResponse:
    text: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)
    finish_reason: str = "stop"
    usage: Usage = field(default_factory=Usage)
    raw: Any = None


@dataclass
class StreamEvent:
    type: Literal["text", "tool_call", "done", "error"]
    text: str = ""
    tool_call: ToolCall | None = None
    finish_reason: str = "stop"
    usage: Usage = field(default_factory=Usage)
    error: str | None = None


class AIProvider(Protocol):
    """The tiny surface a provider has to implement."""

    name: str
    model: str
    mode: str
    configured: bool

    async def complete(self, req: CompletionRequest) -> AIResponse: ...

    def stream(self, req: CompletionRequest) -> AsyncIterator[StreamEvent]: ...


class UnavailableProvider:
    """A provider placeholder that fails cleanly when nothing is configured."""

    def __init__(self, name: str, model: str = "", reason: str = "") -> None:
        self.name = name
        self.model = model
        self.mode = "unavailable"
        self.configured = False
        self.reason = reason

    async def complete(self, req: CompletionRequest) -> AIResponse:
        raise AINotConfigured(self.reason or "The AI provider is not configured.")

    async def stream(self, req: CompletionRequest) -> AsyncIterator[StreamEvent]:
        raise AINotConfigured(self.reason or "The AI provider is not configured.")
        yield  # pragma: no cover - makes this an async generator
