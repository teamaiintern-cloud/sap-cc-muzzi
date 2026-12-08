"""Pydantic schemas for the AI assistant API."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="ignore",
    )


class PageContext(ApiModel):
    path: str = Field(default="/", max_length=300)
    title: str | None = Field(default=None, max_length=300)
    heading: str | None = Field(default=None, max_length=300)


class ChatTurn(ApiModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class ChatRequest(ApiModel):
    message: str = Field(min_length=1, max_length=1000)
    conversation_id: str | None = Field(default=None, max_length=80)
    session_id: str | None = Field(default=None, max_length=80)
    page: PageContext | None = None
    history: list[ChatTurn] = Field(default_factory=list, max_length=16)
    locale: str = Field(default="en", max_length=20)

    @field_validator("message")
    @classmethod
    def _clean_message(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Please type a question.")
        return value


class Citation(ApiModel):
    path: str
    title: str
    anchor: str | None = None
    snippet: str = ""


class ActionItem(ApiModel):
    path: str
    title: str


class AssistantAction(ApiModel):
    type: Literal["navigate", "scroll_to", "suggest_pages", "open_lead_form"]
    id: str = ""
    path: str | None = None
    anchor: str | None = None
    highlight: bool = False
    label: str | None = None
    reason: str | None = None
    items: list[ActionItem] = Field(default_factory=list)


class UsageModel(ApiModel):
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0


class ChatResponse(ApiModel):
    conversation_id: str
    answer: str = ""
    citations: list[Citation] = Field(default_factory=list)
    actions: list[AssistantAction] = Field(default_factory=list)
    provider: str = "local"
    model: str = "site-index"
    mode: str = "local"
    finish_reason: str = "stop"
    usage: UsageModel = Field(default_factory=UsageModel)


class LeadRequest(ApiModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    company: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=40)
    message: str | None = Field(default=None, max_length=2000)
    consent: bool = False
    consent_version: str | None = Field(default=None, max_length=40)
    conversation_id: str | None = Field(default=None, max_length=80)
    page_path: str | None = Field(default=None, max_length=300)

    @field_validator("name", "company", "phone", "message")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        value = value.strip()
        if not EMAIL_RE.fullmatch(value):
            raise ValueError("Please enter a valid email address.")
        return value.lower()

    @model_validator(mode="after")
    def _consent_required(self) -> "LeadRequest":
        if not self.consent:
            raise ValueError("Consent is required before we can contact you.")
        return self


class LeadResponse(ApiModel):
    ok: bool = True
    id: str | None = None
    persisted: bool = False
    message: str = "Thank you. Your request has been received."


class FeedbackRequest(ApiModel):
    conversation_id: str | None = Field(default=None, max_length=80)
    message_id: str | None = Field(default=None, max_length=80)
    rating: Literal["up", "down"] | None = None
    comment: str | None = Field(default=None, max_length=1000)


class AssistantLimits(ApiModel):
    max_message_chars: int = 1000
    max_history_turns: int = 8
    rate_limit_per_minute: int = 20
    daily_token_budget: int = 200000


class AssistantStatus(ApiModel):
    enabled: bool = True
    provider: str = "gemini"
    model: str = "gemini-3.5-flash-lite"
    mode: str = "unavailable"
    configured: bool = False
    index_loaded: bool = False
    page_count: int = 0
    built_at: str | None = None
    limits: AssistantLimits = Field(default_factory=AssistantLimits)
    disclosure: str = ""
