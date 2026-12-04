from groq import RateLimitError
"""Search existing educational media for the EmoTutor whiteboard."""
from typing import Any
import requests
import traceback
from fastapi import APIRouter, Depends, HTTPException, Query
from app.auth.dependencies import get_current_user
from app.models.user import User
from pydantic import BaseModel, Field
from app.services.doodle_service import generate_drawing_plan
from app.services.svg_vision_service import analyze_svg_components
from app.services.svg_explanation_service import (
    generate_svg_explanation_plan,
)
from app.services.visual_router_service import select_visual
from app.services.svg_retrieval_service import find_svg, fetch_svg
from fastapi.responses import Response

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
    topic: str = Field(min_length=2, max_length=500)
    explanation: str = Field(min_length=1, max_length=12000)
    student_level: str = Field(default="Class 10 CBSE", max_length=100)
    learning_objective: str = Field(default="", max_length=1000)


@router.post("/drawing-plan")
def create_drawing_plan(
    request: DrawingPlanRequest,
    current_user: User = Depends(get_current_user),
):
    plan = generate_drawing_plan(
        topic=request.topic,
        explanation=request.explanation,
        student_level=request.student_level,
        learning_objective=request.learning_objective,
    )
    return {
        "success": True,
        "plan": plan,
    }


class SVGAnalysisRequest(BaseModel):
    diagram_image: str = Field(min_length=30, max_length=12_000_000)
    contact_sheet_image: str | None = Field(
        default=None,
        max_length=12_000_000,
    )
    groups: list[dict[str, Any]] = Field(
        default_factory=list,
        max_length=100,
    )

    elements: list[dict[str, Any]] = Field(
        default_factory=list,
        max_length=1000,
    )



@router.post("/analyze-svg")
def analyze_svg(
    request: SVGAnalysisRequest,
    current_user: User = Depends(get_current_user),
):
    try:
        result = analyze_svg_components(
            diagram_image=request.diagram_image,
            contact_sheet_image=request.contact_sheet_image,
            groups=request.groups,
            elements=request.elements,
        )

        return {
            "success": True,
            "analysis": result,
        }

    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail="Visual model rate limit; try again shortly.") from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    except Exception as exc:
        print(
            "SVG VISION ANALYSIS ERROR:",
            repr(exc),
            flush=True,
        )

        traceback.print_exc()

        raise HTTPException(
            status_code=502,
            detail="Scientific diagram analysis failed. Check backend logs.",
        ) from exc



class SVGExplanationRequest(BaseModel):
    analysis: dict[str, Any]
    groups: list[dict[str, Any]] = Field(
        default_factory=list,
        max_length=100,
    )
    elements: list[dict[str, Any]] = Field(
        default_factory=list,
        max_length=1000,
    )


@router.post("/svg-explanation-plan")
def create_svg_explanation_plan(
    request: SVGExplanationRequest,
    current_user: User = Depends(get_current_user),
):
    try:
        plan = generate_svg_explanation_plan(
    analysis=request.analysis,
    groups=request.groups,
    elements=request.elements,
)

        return {
            "success": True,
            "plan": plan,
        }

    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail="Visual model rate limit; try again shortly.") from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    except Exception as exc:
        print("SVG explanation-plan generation failed:", repr(exc))

        raise HTTPException(
            status_code=502,
            detail="Scientific diagram explanation could not be generated.",
        ) from exc

class VisualSelectionRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    explanation: str = Field(default="", max_length=12000)
    catalog: dict[str, str] | None = Field(default=None, max_length=50)


@router.post("/select-visual")
def choose_visual(
    request: VisualSelectionRequest,
    current_user: User = Depends(get_current_user),
):
    return {
        "success": True,
        "selection": select_visual(
            request.question, request.explanation, request.catalog
        ),
    }
class FindSVGRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    explanation: str = Field(default="", max_length=12000)


@router.post("/find-svg")
def find_svg_for_question(
    request: FindSVGRequest,
    current_user: User = Depends(get_current_user),
):
    return {"success": True, **find_svg(request.question, request.explanation)}


@router.get("/svg-proxy")
def svg_proxy(
    url: str = Query(..., max_length=500),
    current_user: User = Depends(get_current_user),
):
    try:
        svg_text = fetch_svg(url)
    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail="Visual model rate limit; try again shortly.") from exc

    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
        print("SVG proxy download failed:", repr(exc), flush=True)
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=502, detail="Could not download the diagram."
        ) from exc

    return Response(
        content=svg_text,
        media_type="image/svg+xml",
        headers={"Cache-Control": "private, max-age=3600"},
    )
