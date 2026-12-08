"""Retries, rate limiting, and token-budget guards for the assistant."""

from __future__ import annotations

import asyncio
import datetime as _dt
import threading
import time
from collections import deque
from typing import AsyncIterator, Awaitable, Callable, TypeVar

from ..config import Settings
from .base import AIError, AIRateLimited, AITimeout

T = TypeVar("T")
E = TypeVar("E")


async def run_with_retries(
    call: Callable[[], Awaitable[T]],
    *,
    max_retries: int = 2,
    base_delay: float = 0.4,
    max_delay: float = 4.0,
) -> T:
    """Retry only provider errors that are explicitly retryable."""
    attempt = 0
    while True:
        try:
            return await call()
        except AIError as exc:
            if not exc.retryable or attempt >= max_retries:
                raise
            delay = min(base_delay * (2**attempt), max_delay)
            await asyncio.sleep(delay)
            attempt += 1


async def stream_with_retries(
    stream_factory: Callable[[], AsyncIterator[E]],
    *,
    max_retries: int = 2,
    base_delay: float = 0.4,
    max_delay: float = 4.0,
) -> AsyncIterator[E]:
    """Retry a stream only if it fails before emitting its first event.

    Retrying after partial output would duplicate text and actions in the UI.
    """
    attempt = 0
    while True:
        emitted = False
        try:
            async for event in stream_factory():
                emitted = True
                yield event
            return
        except AIError as exc:
            if emitted or not exc.retryable or attempt >= max_retries:
                raise
            await asyncio.sleep(min(base_delay * (2**attempt), max_delay))
            attempt += 1


async def with_timeout(awaitable: Awaitable[T], seconds: float) -> T:
    try:
        return await asyncio.wait_for(awaitable, timeout=seconds)
    except asyncio.TimeoutError as exc:
        raise AITimeout() from exc


class SlidingWindowLimiter:
    """Small in-process limiter; good enough for a single backend instance."""

    def __init__(self, limit: int, window_seconds: float = 60.0) -> None:
        self.limit = max(1, int(limit))
        self.window = float(window_seconds)
        self._events: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> tuple[bool, float]:
        now = time.monotonic()
        with self._lock:
            bucket = self._events.setdefault(key, deque())
            cutoff = now - self.window
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= self.limit:
                retry_after = max(0.0, self.window - (now - bucket[0]))
                return False, retry_after
            bucket.append(now)
            if len(self._events) > 5000:
                self._events.clear()
            return True, 0.0

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


class DailyTokenBudget:
    """A simple daily ceiling on prompt + completion tokens."""

    def __init__(self, limit: int) -> None:
        self.limit = max(0, int(limit))
        self._day = _dt.date.today().isoformat()
        self._used = 0
        self._lock = threading.Lock()

    def _roll(self) -> None:
        today = _dt.date.today().isoformat()
        if today != self._day:
            self._day = today
            self._used = 0

    @property
    def used(self) -> int:
        with self._lock:
            self._roll()
            return self._used

    def check(self) -> None:
        with self._lock:
            self._roll()
            if self.limit and self._used >= self.limit:
                raise AIRateLimited(
                    "The assistant has reached today's usage limit. Please try again tomorrow."
                )

    def consume(self, tokens: int) -> None:
        if tokens <= 0:
            return
        with self._lock:
            self._roll()
            self._used += int(tokens)

    def reset(self) -> None:
        with self._lock:
            self._day = _dt.date.today().isoformat()
            self._used = 0


_limiter: SlidingWindowLimiter | None = None
_budget: DailyTokenBudget | None = None


def get_rate_limiter(settings: Settings) -> SlidingWindowLimiter:
    global _limiter
    if _limiter is None or _limiter.limit != settings.assistant_rate_limit_per_minute:
        _limiter = SlidingWindowLimiter(settings.assistant_rate_limit_per_minute)
    return _limiter


def get_token_budget(settings: Settings) -> DailyTokenBudget:
    global _budget
    if _budget is None or _budget.limit != settings.assistant_daily_token_budget:
        _budget = DailyTokenBudget(settings.assistant_daily_token_budget)
    return _budget


def reset_limits() -> None:
    """Test helper."""
    global _limiter, _budget
    _limiter = None
    _budget = None
