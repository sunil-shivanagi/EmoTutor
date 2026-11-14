"""Search existing educational media for the EmoTutor whiteboard."""
from typing import Any
import requests
from fastapi import APIRouter, Depends, HTTPException, Query
from app.auth.dependencies import get_current_user
from app.models.user import User
from pydantic import BaseModel, Field
from app.services.doodle_service import generate_drawing_plan

router = APIRouter(prefix="/visuals", tags=["Educational visuals"])
COMMONS_API = "https://commons.wikimedia.org/w/api.php"

@router.get("/search")
def search_visuals(
    q: str = Query(..., min_length=2, max_length=180),
    limit: int = Query(8, ge=1, le=20),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Return existing Wikimedia Commons image/video assets matching a topic."""
    query = " ".join(q.strip().split())
    if not query:
        return {"query": q, "results": []}

    # Chat prompts often begin with instruction words ("explain", "describe",
    # "tell me about"). Remove these so Commons searches for the actual concept.
    search_query = query
    for prefix in (
        "tell me about ", "can you explain ", "please explain ",
        "explain ", "describe ", "show me ", "what is ", "what are ",
        "how does ", "how do ", "teach me about ",
    ):
        if search_query.lower().startswith(prefix):
            search_query = search_query[len(prefix):].strip()
            break
    if not search_query:
        search_query = query

    params = {
        "action": "query", "format": "json", "generator": "search",
        # Keep the query broad. The previous filetype OR expression was overly
        # restrictive and could cause valid topics to return no results.
        "gsrsearch": search_query,
        "gsrnamespace": 6, "gsrlimit": limit,
        "prop": "imageinfo", "iiprop": "url|extmetadata|mime",
        "iiurlwidth": 1000,
    }
    try:
        response = requests.get(
            COMMONS_API, params=params, timeout=12,
            headers={"User-Agent": "EmoTutorEducationalWhiteboard/1.0 (educational project)"},
        )
        response.raise_for_status()
        payload = response.json()
    except (requests.RequestException, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Educational media search is temporarily unavailable") from exc

    pages = (payload.get("query") or {}).get("pages") or {}
    results = []
    for page in pages.values():
        info_list = page.get("imageinfo") or []
        if not info_list:
            continue
        info = info_list[0]
        mime = info.get("mime", "")
        if not (mime.startswith("image/") or mime.startswith("video/")):
            continue
        metadata = info.get("extmetadata") or {}
        def meta_value(key: str) -> str:
            value = metadata.get(key, {})
            return str(value.get("value", "")) if isinstance(value, dict) else ""
        results.append({
            "title": page.get("title", "Educational resource").removeprefix("File:"),
            "media_type": "video" if mime.startswith("video/") else "image",
            "mime": mime,
            "url": info.get("url"),
            "thumbnail_url": info.get("thumburl") or info.get("url"),
            "description": meta_value("ImageDescription")[:500],
            "artist": meta_value("Artist")[:200],
            "license": meta_value("LicenseShortName")[:100],
            "source_url": page.get("canonicalurl") or f'https://commons.wikimedia.org/wiki/{page.get("title", "").replace(" ", "_")}',
        })
    return {"query": query, "results": results}

class DrawingPlanRequest(BaseModel):
    explanation: str = Field(min_length=1, max_length=12000)


@router.post("/drawing-plan")
def create_drawing_plan(
    request: DrawingPlanRequest,
    current_user: User = Depends(get_current_user),
):
    plan = generate_drawing_plan(request.explanation)
    return {
        "success": True,
        "plan": plan,
    }
