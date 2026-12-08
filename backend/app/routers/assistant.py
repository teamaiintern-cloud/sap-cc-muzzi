"""AI assistant endpoints: status, grounded chat (SSE + JSON), lead capture."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse

from ..ai.base import AIError, AIRateLimited
from ..ai.resilience import get_rate_limiter
from ..ai.service import get_service
from ..config import get_settings
from ..deps import get_optional_user
from ..schemas import CurrentUser
from ..schemas_assistant import (
    AssistantStatus,
    ChatRequest,
    ChatResponse,
    FeedbackRequest,
    LeadRequest,
    LeadResponse,
)
from ..services import assistant_store

router = APIRouter(prefix="/assistant", tags=["assistant"])

SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


def _client_key(request: Request) -> str:
    # Do not trust a caller-supplied X-Forwarded-For header for rate limits.
    # Deployments behind a trusted reverse proxy should configure Uvicorn's
    # proxy-header trust so request.client.host is set by that proxy.
    return request.client.host if request.client else "unknown"


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.get("/status", response_model=AssistantStatus)
def assistant_status() -> AssistantStatus:
    return get_service().status()


@router.post("/chat", response_model=None)
async def assistant_chat(
    body: ChatRequest,
    request: Request,
    stream: Annotated[bool, Query(description="Use Server-Sent Events (default) or JSON.")] = True,
    user: CurrentUser | None = Depends(get_optional_user),
):
    service = get_service()
    client = _client_key(request)

    if not stream:
        try:
            return await service.collect_chat(body, client)
        except AIError as exc:
            headers = {}
            if isinstance(exc, AIRateLimited):
                headers["Retry-After"] = str(getattr(exc, "retry_after", 60))
            raise HTTPException(
                status_code=exc.status_code, detail=exc.message, headers=headers
            ) from exc

    # Run the limit checks before the stream opens so clients get a real 429.
    try:
        service.preflight(body, client)
    except AIRateLimited as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
            headers={"Retry-After": str(getattr(exc, "retry_after", 60))},
        ) from exc
    except AIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    async def events():
        async for item in service.stream_chat(body, client, preflight=False):
            yield _sse(item["event"], item["data"])

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


@router.post("/lead", response_model=LeadResponse)
def assistant_lead(
    body: LeadRequest,
    request: Request,
    user: CurrentUser | None = Depends(get_optional_user),
) -> LeadResponse:
    settings = get_settings()
    allowed, retry_after = get_rate_limiter(settings).check(
        f"lead:{_client_key(request)}"
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Please wait a moment before submitting another request.",
            headers={"Retry-After": str(int(retry_after))},
        )

    lead_id, persisted = assistant_store.create_lead(
        body, user_id=user.id if user else None
    )
    message = "Thank you. Your request has been received."
    if not persisted:
        message = (
            "We couldn't store your request because the lead database is unavailable. "
            "Please contact SAP directly instead."
        )
    return LeadResponse(ok=persisted, id=lead_id, persisted=persisted, message=message)


@router.post("/feedback", status_code=status.HTTP_202_ACCEPTED)
def assistant_feedback(body: FeedbackRequest) -> dict[str, bool]:
    assistant_store.save_feedback(body.model_dump(by_alias=False))
    return {"ok": True}
