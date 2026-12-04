
import json

from app.services.visual_cache import cached_visual
from app.services.llm_service import client
from app.services.visual_rate_limit import complete


EXPLANATION_MODEL = "openai/gpt-oss-120b"

SYSTEM_PROMPT = """
Teach the supplied scientific diagram accurately at Class 10 level. Return JSON only:
{"diagram_summary":"Brief introduction","steps":[{"component_ids":["component_1"],"teaching_focus":"Short focus","explanation":"Student-friendly explanation","annotations":[{"type":"label","component_id":"component_1","side":"above","text":"Short name","at":0.1},{"type":"arrow","from_component_id":"component_1","to_component_id":"component_2","text":"flow","at":0.5}]}]}
Create 2-5 logically ordered steps, each under 35 words, focused on one teaching idea. Avoid repetition. Include related components together when needed; not every component must be used. Use only supplied IDs and visual evidence; never invent components, coordinates, SVG references or visual details. Every discussed component must be in that step's component_ids; highlights must match narration.
Use 0-2 annotations per step, ordered by narration, with at between 0 and 1. Labels use exact component names (max 30 characters), only for components in the step, with side above/below/left/right. Arrows show verified direction, flow or relationships; both endpoints must be supplied IDs and at least one must be in the step. Prefer arrows for real flow/transmission; optional arrow text max 24 characters. Omit circles; mapped shapes are highlighted by the renderer. Never invent flow paths or coordinates. All marks must support the explanation.
"""


ANNOTATION_TYPES = {"label", "arrow", "circle"}
ANNOTATION_SIDES = {"above", "below", "left", "right"}


def _clean_annotations(raw, component_lookup, max_items=2, step_ids=None):
    """Keep only well-formed annotations referencing known components."""
    if not isinstance(raw, list):
        return []

    cleaned = []

    for item in raw[:max_items]:
        if not isinstance(item, dict):
            continue

        kind = item.get("type")

        if kind not in ANNOTATION_TYPES:
            continue

        try:
            at = float(item.get("at", 0.5))
        except (TypeError, ValueError):
            continue

        if not 0 <= at <= 1:
            continue

        mark = {
            "type": kind,
            "at": at,
        }

        if kind == "arrow":
            src = item.get("from_component_id")
            dst = item.get("to_component_id")

            if not (
                isinstance(src, str)
                and isinstance(dst, str)
                and src in component_lookup
                and dst in component_lookup
                and src != dst
                and (step_ids is None or src in step_ids or dst in step_ids)
            ):
                continue

            mark["from_component_id"] = src
            mark["to_component_id"] = dst

            if isinstance(item.get("text"), str):
                mark["text"] = item["text"][:24]

        else:
            cid = item.get("component_id")

            if not (
                isinstance(cid, str)
                and cid in component_lookup
                and (step_ids is None or cid in step_ids)
            ):
                continue

            mark["component_id"] = cid

            if kind == "label":
                side = item.get("side")
                mark["side"] = (
                    side if side in ANNOTATION_SIDES else "above"
                )
                mark["text"] = str(component_lookup[cid]["name"])[:30]

        cleaned.append(mark)

    cleaned.sort(key=lambda mark: mark["at"])
    return cleaned


@cached_visual(ttl=3600, max_entries=32, max_bytes=2_000_000,
               accept=lambda r: isinstance(r, dict) and bool(r.get("steps")))
def generate_svg_explanation_plan(
    analysis: dict,
    groups: list[dict] | None = None,
    elements: list[dict] | None = None,
) -> dict:

    if client is None:
        raise RuntimeError("Groq client is not configured")

    if not isinstance(analysis, dict):
        raise ValueError("Diagram analysis must be an object.")

    if not isinstance(elements, list) or not elements:
        raise ValueError(
        "Measured SVG element inventory was not supplied."
    )

    valid_element_refs = {
    item["element_ref"]
    for item in elements
    if isinstance(item, dict)
    and isinstance(item.get("element_ref"), str)
    and item["element_ref"].startswith("element_")
    }

    if not isinstance(elements, list) or not elements:
        raise ValueError(
            "Measured SVG element inventory was not supplied."
        )

    valid_element_refs = {
        item["element_ref"]
        for item in elements
        if isinstance(item, dict)
        and isinstance(item.get("element_ref"), str)
        and item["element_ref"].startswith("element_")
    }

    raw_components = analysis.get("components")

    if not isinstance(raw_components, list) or not raw_components:
        raise ValueError(
            "No identified scientific components were supplied."
        )

    components = []
    component_lookup = {}

    for item in raw_components:
        if not isinstance(item, dict):
            continue

        name = str(item.get("name", "")).strip()
        description = str(item.get("description", "")).strip()

        if not name:
            continue

        raw_refs = item.get("element_refs", [])

        if not isinstance(raw_refs, list):
            continue

        refs = list(dict.fromkeys(
            ref
        for ref in raw_refs
         if isinstance(ref, str)
        and ref in valid_element_refs
    ))

        if not refs:
            continue

        component_id = f"component_{len(components) + 1}"

        component = {
            "component_id": component_id,
            "name": name[:100],
            "description": description[:500],
            "element_refs": refs,
            "visual_evidence": str(
                item.get("visual_evidence", "")
            )[:500],
        }

        components.append(component)
        component_lookup[component_id] = component

    if not components:
        raise ValueError(
            "No usable element-referenced components were supplied."
        )

    prompt_data = {
        "diagram_summary": str(
            analysis.get("diagram_summary", "")
        )[:1000],
        "components": [
            {
                "component_id": component["component_id"],
                "name": component["name"],
                "description": component["description"],
                "visual_evidence": component["visual_evidence"],
            }
            for component in components
        ],
    }

    response = complete(client.with_options(timeout=11, max_retries=0),
        model=EXPLANATION_MODEL,
        messages=[
            {
                "role": "system",
                "content": SYSTEM_PROMPT,
            },
            {
                "role": "user",
                "content": json.dumps(
                    prompt_data,
                    ensure_ascii=False,
                    separators=(",", ":"),
                ),
            },
        ],
        temperature=0.2,
        max_completion_tokens=1600,
        reasoning_effort="low",
        reasoning_format="hidden",
        response_format={"type": "json_object"},
    )

    raw_result = response.choices[0].message.content

    if not raw_result:
        raise RuntimeError(
            "Explanation model returned an empty response."
        )

    try:
        result = json.loads(raw_result)
    except json.JSONDecodeError as exc:
        raise RuntimeError(
            "Explanation model returned invalid JSON."
        ) from exc

    raw_steps = result.get("steps")

    if not isinstance(raw_steps, list) or not raw_steps:
        raise ValueError(
            "The explanation model returned no teaching steps."
        )

    validated_steps = []

    for index, step in enumerate(raw_steps[:15], start=1):
        if not isinstance(step, dict):
            continue

        component_ids = step.get("component_ids")

        if not isinstance(component_ids, list) or not component_ids:
            continue

        component_ids = list(dict.fromkeys(component_ids))

        if not all(
            isinstance(component_id, str)
            and component_id in component_lookup
            for component_id in component_ids
        ):
            raise ValueError(
                f"Step {index} references an unknown component."
            )

        explanation = step.get("explanation")
        focus = step.get("teaching_focus")

        if not isinstance(explanation, str) or not explanation.strip():
            raise ValueError(
                f"Step {index} has no valid explanation."
            )

        if not isinstance(focus, str) or not focus.strip():
            raise ValueError(
                f"Step {index} has no valid teaching focus."
            )

        if len(explanation) > 1200 or len(focus) > 250:
            raise ValueError(
                f"Step {index} exceeds the text limits."
            )

        selected_components = [
            component_lookup[component_id]
            for component_id in component_ids
        ]

        element_refs = list(dict.fromkeys(
            ref
            for component in selected_components
            for ref in component["element_refs"]
        ))

        validated_steps.append({
            "step_number": index,
            "component_ids": component_ids,
            "component_names": [
                component["name"]
                for component in selected_components
            ],
            "element_refs": element_refs,
            "teaching_focus": focus.strip(),
            "explanation": explanation.strip(),
            "annotations": _clean_annotations(
                step.get("annotations"),
                component_lookup,
                step_ids=set(component_ids),
            ),
        })

    if not validated_steps:
        raise ValueError(
            "No valid teaching steps could be generated."
        )

    return {
        "model": EXPLANATION_MODEL,
        "components": [
            {
                "component_id": component["component_id"],
                "name": component["name"],
                "element_refs": component["element_refs"],
            }
            for component in components
        ],
        "diagram_summary": str(
            result.get(
                "diagram_summary",
                analysis.get("diagram_summary", ""),
            )
        )[:1000],
        "steps": validated_steps,
    }
