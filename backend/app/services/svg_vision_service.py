from groq import RateLimitError

import json
import re
from typing import Any
import base64
from io import BytesIO

from app.services.visual_cache import cached_visual
from app.services.llm_service import client
from app.services.visual_rate_limit import complete


VISION_MODEL = "qwen/qwen3.8-27b"



SYSTEM_PROMPT = """
You are a scientific diagram visual-analysis assistant for an
educational tutoring application.

You receive:
1. The complete scientific diagram.
2. Optionally, a contact sheet of SVG group previews.
3. Measured SVG group metadata, when available.
4. Measured individual SVG element metadata.

Your task is to identify scientifically meaningful components
visible in the actual diagram.

RULES:
- Use only references present in the supplied metadata.
- A component may map to one or more SVG groups.
- A component may also map directly to individual SVG elements.
- If no groups are available, use element_refs.
- Never invent group references or element references.
- Prefer meaningful scientific structures over arbitrary fragments.
- Use the visual appearance and metadata together.
- Do not force uncertain identifications.
- Provide evidence visible in the diagram.
- Confidence must be between 0 and 1.

Return valid JSON:

{
  "diagram_summary": "Brief summary",
  "components": [
    {
      "name": "Scientific component name",
      "description": "What the component represents",
      "group_refs": ["group_1"],
      "element_refs": ["element_1", "element_2"],
      "confidence": 0.95,
      "visual_evidence": "Visible evidence supporting identification"
    }
  ]
}

When groups exist, use group_refs where appropriate.
When groups do not exist, use element_refs directly.
Both fields may be used together.
"""


def _validate_image_data(image_data: str, field_name: str) -> None:
    if not image_data:
        raise ValueError(f"{field_name} is required")

    if not re.match(
        r"^data:image/(png|jpeg|webp);base64,",
        image_data,
    ):
        raise ValueError(
            f"{field_name} must be a PNG, JPEG or WebP data URL"
        )



def _metadata_fallback_result(elements, groups):
    """Build conservative mappings using labels or actual SVG group structure."""

    valid_groups = {
        group.get("element_ref")
        for group in groups
        if isinstance(group, dict)
        and isinstance(group.get("element_ref"), str)
    }

    labels_by_group = {}
    standalone_labels = []

    for element in elements:
        if not isinstance(element, dict):
            continue

        if element.get("type") != "text":
            continue

        label = str(element.get("text") or "").strip()

        if len(label) < 2:
            continue

        parent = element.get("parent_ref")
        ancestors = element.get("ancestor_refs") or []

        if not isinstance(ancestors, list):
            ancestors = []

        if parent in valid_groups:
            nearest_group = parent
        else:
            nearest_group = next(
                (ref for ref in ancestors if ref in valid_groups),
                None,
            )

        if nearest_group:
            labels_by_group.setdefault(nearest_group, []).append(
                (label, element["element_ref"])
            )
        else:
            standalone_labels.append(
                (label, element["element_ref"])
            )

    components = []

    # First preference: actual text labels.
    for group_ref, entries in labels_by_group.items():
        names = list(dict.fromkeys(label for label, _ in entries))

        components.append({
            "name": " / ".join(names[:3])[:100],
            "description": (
                "Identified using visible SVG labels and measured group membership."
            ),
            "group_refs": [group_ref],
            "element_refs": [ref for _, ref in entries],
            "confidence": 0.55,
            "visual_evidence": (
                "Actual text labels are associated with this SVG group."
            ),
        })

    for label, element_ref in standalone_labels:
        components.append({
            "name": label[:100],
            "description": "Identified from a visible SVG text label.",
            "group_refs": [],
            "element_refs": [element_ref],
            "confidence": 0.5,
            "visual_evidence": "An actual text element exists in the SVG.",
        })

    # Second preference: real SVG groups, if no text labels were extracted.
    if not components:
        candidates = [
            group for group in groups
            if isinstance(group, dict)
            and isinstance(group.get("element_ref"), str)
        ]

        def group_area(group):
            try:
                return (
                    float(group.get("width") or 0)
                    * float(group.get("height") or 0)
                )
            except (TypeError, ValueError):
                return 0

        candidates.sort(key=group_area, reverse=True)

        for index, group in enumerate(candidates[:8], start=1):
            components.append({
                "name": f"Diagram region {index}",
                "description": (
                    "A grouped visual region of the scientific diagram. "
                    "Its exact scientific identity was not established."
                ),
                "group_refs": [group["element_ref"]],
                "element_refs": [],
                "confidence": 0.25,
                "visual_evidence": (
                    "This region corresponds to an actual measured SVG group."
                ),
            })

    return {
        "diagram_summary": (
            "Components identified using available SVG labels and structure."
        ),
        "components": components,
    }
def _prepare_image_data(
    image_data: str,
    max_dimension: int = 768,
    quality: int = 70,
) -> str:
    """Resize and compress an image before sending it to the vision model."""

    try:
        from PIL import Image

        header, encoded = image_data.split(",", 1)
        image_bytes = base64.b64decode(encoded)

        image = Image.open(BytesIO(image_bytes)).convert("RGB")
        image.thumbnail((max_dimension, max_dimension))

        output = BytesIO()
        image.save(output, format="JPEG", quality=quality, optimize=True)

        compressed = base64.b64encode(output.getvalue()).decode("utf-8")
        return f"data:image/jpeg;base64,{compressed}"

    except Exception as exc:
        raise RuntimeError(
            f"Could not prepare SVG analysis image: {exc}"
        ) from exc


def _build_compact_metadata(groups, elements, budget=4200):
    """Build a bounded metadata payload instead of sending every SVG element."""

    def area(item):
        try:
            return max(0, float(item.get("width") or 0)) * max(
                0, float(item.get("height") or 0)
            )
        except (TypeError, ValueError):
            return 0

    valid_groups = [
        item for item in groups
        if isinstance(item, dict)
        and isinstance(item.get("element_ref"), str)
    ]

    valid_elements = [
        item for item in elements
        if isinstance(item, dict)
        and isinstance(item.get("element_ref"), str)
    ]

    # Retain the largest groups, which are more likely to represent
    # meaningful structures than tiny decorative SVG groups.
    selected_groups = sorted(
        valid_groups,
        key=area,
        reverse=True,
    )[:18]

    # Text labels are useful, so prioritize them.
    text_elements = [
        item for item in valid_elements
        if item.get("type") == "text"
    ][:16]

    # Add representative large shapes for diagrams without text labels.
    other_elements = [
        item for item in valid_elements
        if item.get("type") != "text"
    ]

    other_elements = sorted(
        other_elements,
        key=area,
        reverse=True,
    )[:24]

    selected_elements = text_elements + other_elements

    def box(item):
        def number(key):
            try:
                return round(float(item.get(key) or 0), 1)
            except (TypeError, ValueError):
                return 0

        return [
            number("x"),
            number("y"),
            number("width"),
            number("height"),
        ]

    compact_groups = [
        {
            "ref": item["element_ref"],
            "parent": item.get("parent_ref"),
            "source_id": str(item.get("source_id") or "")[:60],
            "depth": item.get("depth"),
            "box": box(item),
            "types": item.get("direct_child_types", {}),
        }
        for item in selected_groups
    ]

    compact_elements = [
        {
            "ref": item["element_ref"],
            "type": item.get("type"),
            "box": box(item),
            "text": str(item.get("text") or "")[:100],
            "fill": str(item.get("fill") or "")[:18],
            "stroke": str(item.get("stroke") or "")[:18],
            "parent": item.get("parent_ref"),
            "source_id": str(item.get("source_id") or "")[:60],
        }
        for item in selected_elements
    ]

    metadata = {
        "groups": compact_groups,
        "elements": compact_elements,
    }

    # Hard limit on metadata size. This prevents accidental oversized
    # requests if a future SVG contains unusually large metadata fields.
    serialized = json.dumps(metadata, ensure_ascii=True, separators=(",", ":"))
    while len(serialized) > budget and (compact_elements or compact_groups):
        if len(compact_elements) > len(compact_groups) or not compact_groups:
            compact_elements.pop()
        else:
            compact_groups.pop()
        serialized = json.dumps(metadata, ensure_ascii=True, separators=(",", ":"))

    return serialized

@cached_visual(ttl=3600, max_entries=32, max_bytes=2_000_000,
               accept=lambda r: isinstance(r, dict) and r.get("analysis_source") == "vision_model" and bool(r.get("components")))
def analyze_svg_components(
    diagram_image: str,
    contact_sheet_image: str | None = None,
    groups: list[dict[str, Any]] | None = None,
    elements: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:

    if client is None:
        raise RuntimeError("Groq vision client is not configured")

    groups = groups or []
    elements = elements or []

    _validate_image_data(diagram_image, "diagram_image")

    if contact_sheet_image:
        _validate_image_data(
            contact_sheet_image,
            "contact_sheet_image",
        )

    valid_refs = {
        item.get("element_ref")
        for item in elements
        if isinstance(item, dict)
        and isinstance(item.get("element_ref"), str)
    }

    if not valid_refs:
        raise ValueError(
            "No valid measured SVG element references were supplied."
        )

    valid_group_refs = {
        group.get("element_ref")
        for group in groups
        if isinstance(group, dict)
        and isinstance(group.get("element_ref"), str)
    }

    # Build a small metadata payload instead of sending every SVG element.
    metadata = _build_compact_metadata(groups, elements)

    user_prompt = f"""
Analyse the supplied scientific diagram.

Use the actual diagram image as the primary source of visual information.

The following is a compact selection of measured SVG metadata.
It contains real references from the original SVG.

MEASURED SVG METADATA:
{metadata}

Identify up to 7 distinct scientifically meaningful structures visible in the image. Prioritize coverage of major visible parts, not repeated regions. Keep summary under 15 words, description and evidence under 10 words each. Use at most 3 references per component. Return compact JSON.

For every component:
- Give its scientific name.
- Explain what it represents.
- Associate it with actual supplied SVG references.
- Prefer group_refs when a group represents the structure.
- Use element_refs when a component is not grouped.
- Assign a confidence score between 0 and 1.
- Explain the visible evidence.

Important:
- Never invent SVG references.
- Only use references present in the supplied metadata.
- Do not identify a structure solely from its coordinates.
- Match color, geometry, source IDs and visible anatomy. Text labels alone are not anatomical geometry. Avoid broad groups containing unrelated structures. Prefer precise shape references. A long narrow shaft and a rounded body must not share a reference unless the SVG truly combines them; in that case do not claim separate precise mappings. Check each name against its referenced geometry before returning.
- Do not force uncertain identifications.
- It is acceptable to return fewer components if uncertain.

Return valid JSON in this format:
{{
    "diagram_summary": "Brief diagram summary",
    "components": [
        {{
            "name": "Component name",
            "description": "What it represents",
            "group_refs": [],
            "element_refs": [],
            "confidence": 0.9,
            "visual_evidence": "Visible evidence"
        }}
    ]
}}
"""

    offered = json.loads(metadata)
    offered_groups = {g["ref"] for g in offered["groups"]}
    offered_elements = {e["ref"] for e in offered["elements"]}
    geometry_refs = {e["element_ref"] for e in elements if isinstance(e, dict) and e.get("type") != "text" and e.get("visible", True) and e.get("element_ref") in valid_refs}
    used_fallback = False

    try:
        # Compress images before sending them to Groq.
        prepared_diagram = _prepare_image_data(
            diagram_image,
            max_dimension=512,
            quality=70,
        )

        content = [
            {
                "type": "text",
                "text": user_prompt,
            },
            {
                "type": "image_url",
                "image_url": {
                    "url": prepared_diagram,
                },
            },
        ]

        print(f"SVG vision metadata chars={len(metadata)}; single image <=512px", flush=True)

        response = complete(client.with_options(timeout=11, max_retries=0),
            model=VISION_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": SYSTEM_PROMPT,
                },
                {
                    "role": "user",
                    "content": content,
                },
            ],
            temperature=0.1,
            max_completion_tokens=850,
            response_format={"type": "json_object"},
        )

        raw_result = response.choices[0].message.content

        if not raw_result:
            raise RuntimeError(
                "Vision model returned an empty response."
            )

        result = json.loads(raw_result)

        if (
            not isinstance(result, dict)
            or not isinstance(result.get("components"), list)
            or not result["components"]
        ):
            raise RuntimeError(
                "Vision model returned no usable components."
            )

    except RateLimitError:
        raise
    except Exception as exc:
        print(
            "SVG vision analysis failed:",
            repr(exc),
            flush=True,
        )

        # Unverified metadata cannot establish anatomical identity.
        raise RuntimeError("Scientific vision analysis unavailable; no verified mapping.") from exc

    # Map each actual group to its measured SVG elements.
    group_to_elements = {
        ref: []
        for ref in valid_group_refs
    }

    for element in elements:
        if not isinstance(element, dict):
            continue

        element_ref = element.get("element_ref")

        if element_ref not in valid_refs:
            continue

        ancestor_refs = element.get("ancestor_refs", [])

        if not isinstance(ancestor_refs, list):
            ancestor_refs = []

        parent_ref = element.get("parent_ref")

        if (
            isinstance(parent_ref, str)
            and parent_ref not in ancestor_refs
        ):
            ancestor_refs = [
                parent_ref,
                *ancestor_refs,
            ]

        for group_ref in set(ancestor_refs):
            if group_ref in group_to_elements:
                group_to_elements[group_ref].append(element_ref)

    components = []
    mapped_refs = set()

    for item in result.get("components", []):
        if not isinstance(item, dict):
            continue

        raw_group_refs = item.get("group_refs", [])
        raw_element_refs = item.get("element_refs", [])

        if not isinstance(raw_group_refs, list):
            raw_group_refs = []

        if not isinstance(raw_element_refs, list):
            raw_element_refs = []

        group_refs = [
            ref for ref in raw_group_refs
            if isinstance(ref, str) and ref in offered_groups
        ]

        direct_refs = [
            ref for ref in raw_element_refs
            if isinstance(ref, str) and ref in offered_elements
        ]

        expanded_refs = [
            ref
            for group_ref in group_refs
            for ref in group_to_elements.get(group_ref, [])
        ]

        refs = list(dict.fromkeys(ref for ref in (direct_refs + expanded_refs) if ref in geometry_refs))

        if not refs:
            continue

        try:
            confidence = float(item.get("confidence", 0))
        except (TypeError, ValueError):
            confidence = 0.0

        confidence = max(0.0, min(1.0, confidence))

        if used_fallback or confidence < 0.75 or not str(item.get("visual_evidence") or "").strip():
            continue
        name = str(item.get("name", "")).strip()

        if not name:
            continue

        components.append({
            "name": name[:100],
            "description": str(
                item.get("description", "")
            )[:500],
            "element_refs": refs,
            "confidence": confidence,
            "visual_evidence": str(
                item.get("visual_evidence", "")
            )[:500],
            "status": "candidate",
        })

        mapped_refs.update(refs)

    if not components:
        raise RuntimeError(
            "No components could be mapped to valid SVG elements."
        )

    return {
        "model": VISION_MODEL,
        "analysis_source": (
            "svg_metadata_fallback"
            if used_fallback
            else "vision_model"
        ),
        "diagram_summary": str(
            result.get("diagram_summary", "")
        )[:1000],
        "components": components,
        "unmapped_elements": sorted(
            valid_refs - mapped_refs
        ),
    }