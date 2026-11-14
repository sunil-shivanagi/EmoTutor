
import json
import re

from groq import Groq
from fastapi import HTTPException

from app.config import GROQ_API_KEY

def get_groq_client():
    if not GROQ_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="The AI drawing-plan service is not configured."
        )
    return Groq(api_key=GROQ_API_KEY)
ALLOWED_TYPES = {
    "circle", "box", "underline", "label", "arrow",
    "reveal", "move", "rotate", "shorten", "erase"
}

CREATION_TYPES = {"circle", "box", "underline", "label", "arrow"}

SYSTEM_PROMPT = """
You create educational whiteboard drawing plans for EmoTutor.

Convert a school-level science explanation into a progressive, hand-drawn
whiteboard sequence synchronized conceptually with the explanation.

Return ONLY valid JSON in this exact general format:
{
  "actions": [
    {
      "type": "circle",
      "id": "object_1",
      "cx": 120,
      "cy": 100,
      "radius": 30,
      "style": {"color": "#239b73"}
    },
    {
      "type": "reveal",
      "id": "object_1",
      "duration": 0.8
    }
  ]
}

Available creation actions:
- circle: cx, cy, radius, optional style
- box: x, y, width, height, optional style
- underline: x1, y, x2, optional style
- label: x, y, text, optional style
- arrow: x1, y1, x2, y2, optional style

Available animation actions:
- reveal: id, optional duration
- move: id, dx, dy, optional duration
- rotate: id, degrees, optional duration
- shorten: id, ratio, optional duration
- erase: id, optional duration

Canvas coordinates use a 1000 x 420 reference area.
Keep all objects within x=40 to x=900 and y=40 to y=360.
Keep labels and shapes away from the edges.
Arrange the diagram horizontally or vertically so the entire diagram fits.
Use short labels and avoid overlapping arrows, labels, and shapes.
Use unique IDs containing only letters, numbers, underscores, or hyphens.
Use simple, accurate labels appropriate for school students.
Create objects before animating them.
Use arrows to show scientifically correct relationships and direction.
Reveal objects in a sensible teaching order.
Use a restrained palette and readable layouts.
Prefer a small number of meaningful objects over decorative clutter.
Do not invent scientific facts absent from the explanation or reliable
general knowledge.
Do not use unsupported action types, external URLs, HTML, JavaScript,
or SVG markup.
Return no more than 40 actions.
"""


def validate_plan(plan: dict) -> dict:
    if not isinstance(plan, dict) or not isinstance(plan.get("actions"), list):
        raise ValueError("The AI response must contain an actions array.")

    actions = plan["actions"]

    if not actions or len(actions) > 40:
        raise ValueError("The drawing plan must contain 1–40 actions.")

    known_ids = set()

    for action in actions:
        if not isinstance(action, dict):
            raise ValueError("Every action must be an object.")

        kind = action.get("type")
        object_id = action.get("id")

        if kind not in ALLOWED_TYPES:
            raise ValueError(f"Unsupported action type: {kind}")

        if not isinstance(object_id, str) or not re.fullmatch(
            r"[A-Za-z0-9_-]{1,64}", object_id
        ):
            raise ValueError("Invalid drawing object ID.")

        if kind in CREATION_TYPES:
            if object_id in known_ids:
                raise ValueError(f"Duplicate object ID: {object_id}")
            known_ids.add(object_id)
        elif object_id not in known_ids:
            raise ValueError(f"Animation references unknown object: {object_id}")

        duration = action.get("duration", 0.6)
        if not isinstance(duration, (int, float)) or isinstance(duration, bool):
            raise ValueError("Animation duration must be numeric.")
        if not 0 <= duration <= 5:
            raise ValueError("Animation duration must be between 0 and 5 seconds.")

        if kind == "circle":
            _number(action, "cx")
            _number(action, "cy")
            radius = _number(action, "radius")
            if radius <= 0:
                raise ValueError("Circle radius must be positive.")

        elif kind == "box":
            _number(action, "x")
            _number(action, "y")
            if _number(action, "width") <= 0 or _number(action, "height") <= 0:
                raise ValueError("Box dimensions must be positive.")

        elif kind == "underline":
            _number(action, "x1")
            _number(action, "x2")
            _number(action, "y")

        elif kind == "label":
            _number(action, "x")
            _number(action, "y")
            if not isinstance(action.get("text"), str) or len(action["text"]) > 180:
                raise ValueError("Label text must be a string of at most 180 characters.")

        elif kind == "arrow":
            for field in ("x1", "y1", "x2", "y2"):
                _number(action, field)

        elif kind == "move":
            _number(action, "dx")
            _number(action, "dy")

        elif kind == "rotate":
            _number(action, "degrees")

        elif kind == "shorten":
            ratio = _number(action, "ratio")
            if not 0.1 <= ratio <= 1:
                raise ValueError("Shorten ratio must be between 0.1 and 1.")

        style = action.get("style", {})
        if kind in CREATION_TYPES:
            if not isinstance(style, dict):
                raise ValueError("Style must be an object.")
            color = style.get("color", "#2878c8")
            if not isinstance(color, str) or not re.fullmatch(
                r"#[0-9a-fA-F]{6}", color
            ):
                raise ValueError("Invalid style color.")

    return plan


def _number(action: dict, field: str) -> float:
    value = action.get(field)
    if (
        not isinstance(value, (int, float))
        or isinstance(value, bool)
        or not -1000 <= value <= 2000
    ):
        raise ValueError(f"{field} must be a valid coordinate or number.")
    return value


def generate_drawing_plan(explanation: str) -> dict:
    if not isinstance(explanation, str) or not explanation.strip():
        raise HTTPException(status_code=422, detail="Explanation is required.")

    if len(explanation) > 12000:
        raise HTTPException(
            status_code=422,
            detail="Explanation must be 12,000 characters or fewer."
        )

    # Keep the drawing request short to reduce token usage.
    explanation = explanation.strip()[:4500]

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            "content": (
                "Create a clear, scientifically accurate educational whiteboard diagram for this school-level explanation. "
                "Return valid JSON only. Use 18–35 actions when the topic needs a detailed diagram, with a maximum of 40 actions. "
                "Include the main structures, relevant smaller parts, directional arrows where scientifically appropriate, and short non-overlapping labels. "
                "Use the 1000x420 canvas effectively and leave space between structures and labels. "
                "Create every object before referencing its ID. Include a reveal action for every created object so that every shape and label becomes visible. "
                "Keep the diagram simple enough for a school student to understand. Do not use Markdown fences.\n\n"
                + explanation
            ),
        },
    ]
    client = get_groq_client()
    # Retry once if the model returns malformed JSON or an invalid plan.
    for attempt in range(2):
        try:
            response = client.chat.completions.create(
        model="openai/gpt-oss-120b",
        messages=messages,
        temperature=0.1,
        max_tokens=3000,
        response_format={"type": "json_object"},
        )

            content = response.choices[0].message.content or ""
            content = content.strip()

            # Remove optional Markdown JSON fences.
            content = re.sub(
                r"^\s*```(?:json)?\s*|\s*```\s*$",
                "",
                content,
                flags=re.IGNORECASE,
            ).strip()

            # If extra text surrounds the JSON, extract the JSON object.
            start = content.find("{")
            end = content.rfind("}")

            if start == -1 or end <= start:
                raise ValueError("The model did not return a JSON object.")

            plan = json.loads(content[start:end + 1])
            return validate_plan(plan)

        except HTTPException:
            raise

        except (json.JSONDecodeError, ValueError) as exc:
            if attempt == 0:
                messages.append({
                    "role": "assistant",
                    "content": content if "content" in locals() else "",
                })
                messages.append({
                    "role": "user",
                    "content": (
                        "Your previous response was invalid. Correct the problem "
                        "and return a complete valid JSON object with an actions "
                        "array containing 1–40 valid actions. Return JSON only."
                    ),
                })
                continue

            raise HTTPException(
                status_code=502,
                detail=f"Could not generate a valid drawing plan: {exc}"
            ) from exc

        except Exception as exc:
            # Avoid retrying account, network, or provider errors blindly.
            print(f"Drawing-plan provider error: {type(exc).__name__}: {exc}")
            raise HTTPException(
                status_code=502,
                detail="The AI drawing-plan service is temporarily unavailable."
            ) from exc

    raise HTTPException(
        status_code=502,
        detail="Could not generate a valid drawing plan after retrying."
    )
