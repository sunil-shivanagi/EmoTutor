
import json
import re

from app.services.doodle_service import get_groq_client


# Visual types the router may choose from.
# Add a new type here when a matching frontend renderer is implemented.
VISUAL_TYPES = {
    "doodle": (
        "AI-generated whiteboard drawing: processes, cycles, sequences, "
        "flows, cause-and-effect and abstract or conceptual explanations."
    ),
    "svg": (
        "Pre-made scientific diagram with identifiable labelled parts "
        "that can be highlighted one at a time. Only usable when one of "
        "the listed SVG diagrams directly shows the main subject."
    ),
}


# Fallback catalogue used only when no valid catalogue is supplied.
SVG_DIAGRAMS = {
    "neuron": "Structure of a neuron (nerve cell) with its identifiable parts.",
    "plantCell": "Structure of a plant cell with its identifiable organelles.",
}


FALLBACK = {
    "mode": "svg_search",
    "diagram_id": None,
    "reason": "router_unavailable",
}


def build_system_prompt(catalog: dict) -> str:
    """Build the system prompt used by the visual router."""

    available_diagrams = "\n".join(
        f"- {diagram_id}: {description}"
        for diagram_id, description in catalog.items()
    )

    return f"""
Choose the best visual strategy for the student's question and explanation.
Curated SVG catalog (may be empty):
{available_diagrams}
Return JSON with mode, diagram_id, reason.
- mode svg: use an exact catalog ID only if it depicts the main concept.
- mode svg_search: seek a detailed scientific diagram when no curated diagram fits,
  especially anatomy, organelles, scientific structures or complex mechanisms.
- mode doodle: use simple circles, boxes, arrows, labels and lines for concepts
  that these primitives can adequately explain, such as algorithms and simple flows.
Do not choose doodle merely because the catalog lacks a suitable diagram.
For svg_search or doodle, diagram_id must be null. Never invent IDs.
""".strip()


def select_visual(
    question: str,
    explanation: str = "",
    catalog: dict | None = None,
) -> dict:
    """Choose a curated SVG only when a valid catalogue is supplied."""

    catalog = {
        key: str(value)[:200]
        for key, value in (catalog or {}).items()
        if isinstance(key, str)
        and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", key)
    }

    try:
        client = get_groq_client()

        response = client.chat.completions.create(
            model="openai/gpt-oss-120b",
            messages=[
                {
                    "role": "system",
                    "content": build_system_prompt(catalog),
                },
                {
                    "role": "user",
                    "content": (
                        f"Student question: {question.strip()[:500]}\n\n"
                        f"Explanation given: {explanation.strip()[:1500]}"
                    ),
                },
            ],
            temperature=0,
            max_tokens=500,
            timeout=12,
            response_format={"type": "json_object"},
        )

        content = (
            response.choices[0].message.content or ""
        ).strip()

        if not content:
            raise ValueError("Router returned an empty response.")

        data = json.loads(content)

        if not isinstance(data, dict):
            raise ValueError("Router response is not a JSON object.")

        mode = data.get("mode")
        diagram_id = data.get("diagram_id")
        reason = str(data.get("reason", ""))[:200]

        # Accept SVG only when the returned ID exists in the catalogue.
        if mode == "svg" and isinstance(diagram_id, str) and diagram_id in catalog:
            return {
                "mode": "svg",
                "diagram_id": diagram_id,
                "reason": reason or "matching_curated_svg",
            }

        # All other responses safely fall back to Doodle.
        return {
            "mode": mode if mode in ("doodle", "svg_search") else "svg_search",
            "diagram_id": None,
            "reason": reason or "no_matching_curated_svg",
        }

    except Exception as exc:
        print(
            "Visual router fell back to doodle:",
            repr(exc),
            flush=True,
        )

        return {
            **FALLBACK,
            "reason": "router_unavailable",
        }
