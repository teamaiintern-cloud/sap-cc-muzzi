"""API tests for /api/v1/guide/* with a synthetic in-memory index."""

import pytest
from fastapi.testclient import TestClient

from app import routers
from app.main import app
from app.services.guide_index import GuideIndex

client = TestClient(app)


def _doc(key, title, body="", headings=None, kind="other", description=""):
    return {
        "key": key,
        "path": "/" + key if key != "index" else "/",
        "title": title,
        "description": description,
        "kind": kind,
        "headings": headings or [],
        "body": body,
        "bodySource": "html",
        "tokenCount": 0,
    }


@pytest.fixture
def synthetic_index(monkeypatch):
    idx = GuideIndex.from_docs(
        [
            _doc("products/erp", "SAP S/4HANA Cloud ERP", body="ERP manufacturing finance",
                 headings=[{"level": 1, "text": "SAP S/4HANA Cloud ERP", "anchor": "overview"}],
                 kind="product", description="Cloud ERP"),
            _doc("products/hcm", "SAP SuccessFactors HCM", body="HR employees payroll", kind="product"),
        ],
        source="synthetic",
    )
    monkeypatch.setattr(routers.guide, "get_index", lambda: idx)
    return idx


def test_status_shape_reflects_provider_configuration(synthetic_index):
    r = client.get("/api/v1/guide/status")
    assert r.status_code == 200
    body = r.json()
    assert body["enabled"] is True
    assert body["indexLoaded"] is True
    assert body["pageCount"] == 2
    settings = routers.guide.get_settings()
    configured = bool(settings.gemini_api_key or settings.openai_api_key)
    assert body["llmConfigured"] is configured
    assert body["analyzeModel"] == (settings.ai_model if configured else None)
    assert body["apiPrefix"] == "/api/v1"
    assert "bm25" in body["retrieval"]


def test_search_returns_local_paths(synthetic_index):
    r = client.get("/api/v1/guide/search", params={"q": "erp manufacturing", "limit": 5})
    assert r.status_code == 200
    body = r.json()
    assert body["count"] >= 1
    top = body["results"][0]
    assert top["path"] == "/products/erp"
    assert top["path"].startswith("/") and not top["path"].startswith("//")
    assert "http" not in top["path"]
    assert top["anchor"] == "overview"


def test_search_roman_urdu(synthetic_index):
    r = client.get("/api/v1/guide/search", params={"q": "naukri ke liye kaunsa product"})
    assert r.status_code == 200
    assert any(x["path"] == "/products/hcm" for x in r.json()["results"])


def test_search_requires_query(synthetic_index):
    r = client.get("/api/v1/guide/search", params={"q": ""})
    assert r.status_code == 422


def test_search_limit_validation(synthetic_index):
    assert client.get("/api/v1/guide/search", params={"q": "erp", "limit": 0}).status_code == 422
    assert client.get("/api/v1/guide/search", params={"q": "erp", "limit": 999}).status_code == 422
