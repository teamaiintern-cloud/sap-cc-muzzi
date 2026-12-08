"""AI-guide retrieval index + BM25F search + Roman-Urdu/English synonyms.

Pure stdlib. Loads backend/data/guide-index.json produced by
scripts/build-guide-index.mjs. No network, no LLM key, no database.

Design notes
------------
- BM25F over fields with weights: title x3, description x2, headings x2, body x1.
- Synonym expansion at query time (English + common Roman Urdu + SAP aliases).
- "Product hints": small curated alias->page map that boosts the right product
  page so "which product for HR?" -> /products/hcm etc. This needs no LLM.
- Section picker picks the best-matching heading on the top page for scroll
  targeting. Anchors returned are real ids already validated by
  scripts/check-guide-index.mjs; a slugified-heading fallback is provided and
  the client independently falls back to heading-text matching.
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

from ..config import BACKEND_DIR

INDEX_VERSION = 1
FIELDS = ("title", "description", "headings", "body")
WEIGHT = {"title": 3.0, "description": 2.0, "headings": 2.0, "body": 1.0}
K1 = 1.5
B = 0.75

DEFAULT_INDEX_PATH = BACKEND_DIR / "data" / "guide-index.json"

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "has",
    "have", "he", "in", "is", "it", "its", "of", "on", "or", "she", "that", "the",
    "this", "to", "was", "were", "will", "with", "you", "your", "i", "we", "our",
    "not", "no", "do", "does", "did", "can", "could", "would", "should", "about",
    "into", "over", "under", "than", "then", "them", "they", "there", "here",
    "when", "what", "which", "who", "whom", "whose", "how", "why", "all", "any",
    "both", "each", "more", "most", "other", "some", "such", "nor", "so", "if",
    "up", "out", "off", "also", "just", "only", "own", "same", "too", "very",
    # visitor filler: "show me", "good for me", "I want", "please open the page"
    "me", "my", "mine", "us", "show", "tell", "give", "want", "need", "please",
    "good", "best", "page", "pages", "website", "site", "hi", "hello", "hey",
    "near", "where", "start", "mujhe", "mujhay", "mera", "meri", "mere", "hum",
    "hamein", "hamara", "hamari", "aap", "ap", "chahiye", "chahie", "chaye",
}

_TOKEN_RE = re.compile(r"[a-z0-9]+")

# Token-level synonyms (both English and common Roman Urdu). Keys are stemmed
# lowercase tokens; values are extra tokens added to the query.
SYNONYMS: dict[str, list[str]] = {
    # product aliases
    "s4hana": ["s4", "erp"],
    "s4": ["erp"],
    "hana": [],
    "cloud": ["cloud"],
    "rise": ["cloud", "erp", "rise"],
    "grow": ["cloud", "erp", "grow"],
    "successfactor": ["hcm", "hr"],
    "successfactors": ["hcm", "hr"],
    "ariba": ["procurement", "spend", "sourcing"],
    # functional aliases
    "hr": ["hcm", "human", "resources", "employee"],
    "hcm": ["hr", "human", "resources", "employee"],
    "crm": ["customer", "sales", "marketing"],
    "erp": ["business", "resource", "planning", "s4hana"],
    "finance": ["accounting", "financial", "fico"],
    "accounting": ["finance", "fico"],
    "fico": ["finance", "accounting"],
    "procurement": ["spend", "purchasing", "sourcing", "vendor", "supplier", "ariba"],
    "purchasing": ["procurement", "spend"],
    "scm": ["supply", "chain", "logistics", "inventory", "manufacturing"],
    "supply": ["scm", "logistics", "inventory"],
    "logistics": ["scm", "supply", "inventory"],
    "inventory": ["scm", "supply"],
    "manufacturing": ["scm", "production"],
    "analytics": ["data", "report", "bi", "intelligence"],
    "report": ["analytics", "reporting"],
    "reporting": ["analytics", "report"],
    "bi": ["analytics", "data"],
    "ai": ["joule", "machine", "learning", "copilot"],
    "joule": ["ai", "copilot"],
    "copilot": ["ai", "joule"],
    "chatbot": ["ai", "joule"],
    "integration": ["connect", "integration"],
    "connect": ["integration"],
    "sustainability": ["green", "esg", "carbon"],
    "esg": ["sustainability", "green", "carbon"],
    "carbon": ["sustainability", "esg"],
    # learning
    "course": ["learning", "training", "certification"],
    "training": ["learning", "course", "certification"],
    "certification": ["learning", "course", "training"],
    "learn": ["learning", "training"],
    "tutorial": ["learning", "training"],
    # support
    "support": ["help", "service"],
    "help": ["support", "service"],
    "ticket": ["support", "incident"],
    # ---- common Roman Urdu (Latin script) ----
    "kya": ["what"],
    "kia": ["what"],
    "kiah": ["what"],
    "kyun": ["why"],
    "kaise": ["how"],
    "kaisay": ["how"],
    "kaisa": ["how"],
    "kahan": ["where"],
    "kab": ["when"],
    "kon": ["who", "which"],
    "kaun": ["who", "which"],
    "kaunsa": ["which"],
    "kaunsi": ["which"],
    "konsa": ["which"],
    "hai": [],
    "hain": [],
    "ho": [],
    "ka": [],
    "ki": [],
    "ke": [],
    "ko": [],
    "se": [],
    "mein": ["in"],
    "liye": ["for"],
    "leye": ["for"],
    "wale": [],
    "wala": [],
    "milega": ["get"],
    "milegi": ["get"],
    "batao": ["tell", "explain"],
    "batayen": ["tell", "explain"],
    "samjhao": ["explain"],
    "samjh": ["understand"],
    "sikhna": ["learn", "training"],
    "seekhna": ["learn", "training"],
    "naukri": ["job", "hcm", "hr"],
    "naukriyan": ["job", "hcm", "hr"],
    "job": ["hcm", "hr", "employment"],
    # pricing (English + Roman Urdu)
    "cost": ["pricing"],
    "price": ["pricing"],
    "kitna": ["pricing"],
    "kitne": ["pricing"],
    "qeemat": ["pricing"],
    "keemat": ["pricing"],
    # industries
    "car": ["automotive", "vehicle"],
    "vehicle": ["automotive"],
    "bank": ["banking", "financial", "services"],
    "hospital": ["healthcare"],
    "pharma": ["life", "sciences"],
    "school": ["education"],
    "university": ["education", "research"],
    "naam": ["name"],
    "paisa": ["finance", "money", "accounting"],
    "paise": ["finance", "money", "accounting"],
    "kharcha": ["expense", "spend"],
    "kharidari": ["procurement", "spend", "purchasing"],
    "khareedari": ["procurement", "spend", "purchasing"],
    "kharidna": ["buy", "purchase"],
    "khareedna": ["buy", "purchase"],
    "grahak": ["customer"],
    "mushtari": ["customer"],
    "mushtaree": ["customer"],
    "farosh": ["sales"],
    "farokht": ["sales"],
    "aamadni": ["revenue", "income"],
    "khatra": ["risk"],
    "madad": ["help", "support"],
    "sawal": ["question"],
    "sual": ["question"],
    "jawab": ["answer"],
    "khudi": ["self"],
    "saath": ["with"],
}

# Curated product hints: alias substrings/tokens -> canonical local page.
# Boost applied on top of BM25. No LLM needed. Aliases include Roman Urdu.
PRODUCT_HINTS: list[tuple[list[str], str]] = [
    (["business one", "sap b1", "b1"], "/products/erp/business-one"),
    (["small business", "small company", "small shop", "small firm", "smb", "sme", "midsize", "mid size",
      "startup", "chhota", "choti", "chota"], "/products/sme-business-software"),
    (["what is sap", "what does sap do", "about sap", "sap kya hai", "sap kia hai", "sap kya karta"],
     "/about/what-is-sap"),
    (["how much", "pricing", "price", "prices", "cost", "costs", "license cost", "kitna", "kitne", "qeemat",
      "keemat"], "/products/business-applications/pricing"),
    (["career", "careers", "jobs at sap", "job at sap", "vacancy", "vacancies", "work at sap", "work for sap",
      "sap mein naukri", "sap me naukri"], "/careers"),
    (["contact", "talk to", "speak to", "sales person", "salesperson", "sales rep", "sales team", "call me",
      "consultation", "demo request", "rabta", "baat"], "/contact"),
    (["become a partner", "become an sap partner", "become partner", "partner program", "partnership",
      "join as partner"], "/partners/partner-program"),
    (["find a partner", "find partner", "partner near", "implementation partner"], "/partners/find"),
    (["headquarters", "head office", "headquarter", "walldorf", "main office"],
     "/about/company/office-locations/germany"),
    (["event", "events", "webinar", "webinars", "conference", "sapphire", "teched"], "/events"),
    (["car", "cars", "automotive", "automobile", "vehicle", "vehicles", "auto parts"], "/industries/automotive"),
    (["retail", "retailer", "store chain", "ecommerce", "e commerce"], "/industries/retail"),
    (["bank", "banking", "insurance", "financial services"], "/industries/financial-services"),
    (["hospital", "healthcare", "health care"], "/industries/healthcare"),
    (["pharma", "pharmaceutical", "life sciences"], "/industries/life-sciences"),
    (["school", "university", "education", "college"], "/industries/education-research"),
    (["government", "public sector"], "/industries/government"),
    (["oil", "gas", "energy"], "/industries/oil-gas-energy"),
    (["telecom", "telecommunications"], "/industries/telecommunications"),
    (["airline", "travel", "transportation"], "/industries/travel-transportation"),
    (["construction", "real estate"], "/industries/construction-real-estate"),
    (["mining"], "/industries/mining"),
    (["chemical", "chemicals"], "/industries/chemicals"),
    (["utilities", "electricity", "water utility"], "/industries/utilities"),
    (["wholesale", "distribution", "distributor"], "/industries/wholesale-distribution"),
    (["erp", "s4hana", "s/4hana", "cloud erp", "business resource planning"], "/products/erp"),
    (["hcm", "human capital", "hr", "human resources", "employee", "payroll", "recruiting", "talent",
      "successfactors", "naukri", "job", "staff", "attendance", "leave"], "/products/hcm"),
    (["financial management", "fico", "accounting", "accounts payable", "accounts receivable",
      "treasury", "finance", "paisa", "paise", "audit"], "/products/financial-management"),
    (["spend management", "procurement", "purchasing", "sourcing", "vendor", "supplier", "ariba",
      "kharidari", "khareedari"], "/products/spend-management"),
    (["scm", "supply chain", "logistics", "inventory", "manufacturing", "warehouse", "production",
      "order fulfilment", "order fulfillment"], "/products/scm"),
    (["crm", "customer experience", "customer relationship", "sales", "marketing", "customer service",
      "grahak", "mushtari", "farosh"], "/products/crm"),
    (["data cloud", "analytics", "reporting", "report", "business intelligence", "data warehouse", "bw"], "/products/data-cloud"),
    (["integration suite", "integration", "middleware", "api", "connectivity"], "/products/technology-platform/integration-suite"),
    (["sap ai", "artificial intelligence", "joule", "genai", "generative ai", "machine learning", "ai assistant", "ai agent"],
     "/products/artificial-intelligence"),
    (["technology platform", "btp", "sap business technology platform", "hana cloud", "application development"],
     "/products/technology-platform"),
    (["sustainability", "green", "esg", "carbon", "climate"], "/products/sustainability"),
    (["business network", "supplier network"], "/products/business-network"),
    (["training", "learning", "course", "certification", "certificate", "seekhna", "sikhna", "seekhne"],
     "/training-certification"),
    (["community", "forum", "question", "discussion", "sawal", "sual"], "/community"),
    (["support", "help", "troubleshoot", "incident", "ticket", "madad"], "/services-support"),
    (["rise with sap", "rise"], "/products/erp/rise"),
    (["grow with sap", "grow"], "/products/erp/grow"),
]

HINT_BOOST = 6.0

# ---------------------------------------------------------------------------
# tokenization
# ---------------------------------------------------------------------------


def _strip_diacritics(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text)
    return "".join(c for c in norm if not unicodedata.combining(c))


def stem(token: str) -> str:
    """Very light stemming; applied identically to docs and queries."""
    t = token
    if len(t) > 4 and t.endswith("ies"):
        return t[:-3] + "y"
    if len(t) > 4 and t.endswith("ing"):
        return t[:-3]
    if len(t) > 4 and t.endswith("es"):
        return t[:-2]
    if len(t) > 3 and t.endswith("s") and not t.endswith("ss"):
        return t[:-1]
    return t


def tokenize(text: str) -> list[str]:
    lowered = _strip_diacritics(text.lower())
    # normalize SAP S/4HANA spellings -> s4hana
    lowered = re.sub(r"s\s*[/\-]?\s*4\s*hana", "s4hana", lowered)
    out = []
    for tok in _TOKEN_RE.findall(lowered):
        if len(tok) < 2 or tok in STOPWORDS:
            continue
        out.append(stem(tok))
    return out


def slugify(text: str) -> str:
    s = _strip_diacritics(text.lower())
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:120] or "section"


def _build_synonyms() -> dict[str, list[str]]:
    """Stem synonym keys and values so they match tokenized input."""
    out: dict[str, list[str]] = {}
    for key, vals in SYNONYMS.items():
        sk = stem(key.lower())
        bucket = out.setdefault(sk, [])
        for v in vals:
            sv = stem(v.lower())
            if sv and sv not in bucket:
                bucket.append(sv)
    return out


_SYNONYMS = _build_synonyms()


def _field_tokens(doc: dict, field: str) -> list[str]:
    if field == "headings":
        return tokenize(" ".join(h.get("text", "") for h in doc.get("headings", [])))
    return tokenize(doc.get(field, "") or "")


def _counts(tokens: list[str]) -> dict[str, int]:
    out: dict[str, int] = {}
    for t in tokens:
        out[t] = out.get(t, 0) + 1
    return out


# ---------------------------------------------------------------------------
# index
# ---------------------------------------------------------------------------


class GuideIndex:
    def __init__(self, source: str | None = None) -> None:
        self.docs: list[dict] = []
        self.version: int = INDEX_VERSION
        self.built_at: str | None = None
        self.source: str | None = source
        self.loaded: bool = False
        self._df: dict[str, int] = {}
        self._avg_len: dict[str, float] = {f: 0.0 for f in FIELDS}
        self._n: int = 0

    # -- construction ------------------------------------------------------
    @classmethod
    def load(cls, path: Path | str) -> "GuideIndex":
        idx = cls(source=str(path))
        p = Path(path)
        if not p.exists():
            return idx
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return idx
        idx.version = int(data.get("version", INDEX_VERSION))
        idx.built_at = data.get("generatedAt") or data.get("builtAt")
        idx.docs = list(data.get("pages", []))
        # A small companion index covers the separately captured SAP Training
        # pages under /content/*, which are routed from public assets rather
        # than content/manifest.json.
        supplement_path = p.with_name("guide-index-training.json")
        if supplement_path.exists():
            try:
                supplement = json.loads(supplement_path.read_text(encoding="utf-8"))
                known_paths = {doc.get("path") for doc in idx.docs}
                idx.docs.extend(
                    doc
                    for doc in supplement.get("pages", [])
                    if doc.get("path") not in known_paths
                )
            except (OSError, json.JSONDecodeError):
                pass
        idx.build()
        idx.loaded = True
        return idx

    @classmethod
    def from_docs(cls, docs: list[dict], source: str | None = None) -> "GuideIndex":
        idx = cls(source=source)
        idx.docs = list(docs)
        idx.build()
        idx.loaded = True
        return idx

    @property
    def page_count(self) -> int:
        return len(self.docs)

    def get(self, key: str) -> dict | None:
        for d in self.docs:
            if d.get("key") == key:
                return d
        return None

    def get_by_path(self, path: str) -> dict | None:
        """Find a page document by its public path (trailing slash tolerant)."""
        wanted = (path or "").rstrip("/") or "/"
        for d in self.docs:
            if (d.get("path", "").rstrip("/") or "/") == wanted:
                return d
        return None

    def known_paths(self) -> set[str]:
        return {d.get("path", "") for d in self.docs if d.get("path")}

    # -- BM25 stats --------------------------------------------------------
    def build(self) -> None:
        self._n = len(self.docs)
        self._df = {}
        totals = {f: 0 for f in FIELDS}
        for doc in self.docs:
            tf_by_field = {}
            present: set[str] = set()
            for field in FIELDS:
                toks = _field_tokens(doc, field)
                tf_by_field[field] = _counts(toks)
                totals[field] += len(toks)
                present.update(toks)
            doc["_tf"] = tf_by_field
            doc["_len"] = {f: sum(tf_by_field[f].values()) for f in FIELDS}
            for t in present:
                self._df[t] = self._df.get(t, 0) + 1
        for f in FIELDS:
            self._avg_len[f] = (totals[f] / self._n) if self._n else 0.0

    def _idf(self, term: str) -> float:
        df = self._df.get(term, 0)
        if df == 0:
            return 0.0
        return math.log(1.0 + (self._n - df + 0.5) / (df + 0.5))

    def _score(self, doc: dict, qterms: list[str]) -> float:
        score = 0.0
        norm_base = self._avg_len
        for term in set(qterms):
            idf = self._idf(term)
            if idf <= 0.0:
                continue
            for field in FIELDS:
                tf = doc["_tf"][field].get(term, 0)
                if not tf:
                    continue
                avg = norm_base.get(field) or 1.0
                denom = tf + K1 * (1.0 - B + B * (doc["_len"][field] / avg))
                score += WEIGHT[field] * idf * (tf * (K1 + 1.0)) / denom
        return score

    # -- query -------------------------------------------------------------
    def expand_query(self, query: str) -> tuple[list[str], list[str]]:
        """Return (original_terms, expanded_terms_with_synonyms)."""
        original = tokenize(query)
        expanded = list(original)
        for t in original:
            expanded.extend(_SYNONYMS.get(t, []))
        # de-dup, preserve order
        seen: set[str] = set()
        uniq = [t for t in expanded if not (t in seen or seen.add(t))]
        return original, uniq

    def _product_boosts(self, query: str, qterms: list[str]) -> list[tuple[str, float]]:
        q = query.lower()
        qset = set(qterms)
        boosts: list[tuple[str, float]] = []
        normalized_query = re.sub(r"[^a-z0-9]+", " ", q).strip()
        if (
            "sap learning class" in normalized_query
            or "learning class" in normalized_query
            or ("in person" in normalized_query and "virtual" in normalized_query and "class" in normalized_query)
        ):
            boosts.append(("/content/sap-learning-class-in-person-virtual", HINT_BOOST))
        padded = f" {normalized_query} "
        for aliases, path in PRODUCT_HINTS:
            hit = any(
                (alias in qset) or _has_phrase(padded, alias)
                for alias in aliases
            )
            if hit:
                if path not in {item[0] for item in boosts}:
                    boosts.append((path, HINT_BOOST))
        return boosts

    def _section(self, doc: dict, qterms: list[str]) -> tuple[str | None, str | None]:
        headings = doc.get("headings", [])
        if not headings:
            return None, None
        qset = set(qterms)
        best = None
        best_score = 0
        for h in headings:
            s = sum(1 for t in qset if t in tokenize(h.get("text", "")))
            if s > best_score or (s == best_score and s > 0 and best and h.get("level", 9) > best.get("level", 9)):
                best = h
                best_score = s
        if best is None:
            # no overlap; prefer first h1, else first heading
            best = next((h for h in headings if h.get("level") == 1), headings[0])
        text = best.get("text")
        anchor = best.get("anchor") or slugify(text or "")
        return anchor, text

    def search(self, query: str, limit: int = 8, kind: str | None = None) -> list[dict]:
        query = (query or "").strip()
        if not query or not self.docs:
            return []
        original, expanded = self.expand_query(query)
        if not expanded:
            return []

        scored: list[tuple[float, dict]] = []
        for doc in self.docs:
            if kind and doc.get("kind") != kind:
                continue
            s = self._score(doc, expanded)
            if s > 0:
                scored.append((s, doc))

        # A visitor who asks to sign in wants the login pages.
        if not re.search(r"\b(log ?in|sign ?in|portal)\b", query.lower()):
            scored = [(s * _path_weight(doc.get("path", "")), doc) for s, doc in scored]

        # product hints boost canonical pages
        hinted_paths: list[str] = []
        for path, boost in self._product_boosts(query, expanded):
            hinted_paths.append(path)
            for i, (s, doc) in enumerate(scored):
                if doc.get("path") == path:
                    scored[i] = (s + boost, doc)
            # add canonical page if it scored zero
            if not any(doc.get("path") == path for _, doc in scored):
                doc = next((d for d in self.docs if d.get("path") == path), None)
                if doc is not None and (not kind or doc.get("kind") == kind):
                    scored.append((boost * 0.5, doc))

        # BM25 first, then pin canonical hinted product pages to the front
        # (stable), preserving BM25 order within each group.
        scored.sort(key=lambda x: x[0], reverse=True)
        if hinted_paths:
            pinned = [item for item in scored if item[1].get("path") in hinted_paths]
            rest = [item for item in scored if item[1].get("path") not in hinted_paths]
            pinned.sort(key=lambda x: hinted_paths.index(x[1].get("path", "")))
            scored = pinned + rest

        known = self.known_paths()
        results: list[dict] = []
        for s, doc in scored[: max(0, limit)]:
            anchor, section_text = self._section(doc, original)
            href = doc.get("path", "")
            if href not in known:
                continue
            results.append({
                "key": doc.get("key", ""),
                "path": href,
                "title": doc.get("title", ""),
                "description": doc.get("description", ""),
                "kind": doc.get("kind", "other"),
                "score": round(float(s), 4),
                "anchor": anchor,
                "sectionText": section_text,
                "snippet": _snippet(doc),
            })
        return results


_LOW_VALUE = re.compile(
    r"^/(assetdetail|asset|documents|dashboard|registrations?|author)(/|$)"
    r"|/login$|^/t5/user/"
)


def _path_weight(path: str) -> float:
    """Ranking weight: secondary pages lose to real content pages."""
    return 0.4 if _LOW_VALUE.search(path or "") else 1.0


def _has_phrase(padded_query: str, alias: str) -> bool:
    words = re.sub(r"[^a-z0-9]+", " ", alias.lower()).strip()
    if not words:
        return False
    return f" {words} " in padded_query or f" {words}s " in padded_query


def _snippet(doc: dict, n: int = 220) -> str:
    text = doc.get("body", "") or doc.get("description", "")
    text = text.strip()
    return (text[:n] + "…") if len(text) > n else text


# ---------------------------------------------------------------------------
# process-wide singleton
# ---------------------------------------------------------------------------

_index: GuideIndex | None = None


def get_index() -> GuideIndex:
    global _index
    if _index is None:
        _index = GuideIndex.load(DEFAULT_INDEX_PATH)
    return _index


def reset_index() -> None:
    """Test helper: drop the cached singleton."""
    global _index
    _index = None
