"""AI-guide retrieval endpoints (Phases 1-2).

Read-only. Works with no LLM key and no Supabase. Returns locally-cloned page
paths only; it never emits external URLs. (The streaming LLM chat endpoint is
added in Phase 3.)
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from ..config import get_settings
from ..guide_schemas import GuideSearchResponse, GuideStatus
from ..services.guide_index import get_index

router = APIRouter(prefix="/guide", tags=["guide"])


@router.get("/status", response_model=GuideStatus)
def guide_status() -> GuideStatus:
    idx = get_index()
    settings = get_settings()
    return GuideStatus(
        enabled=True,
        indexLoaded=idx.loaded,
        pageCount=idx.page_count,
        builtAt=idx.built_at,
        version=idx.version,
        apiPrefix=settings.api_prefix,
        llmConfigured=bool(settings.gemini_api_key or settings.openai_api_key),
        analyzeModel=settings.ai_model if settings.gemini_api_key or settings.openai_api_key else None,
        answerModel=settings.ai_model if settings.gemini_api_key or settings.openai_api_key else None,
        retrieval="bm25f+synonyms",
    )


@router.get("/search", response_model=GuideSearchResponse)
def guide_search(
    q: Annotated[str, Query(min_length=1, max_length=500, description="Free-text query (any language; Roman Urdu supported)")],
    limit: Annotated[int, Query(ge=1, le=50)] = 8,
    kind: Annotated[str | None, Query(description="Filter by page kind (product/industry/support/community/learning/company)")] = None,
) -> GuideSearchResponse:
    idx = get_index()
    results = idx.search(q, limit=limit, kind=kind)
    return GuideSearchResponse(
        query=q,
        count=len(results),
        results=results,  # type: ignore[arg-type]
        indexLoaded=idx.loaded,
    )
