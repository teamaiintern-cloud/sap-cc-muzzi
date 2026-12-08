"""Pydantic schemas for the AI-guide (RAG) endpoints."""

from __future__ import annotations

from pydantic import BaseModel, Field


class GuideSearchResult(BaseModel):
    key: str
    path: str
    title: str
    description: str = ""
    kind: str = "other"
    score: float = 0.0
    anchor: str | None = None
    sectionText: str | None = None
    snippet: str = ""


class GuideSearchResponse(BaseModel):
    query: str
    count: int
    results: list[GuideSearchResult] = Field(default_factory=list)
    indexLoaded: bool = True


class GuideStatus(BaseModel):
    enabled: bool = True
    indexLoaded: bool = False
    pageCount: int = 0
    builtAt: str | None = None
    version: int = 1
    apiPrefix: str = "/api/v1"
    # LLM wiring (Phase 3). Always safe defaults; no key is read here.
    llmConfigured: bool = False
    analyzeModel: str | None = None
    answerModel: str | None = None
    retrieval: str = "bm25f+synonyms"
