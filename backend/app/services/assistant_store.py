"""Best-effort persistence for consented assistant leads and feedback.

The preferred store is Supabase (``assistant_leads``).  In local development,
when the table/grants are not available, leads are also appended to a local
JSONL file so the flow can be tested end to end.  No message content or PII is
logged.
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..config import BACKEND_DIR, get_settings
from ..schemas_assistant import LeadRequest

logger = logging.getLogger(__name__)

_memory_leads: list[dict[str, Any]] = []
_memory_feedback: list[dict[str, Any]] = []


def _service_client():
    settings = get_settings()
    if not (settings.supabase_configured and settings.service_role_configured):
        return None
    try:
        from supabase import create_client  # type: ignore

        return create_client(settings.supabase_url, settings.supabase_service_role_key)
    except Exception as exc:  # noqa: BLE001
        logger.warning("assistant lead store unavailable (%s)", type(exc).__name__)
        return None


def _fallback_file() -> Path | None:
    settings = get_settings()
    if settings.environment == "production":
        return None
    return BACKEND_DIR / "data" / "assistant-leads.local.jsonl"


def create_lead(payload: LeadRequest, user_id: str | None = None) -> tuple[str, bool]:
    """Return ``(lead_id, persisted)``. Falls back to local storage in dev."""
    lead_id = str(uuid.uuid4())
    row = {
        "id": lead_id,
        "user_id": user_id,
        "conversation_id": payload.conversation_id,
        "name": payload.name,
        "email": payload.email,
        "company": payload.company,
        "phone": payload.phone,
        "message": payload.message,
        "consent": True,
        "consent_version": payload.consent_version or get_settings().assistant_lead_consent_version,
        "page_path": payload.page_path,
        "status": "new",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    client = _service_client()
    if client is not None:
        try:
            client.table("assistant_leads").insert(row).execute()
            return lead_id, True
        except Exception as exc:  # noqa: BLE001
            logger.warning("assistant lead insert failed (%s)", type(exc).__name__)

    _memory_leads.append(row)
    path = _fallback_file()
    if path is not None:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
            return lead_id, True
        except OSError as exc:
            logger.warning("assistant lead fallback write failed (%s)", type(exc).__name__)
    return lead_id, False


def save_feedback(payload: dict[str, Any]) -> None:
    record = {**payload, "created_at": datetime.now(timezone.utc).isoformat()}
    _memory_feedback.append(record)
    client = _service_client()
    if client is None:
        return
    try:
        client.table("assistant_feedback").insert(record).execute()
    except Exception as exc:  # noqa: BLE001
        logger.warning("assistant feedback insert failed (%s)", type(exc).__name__)


def reset_store() -> None:
    """Test helper."""
    _memory_leads.clear()
    _memory_feedback.clear()


def memory_leads() -> list[dict[str, Any]]:
    return list(_memory_leads)
