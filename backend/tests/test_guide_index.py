"""Unit tests for the guide retrieval index (no LLM, no key, no network)."""

from app.services.guide_index import (
    GuideIndex,
    PRODUCT_HINTS,
    slugify,
    stem,
    tokenize,
)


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


def test_tokenize_drops_stopwords_and_stems():
    assert tokenize("The quick brown foxes") == ["quick", "brown", "fox"]
    assert "and" not in tokenize("finance and accounting")
    assert tokenize("") == []


def test_stem_basic():
    assert stem("customers") == "customer"
    assert stem("accounting") == "account"  # trailing 'ing' stripped
    assert stem("certifications") == "certification"


def test_slugify():
    assert slugify("Cloud ERP for Manufacturing!") == "cloud-erp-for-manufacturing"
    assert slugify("   ") == "section"


def test_synonym_expansion_includes_roman_urdu():
    idx = GuideIndex.from_docs([_doc("index", "home")])
    original, expanded = idx.expand_query("naukri ke liye kaunsa product chahiye")
    assert "hcm" in expanded or "hr" in expanded
    assert "for" in expanded  # 'liye' -> for
    assert "which" in expanded or "product" in expanded


def test_bm25_ranks_relevant_page_first():
    docs = [
        _doc("products/erp", "SAP S/4HANA Cloud ERP", body="ERP for manufacturing finance", kind="product"),
        _doc("products/hcm", "SAP SuccessFactors HCM", body="HR employees payroll recruiting", kind="product"),
        _doc("about", "About SAP", body="company history headquarters Germany", kind="company"),
    ]
    idx = GuideIndex.from_docs(docs)
    res = idx.search("employee payroll recruiting", limit=3)
    assert res, "expected results"
    assert res[0]["path"] == "/products/hcm"
    assert all(r["path"].startswith("/") for r in res)
    assert all(not r["path"].startswith("http") for r in res)


def test_product_hints_boost_canonical_page_without_llm():
    docs = [
        _doc("products/hcm", "SAP HCM", body="human capital", kind="product"),
        _doc("about", "About SAP", body="naukri job employee note", kind="company"),
    ]
    idx = GuideIndex.from_docs(docs)
    # 'naukri' (Roman Urdu for jobs) should surface HCM
    res = idx.search("naukri", limit=5)
    assert any(r["path"] == "/products/hcm" for r in res)
    assert res[0]["path"] == "/products/hcm"
    # product-hint table is non-empty and targets local paths
    assert PRODUCT_HINTS and all(p.startswith("/") for _, p in PRODUCT_HINTS)


def test_section_picker_prefers_matching_heading():
    docs = [
        _doc(
            "products/erp",
            "SAP S/4HANA Cloud ERP",
            body="intro",
            headings=[
                {"level": 1, "text": "SAP S/4HANA Cloud ERP", "anchor": "overview"},
                {"level": 2, "text": "Customers", "anchor": "customers"},
                {"level": 2, "text": "Analysts", "anchor": "analysts"},
            ],
            kind="product",
        )
    ]
    idx = GuideIndex.from_docs(docs)
    res = idx.search("customers of erp", limit=1)
    assert res
    assert res[0]["anchor"] == "customers"
    assert res[0]["sectionText"] == "Customers"


def test_section_picker_slug_fallback_when_no_anchor():
    docs = [
        _doc("products/x", "X", headings=[{"level": 2, "text": "Why SAP Business Technology Platform", "anchor": None}], kind="product"),
    ]
    idx = GuideIndex.from_docs(docs)
    res = idx.search("business technology platform", limit=1)
    assert res[0]["anchor"] == "why-sap-business-technology-platform"


def test_empty_and_unknown_query_returns_nothing():
    idx = GuideIndex.from_docs([_doc("products/erp", "ERP", body="erp")])
    assert idx.search("", limit=5) == []
    assert idx.search("zzzqqq nonexistent-token", limit=5) == []


def test_kind_filter():
    docs = [
        _doc("products/erp", "ERP", body="erp", kind="product"),
        _doc("community", "Community", body="erp", kind="community"),
    ]
    idx = GuideIndex.from_docs(docs)
    res = idx.search("erp", limit=5, kind="community")
    assert res and all(r["kind"] == "community" for r in res)


def test_load_missing_file_returns_empty(tmp_path):
    idx = GuideIndex.load(tmp_path / "nope.json")
    assert idx.loaded is False
    assert idx.page_count == 0
    assert idx.search("erp") == []


def test_load_roundtrip(tmp_path):
    docs = [_doc("products/erp", "ERP", body="erp cloud", kind="product")]
    p = tmp_path / "guide-index.json"
    import json
    p.write_text(json.dumps({"version": 1, "generatedAt": "2026-01-01", "pageCount": 1, "pages": docs}))
    idx = GuideIndex.load(p)
    assert idx.loaded is True
    assert idx.page_count == 1
    assert idx.built_at == "2026-01-01"
    assert idx.get("products/erp")["title"] == "ERP"


def test_load_merges_training_capture_supplement(tmp_path):
    import json

    base = tmp_path / "guide-index.json"
    base.write_text(json.dumps({"version": 1, "pages": [_doc("about", "About SAP")]}))
    supplement = tmp_path / "guide-index-training.json"
    training_doc = _doc(
        "content/sap-learning-class-in-person-virtual",
        "SAP Learning Class: In-Person and Virtual",
        body="Scheduled live instructor-led SAP courses in a classroom or virtual setting.",
        kind="learning",
        description="Learn about SAP Learning Class, with in-person and virtual training.",
    )
    supplement.write_text(json.dumps({"version": 1, "pages": [training_doc]}))

    idx = GuideIndex.load(base)

    assert idx.page_count == 2
    result = idx.search("SAP Learning Class in-person virtual", limit=1)
    assert result[0]["path"] == "/content/sap-learning-class-in-person-virtual"
