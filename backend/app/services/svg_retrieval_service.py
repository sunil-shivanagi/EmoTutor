from app.services.visual_rate_limit import complete
"""Find a suitable scientific SVG on Wikimedia Commons for any question."""
import json
import threading
import re
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

import requests

from app.services.visual_cache import cached_visual
from app.services.doodle_service import get_groq_client

COMMONS_API = "https://commons.wikimedia.org/w/api.php"
HEADERS = {"User-Agent": "EmoTutorEducationalWhiteboard/1.0 (educational project)"}
ALLOWED_HOST = "upload.wikimedia.org"

MAX_SVG_BYTES = 3_000_000
MAX_ELEMENTS = 900  # the frontend rejects diagrams with more than 1000
MAX_GROUPS = 90     # the frontend rejects diagrams with more than 100
SEARCH_LIMIT = 12

PREFIXES = (
    "tell me about ", "can you explain ", "please explain ", "explain ",
    "describe ", "show me ", "what is ", "what are ", "how does ",
    "how do ", "teach me about ",
)


CHOOSER_PROMPT = """
You select scientific diagrams for a Class 10 Science educational tutor.

You receive a student's question and candidate SVG diagrams containing
an ID, title and description.

Choose a candidate only if it directly represents the main subject.

RELEVANCE RULES:
- Prefer diagrams showing the complete requested structure.
- A diagram showing only a related organ or a single substructure is not sufficient for a whole-structure question. Reject renal corpuscle alone for whole nephron.
- A nephron diagram should show identifiable nephron structures,
  such as the glomerulus, Bowman's capsule, renal tubule or Loop of Henle.
- A diagram of the whole kidney alone is NOT a nephron diagram.
- Do not confuse a general biological illustration with a labelled
  structural diagram.
- Reject icons, logos, maps, charts and decorative art.

LANGUAGE RULES:
- Prefer English-labelled diagrams.
- Diagrams without visible text labels are acceptable.
- Reject diagrams with clearly non-English labels.
- Do not assume the language from the title alone.
- If the label language cannot be established from the available
  information, prefer another candidate when possible.

SELECTION:
- Choose the most relevant candidate.
- Do not reject a suitable diagram merely because it does not contain
  every structure mentioned in the explanation.
- Never invent an ID.
- If no candidate directly represents the subject, return null.

Return ONLY JSON:
{"choice": <candidate id or null>, "reason": "<short explanation>"}
"""

_SVG_CACHE: dict[str, str] = {}
_SVG_CACHE_MAX = 20
_SVG_CACHE_LOCK = threading.Lock()


def _cache_put(url: str, text: str) -> None:
    with _SVG_CACHE_LOCK:
        if len(_SVG_CACHE) >= _SVG_CACHE_MAX:
            _SVG_CACHE.pop(next(iter(_SVG_CACHE)))
        _SVG_CACHE[url] = text

def _clean_query(question: str) -> str:
    query = " ".join(question.strip().split())
    lowered = query.lower()
    for prefix in PREFIXES:
        if lowered.startswith(prefix):
            query = query[len(prefix):].strip()
            break
    query = re.sub(r"^(?:the\s+)?(?:structure|anatomy|parts|diagram|cross.section)\s+of\s+(?:the\s+)?", "", query, flags=re.I)
    return query.strip(" .?!,:;")[:120]



def _query_variants(question: str, explanation: str = "") -> list[str]:
    text = question.lower()
    query = _clean_query(question)

    if re.search(r"\b(neuron|nerve cell)\b", text) and not re.search(r"\b(synapse|synaptic|axon|myelin)\b", text):
        return ["labelled neuron structure diagram", "neuron axon dendrite SVG", "nerve cell anatomy diagram"]

    if any(term in text for term in (
        "synapse", "synaptic cleft", "neurotransmitter",
        "vesicle", "synaptic transmission"
    )):
        return [
            "chemical synapse structure diagram",
            "synaptic transmission neurotransmitter release diagram",
            "synaptic cleft labelled scientific diagram",
            "synapse anatomy SVG",
        ]

    if any(term in text for term in (
        "nephron", "loop of henle", "counter-current",
        "countercurrent", "descending limb", "ascending limb",
        "glomerulus", "bowman's capsule", "renal corpuscle"
    )):
        return [
            "nephron structure diagram",
            "nephron labelled anatomy",
            "nephron anatomy SVG",
            "kidney nephron collecting duct diagram",
        ]

    if any(term in text for term in (
        "axon", "myelin", "ranvier", "saltatory",
        "nerve fibre", "nerve fiber"
    )):
        return [
            "myelinated axon saltatory conduction diagram",
            "nodes of Ranvier myelin sheath diagram",
            "action potential propagation myelinated nerve fiber",
            "axon anatomy SVG",
        ]

    if any(term in text for term in (
        "neuron", "dendrite", "nerve cell"
    )):
        return [
            "labelled neuron structure diagram",
            "neuron axon dendrite myelin sheath SVG",
            "nerve cell anatomy diagram",
        ]

    return list(dict.fromkeys([
        f"{query} anatomy",
        f"{query} diagram",
        query,
    ]))

def _plain(html: str, limit: int) -> str:
    return re.sub(r"<[^>]+>", "", html or "").strip()[:limit]



def _search_commons(query: str) -> list[dict]:
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": f"{query} filetype:svg",
        "gsrnamespace": 6,
        "gsrlimit": SEARCH_LIMIT,
        "prop": "imageinfo",
        "iiprop": "url|extmetadata|mime|size",
    }

    try:
        response = requests.get(
            COMMONS_API,
            params=params,
            headers=HEADERS,
            timeout=(3, 6),
        )
        response.raise_for_status()

        pages = (
            response.json().get("query") or {}
        ).get("pages") or {}

    except (requests.RequestException, ValueError) as exc:
        print(
            f"Wikimedia search failed for {query!r}: {exc}",
            flush=True,
        )
        return []

    found = []

    for page in pages.values():
        info = (page.get("imageinfo") or [{}])[0]

        url = info.get("url")

        if info.get("mime") != "image/svg+xml" or not url:
            continue

        if (info.get("size") or 0) > MAX_SVG_BYTES:
            continue

        meta = info.get("extmetadata") or {}

        def value(key: str) -> str:
            item = meta.get(key, {})
            return (
                str(item.get("value", ""))
                if isinstance(item, dict)
                else ""
            )

        title = page.get("title", "").removeprefix("File:")

        found.append({
            "rank": page.get("index", 999),
            "title": title,
            "url": url,
            "description": _plain(value("ImageDescription"), 500),
            "artist": _plain(value("Artist"), 200),
            "license": _plain(value("LicenseShortName"), 100),
            "source_url": (
                page.get("canonicalurl")
                or (
                    "https://commons.wikimedia.org/wiki/File:"
                    + title.replace(" ", "_")
                )
            ),
        })

    found.sort(key=lambda item: item["rank"])

    for index, item in enumerate(found):
        item["id"] = index

    return found


def _inspect(candidate: dict) -> dict:
    """Download the SVG and check it against the pipeline's limits."""
    candidate.update(
        {"elements": None, "groups": None, "usable": False, "error": None}
    )

    parsed = urlparse(candidate["url"])
    if parsed.scheme != "https" or parsed.hostname != ALLOWED_HOST:
        candidate["error"] = f"host:{parsed.hostname}"
        return candidate

    with _SVG_CACHE_LOCK:
        cached = _SVG_CACHE.get(candidate["url"])
    if cached is not None:
        text = cached
    else:
        text = None
    try:
        if text is None:
            response = requests.get(
                candidate["url"], headers=HEADERS, timeout=(3, 5), stream=True, allow_redirects=False
            )
            response.raise_for_status()
            if response.status_code != 200:
                candidate["error"] = f"download:{response.status_code}"
                response.close()
                return candidate
    
            chunks, total = [], 0
            for chunk in response.iter_content(65536):
                total += len(chunk)
                if total > MAX_SVG_BYTES:
                    candidate["error"] = "too_large"
                    response.close()
                    return candidate
                chunks.append(chunk)
            response.close()
    except requests.RequestException as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        candidate["error"] = f"download:{status or type(exc).__name__}"
        return candidate

    if text is None:
        text = b"".join(chunks).decode("utf-8", errors="ignore")
    if "<svg" not in text[:20000]:
        candidate["error"] = "not_svg"
        return candidate

    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        candidate["error"] = "invalid_xml"
        return candidate
    if root.tag.rsplit("}", 1)[-1] != "svg":
        candidate["error"] = "not_svg"
        return candidate
    counts = Counter(node.tag.rsplit("}", 1)[-1] for node in root.iter())
    candidate["elements"] = sum(counts[tag] for tag in ("path", "circle", "ellipse", "line", "polygon", "polyline", "rect", "text", "use"))
    candidate["groups"] = counts["g"]
    candidate["usable"] = (
    1 <= candidate["elements"] <= MAX_ELEMENTS
    and 0 <= candidate["groups"] <= MAX_GROUPS
)
    if candidate["usable"]:
        _cache_put(candidate["url"], text)
    else:
        candidate["error"] = f"outside_limits:elements={candidate['elements']},groups={candidate['groups']}"
    return candidate

def _choose(question: str, explanation: str, usable: list[dict]):
    if "nephron" in question.lower() and not any(t in question.lower() for t in ("corpuscle", "glomerulus", "capsule")):
        usable = [c for c in usable if not re.search(r"renal[ _-]corpuscle|glomerulus|bowman", c["title"], re.I) or "nephron" in c["title"].lower()]
        if not usable:
            return None, "no_complete_nephron_candidate"
    listing = [
        {"id": c["id"], "title": c["title"], "description": c["description"][:200]}
        for c in usable
    ]
    try:
        client = get_groq_client()
        response = complete(client.with_options(timeout=10, max_retries=0),
            model="openai/gpt-oss-120b",
            messages=[
                {"role": "system", "content": CHOOSER_PROMPT},
                {
                    "role": "user",
                    "content": (
                        f"Student question: {question.strip()[:500]}\n\n"
                        f"Explanation given: {explanation.strip()[:800]}\n\n"
                        f"Candidates:\n{json.dumps(listing, ensure_ascii=False, separators=(chr(44), chr(58)))}"
                    ),
                },
            ],
            temperature=0,
            max_tokens=500,
            reasoning_effort="low",
        )
        content = (response.choices[0].message.content or "").strip()
        print("SVG CHOOSER RAW RESPONSE:", repr(content[:400]), flush=True)

        start, end = content.find("{"), content.rfind("}")
        if start == -1 or end <= start:
            raise ValueError("Chooser returned no JSON object.")
        data = json.loads(content[start:end + 1])

        reason = str(data.get("reason", ""))[:200]
        by_id = {c["id"]: c for c in usable}
        choice = data.get("choice")
        if isinstance(choice, int) and not isinstance(choice, bool) and choice in by_id:
            return by_id[choice], reason
        return None, reason or "no_suitable_candidate"
    except Exception as exc:
        print("SVG chooser failed:", repr(exc), flush=True)
        return None, "chooser_unavailable"



@cached_visual(ttl=900, max_entries=32, max_bytes=2_000_000,
               accept=lambda r: isinstance(r, dict) and bool(r.get("selection")))
def find_svg(question: str, explanation: str = "") -> dict:
    """Search several relevant queries and select a usable scientific SVG."""

    queries = _query_variants(question, explanation)
    candidates_by_url = {}

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(_search_commons, queries))
    for query, result in zip(queries, results):
        print(f"SVG search {query!r}: {len(result)} SVG candidates", flush=True)
        for candidate in result:
            candidates_by_url.setdefault(candidate["url"], candidate)

    candidates = list(candidates_by_url.values())
    subject_words = set(re.findall(r"[a-z0-9]+", _clean_query(question).lower())) - {"the", "of", "and", "a", "in"}
    def rank(candidate):
        title = set(re.findall(r"[a-z0-9]+", candidate["title"].lower()))
        description = set(re.findall(r"[a-z0-9]+", candidate["description"].lower()))
        name = candidate["title"].lower()
        english = bool(re.search(r"(?:[ _(-](?:en|english)[ )_.-])", name))
        foreign = bool(re.search(r"[ _-](?:az|el|hr|se|syc|fa|he|ru|fr|de|es|ar|zh|ja|pt|it)\.svg$", name))
        return (3 * len(subject_words & title) + len(subject_words & description) + 12 * english - 12 * foreign, -candidate["rank"])
    candidates.sort(key=rank, reverse=True)
    candidates = candidates[:12]

    if not candidates:
        return {
            "query": " | ".join(queries),
            "selection": None,
            "reason": "no_svg_results",
            "candidates": [],
        }

    # IDs must be unique across all search queries.
    for index, candidate in enumerate(candidates):
        candidate["id"] = index

    inspected = []
    for candidate in candidates:
        inspected.append(_inspect(candidate))
        if sum(c["usable"] for c in inspected) >= 2:
            break
        if candidate["error"] == "download:429":
            break  # Do not hammer Wikimedia after throttling.
    candidates = inspected

    for candidate in candidates:
        print(f"SVG candidate {candidate['title']!r}: elements={candidate['elements']} groups={candidate['groups']} result={candidate['error'] or 'usable'}", flush=True)
    usable = [candidate for candidate in candidates if candidate["usable"]]

    selection, reason = (None, "no_usable_candidates")

    if usable:
        selection, reason = _choose(question, explanation, usable)

    return {
        "query": " | ".join(queries),
        "selection": selection,
        "reason": reason,
        "candidates": [
            {
                key: candidate[key]
                for key in (
                    "id", "title", "elements",
                    "groups", "usable", "error"
                )
            }
            for candidate in candidates
        ],
    }


def fetch_svg(url: str) -> str:
    """Return a Commons SVG for the proxy route (cached from retrieval)."""
    parsed = urlparse(url)
    if (
        parsed.scheme != "https"
        or parsed.hostname != ALLOWED_HOST
        or not parsed.path.startswith("/wikipedia/commons/")
        or not parsed.path.lower().endswith(".svg")
    ):
        raise ValueError("Only Wikimedia Commons SVG files can be loaded.")

    text = _SVG_CACHE.get(url)

    if text is None:
        response = requests.get(url, headers=HEADERS, timeout=15, stream=True)
        response.raise_for_status()

        chunks, total = [], 0
        for chunk in response.iter_content(65536):
            total += len(chunk)
            if total > MAX_SVG_BYTES:
                raise ValueError("The diagram is too large.")
            chunks.append(chunk)

        text = b"".join(chunks).decode("utf-8", errors="ignore")
        if "<svg" not in text[:20000]:
            raise ValueError("The file is not an SVG.")
        _cache_put(url, text)

    # Drop external stylesheet imports; the frontend also strips scripts.
    return re.sub(r"@import[^;]*;", "", text)