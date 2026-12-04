
import json
import re
import traceback

from groq import Groq, RateLimitError
from app.services.visual_rate_limit import complete
from fastapi import HTTPException

from app.config import GROQ_API_KEY

def get_groq_client():
    if not GROQ_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="The AI drawing-plan service is not configured."
        )
    return Groq(api_key=GROQ_API_KEY, timeout=9, max_retries=0)
ALLOWED_TYPES = {
    "circle", "box", "underline", "label", "arrow", "ellipse", "polygon", "curve", "curved_arrow", "dashed_line", "connector",
    "reveal", "move", "rotate", "shorten", "erase"
}

CREATION_TYPES = {"circle", "box", "underline", "label", "arrow", "ellipse", "polygon", "curve", "curved_arrow", "dashed_line", "connector"}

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
  ],
  "steps": [
    {
      "title": "Main structure",
      "explanation": "This is the main structure. It forms the foundation of the process.",
      "action_start": 0,
      "action_end": 1
    }
  ]
}

Available creation actions:
- circle: cx, cy, radius, optional style
- box: x, y, width, height, optional style
- underline: x1, y, x2, optional style
- label: x, y, text, optional style. Never use x1 or y1 for labels.
- arrow: x1, y1, x2, y2, optional style
- connector: from_id, to_id (existing circle, box, ellipse or polygon IDs), optional style. Prefer connector for shape-to-shape arrows. Do not move, rotate or shorten connectors directly; move their endpoint shapes instead.
- ellipse: cx, cy, rx, ry (positive radii)
- polygon: points, an array of 3-12 [x,y] pairs
- curve / curved_arrow: x1, y1, qx, qy, x2, y2 (quadratic control point qx,qy)
- dashed_line: x1, y1, x2, y2
Use curved_arrow for curved directional connections; shorten only straight arrows.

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
For branching flowcharts or hierarchies, use connector IDs, one short label per node positioned at its center, and polygon diamonds for decisions. For explicit cycle diagrams use 3-7 labeled nodes and connector IDs forming one directed cycle. For decision branches put the actual condition (e.g. Yes or No) in connector style.branchLabel (maximum 24 characters); do not invent conditions. Use a restrained palette and readable layouts.
Prefer a small number of meaningful objects over decorative clutter.
Do not invent scientific facts absent from the explanation or reliable
general knowledge.
Do not use unsupported action types, external URLs, HTML, JavaScript,
or SVG markup.
Return no more than 24 actions. Creation actions are automatically revealed by the player; omit explicit reveal actions unless timing is essential.

TEACHING STEP REQUIREMENTS:
- Return a "steps" array containing 2-8 meaningful teaching steps when the topic allows.
- Each step must have a short student-friendly title and a clear spoken explanation.
- Each explanation should explain the scientific meaning of the corresponding drawing, not merely describe the drawing action.
- Group related shapes, labels, and arrows into one teaching step.
- Use action_start and action_end as zero-based, inclusive indices into the actions array.
- Teaching steps must be sequential, non-overlapping, and cover every action exactly once.
- If there are N actions, the final action_end must be N-1 (e.g. 19 actions means final index 18).
- Do not create one teaching step per individual shape.
- Keep explanations concise and suitable for Class 10 students.

Every style.color must be a six-digit hexadecimal value such as #239b73.
Never use CSS color names, rgb(), rgba(), or hsl() values.
"""



def validate_plan(plan: dict) -> dict:
    if not isinstance(plan, dict) or not isinstance(plan.get("actions"), list):
        raise ValueError("The AI response must contain an actions array.")

    actions = plan["actions"]

    if not actions or len(actions) > 40:
        raise ValueError("The drawing plan must contain 1-40 actions.")

    known_ids = set()
    live_types = {}
    connections = {}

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
            live_types[object_id] = kind

        elif object_id not in live_types:
            raise ValueError(
                f"Animation references unknown object: {object_id}"
            )

        if kind == "shorten" and live_types.get(object_id) != "arrow":
            raise ValueError("Only arrows can be shortened.")
        if kind in {"move", "rotate"} and live_types.get(object_id) == "connector":
            raise ValueError("Move or rotate connector endpoints instead.")
        if kind == "erase":
            live_types.pop(object_id, None)
            for cid, endpoints in list(connections.items()):
                if object_id in endpoints or cid == object_id:
                    live_types.pop(cid, None)
                    connections.pop(cid, None)

        duration = action.get("duration", 0.6)

        if not isinstance(duration, (int, float)) or isinstance(duration, bool):
            raise ValueError("Animation duration must be numeric.")

        if not 0 <= duration <= 5:
            raise ValueError(
                "Animation duration must be between 0 and 5 seconds."
            )

        if kind == "circle":
            _number(action, "cx")
            _number(action, "cy")

            if _number(action, "radius") <= 0:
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
            # Normalize only unambiguous coordinate aliases, then validate.
            for target, alias in (("x", "x1"), ("y", "y1")):
                if target not in action and alias in action:
                    action[target] = _number(action, alias)
                    action.pop(alias)
            _number(action, "x")
            _number(action, "y")

            if not isinstance(action.get("text"), str) or len(action["text"]) > 180:
                raise ValueError(
                    "Label text must be a string of at most 180 characters."
                )

        elif kind == "arrow":
            for field in ("x1", "y1", "x2", "y2"):
                _number(action, field)

        elif kind == "connector":
            a, b = action.get("from_id"), action.get("to_id")
            if not isinstance(a, str) or not isinstance(b, str) or a == b or any(live_types.get(v) not in {"circle", "box", "ellipse", "polygon"} for v in (a,b)):
                raise ValueError("Connector requires two distinct live shapes.")
            connections[object_id] = (a,b)
            style = action.get("style", {})
            if isinstance(style, dict) and "branchLabel" in style:
                label = style["branchLabel"]
                if not isinstance(label, str) or len(label) > 24 or any(ord(c) < 32 for c in label):
                    raise ValueError("Invalid connector branch label.")

        elif kind == "ellipse":
            cx, cy, rx, ry = (_number(action, f) for f in ("cx", "cy", "rx", "ry"))
            if not (0 < rx <= min(cx, 1000-cx) and 0 < ry <= min(cy, 420-cy)):
                raise ValueError("Ellipse must fit inside the canvas.")
        elif kind == "polygon":
            points = action.get("points")
            if not isinstance(points, list) or not 3 <= len(points) <= 12:
                raise ValueError("Polygon requires 3-12 points.")
            for point in points:
                if not isinstance(point, list) or len(point) != 2:
                    raise ValueError("Polygon points must be [x,y] pairs.")
                _canvas_point(*point)
            if len({tuple(p) for p in points}) < 3:
                raise ValueError("Polygon requires three distinct points.")
        elif kind in {"curve", "curved_arrow", "dashed_line"}:
            _canvas_point(action.get("x1"), action.get("y1"))
            _canvas_point(action.get("x2"), action.get("y2"))
            if (action["x1"], action["y1"]) == (action["x2"], action["y2"]):
                raise ValueError("Line endpoints must differ.")
            if kind != "dashed_line":
                _canvas_point(action.get("qx"), action.get("qy"))

        elif kind == "move":
            _number(action, "dx")
            _number(action, "dy")

        elif kind == "rotate":
            _number(action, "degrees")

        elif kind == "shorten":
            ratio = _number(action, "ratio")

            if not 0.1 <= ratio <= 1:
                raise ValueError("Shorten ratio must be between 0.1 and 1.")

        # Validate and normalize styles for drawing-creation actions.
        if kind in CREATION_TYPES:
            style = action.get("style", {})

            if not isinstance(style, dict):
                raise ValueError("Style must be an object.")

            color = style.get("color", "#2878c8")

            if isinstance(color, str):
                color = color.strip()

                # Convert shorthand hex colors, e.g. #abc -> #aabbcc.
                if re.fullmatch(r"#[0-9a-fA-F]{3}", color):
                    color = "#" + "".join(
                        character * 2 for character in color[1:]
                    )

                # Convert common color names to hex.
                color_aliases = {
                    "red": "#e53935",
                    "blue": "#2878c8",
                    "green": "#239b73",
                    "orange": "#f59e0b",
                    "yellow": "#facc15",
                    "purple": "#9333ea",
                    "black": "#222222",
                    "white": "#ffffff",
                    "gray": "#808080",
                    "grey": "#808080",
                }

                color = color_aliases.get(color.lower(), color)

            # Use a safe default if the AI supplies an invalid color.
            if (
                not isinstance(color, str)
                or not re.fullmatch(r"#[0-9a-fA-F]{6}", color)
            ):
                color = "#2878c8"

            style["color"] = color
            action["style"] = style

    # Validate the AI-generated teaching steps.
    steps = plan.get("steps")

    if not isinstance(steps, list) or not 1 <= len(steps) <= 12:
        raise ValueError("The plan must contain 1-12 teaching steps.")

    expected_start = 0

    for step_index, step in enumerate(steps):
        if not isinstance(step, dict):
            raise ValueError("Every teaching step must be an object.")

        title = step.get("title")
        explanation = step.get("explanation")
        action_start = step.get("action_start")
        action_end = step.get("action_end")

        if not isinstance(title, str) or not title.strip() or len(title) > 100:
            raise ValueError("Each teaching step needs a valid title.")

        if (
            not isinstance(explanation, str)
            or not explanation.strip()
            or len(explanation) > 500
        ):
            raise ValueError(
                "Each teaching step needs a valid explanation."
            )

        if (
            not isinstance(action_start, int)
            or isinstance(action_start, bool)
            or not isinstance(action_end, int)
            or isinstance(action_end, bool)
        ):
            raise ValueError(
                "Teaching-step action indices must be integers."
            )

        if action_start != expected_start:
            raise ValueError(
                "Teaching steps must cover actions in sequential order."
            )

        # Repair only the unambiguous final-step off-by-one error.
        if (step_index == len(steps) - 1
                and action_end == len(actions)
                and 0 <= action_start < len(actions)):
            action_end = len(actions) - 1
            step["action_end"] = action_end
            print(f"Repaired final teaching-step end: {len(actions)} -> {action_end}", flush=True)

        if action_end < action_start or action_end >= len(actions):
            raise ValueError("Teaching-step action range is invalid.")

        expected_start = action_end + 1

    if expected_start != len(actions):
        raise ValueError(
            "Teaching steps must cover every drawing action."
        )

    return plan



def _canvas_point(x, y):
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= limit
               for v, limit in ((x, 1000), (y, 420))):
        raise ValueError("Point must be inside the 1000x420 canvas.")


def _number(action: dict, field: str) -> float:
    value = action.get(field)
    if (
        not isinstance(value, (int, float))
        or isinstance(value, bool)
        or not -1000 <= value <= 2000
    ):
        raise ValueError(f"{field} must be a valid coordinate or number.")
    return value

def generate_drawing_plan(
    topic: str,
    explanation: str,
    student_level: str = "Class 10 CBSE",
    learning_objective: str = "",
) -> dict:
    if not isinstance(explanation, str) or not explanation.strip():
        raise HTTPException(status_code=422, detail="Explanation is required.")

    if len(explanation) > 12000:
        raise HTTPException(
            status_code=422,
            detail="Explanation must be 12,000 characters or fewer."
        )

    # Keep the drawing request short to reduce token usage.
    explanation = explanation.strip()[:2000]

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            "content": f"""
Create a progressive scientific whiteboard lesson.

TOPIC:
{topic}

STUDENT LEVEL:
{student_level}

LEARNING OBJECTIVE:
{learning_objective or "Explain the topic clearly using a visual diagram."}

CHAT EXPLANATION (REFERENCE ONLY):
{explanation}

IMPORTANT:
The chat explanation is reference material, NOT the visual teaching plan.

Independently identify the scientific structures, parts, stages,
relationships, or processes that need to be shown visually.

Create a logical teaching sequence:
1. Introduce the complete diagram or process.
2. Reveal its important components progressively.
3. Explain the scientific purpose of each component.
4. Show relationships, connections, or directions where relevant.
5. Finish with the complete concept.

For every teaching step:
- Give it a meaningful student-friendly title.
- Explain the scientific meaning of the currently revealed parts.
- Include the drawing actions that belong to that step.
- Do not simply say what is being drawn.

Return valid JSON only, following the required schema.
Use the 1000x420 canvas.
Use up to 24 drawing actions. Use 3-5 concise teaching steps.
Do not invent scientific facts.
Do not use Markdown fences.
"""
        },
    ]
    client = get_groq_client()
    # Retry once if the model returns malformed JSON or an invalid plan.
    for attempt in range(2):
        try:

            response = complete(client,
                model="openai/gpt-oss-120b",
                messages=messages,
                temperature=0.1,
                max_completion_tokens=2300,
                reasoning_effort="low",
                response_format={
                    "type": "json_object"
                },
                reasoning_format="hidden",
            )

            choice = response.choices[0]

            if choice.finish_reason == "length":
                raise ValueError(
                    "Drawing plan was truncated. "
                    "Increase max_completion_tokens."
                )

            content = choice.message.content or ""
            content = content.strip()


            content = response.choices[0].message.content or ""
            content = content.strip()
            print("DRAWING PLAN RAW RESPONSE:", flush=True)
            print(repr(content[:4000]), flush=True)
            print("END DRAWING PLAN RAW RESPONSE", flush=True)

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
            validated = validate_plan(plan)
            if re.search(r"\b(cycle|cyclic|circular process)\b", f"{topic} {learning_objective}", re.I):
                validated["layout"] = "cycle_flowchart"
            elif re.search(r"\bflow[ -]?chart\b", f"{topic} {learning_objective}", re.I):
                validated["layout"] = "graph_flowchart" if re.search(r"\b(branch(?:ing|es)?|decision|hierarch(?:y|ical)|tree)\b", f"{topic} {learning_objective}", re.I) else "linear_flowchart"
            elif re.search(r"\b(hierarchy|hierarchical|tree diagram)\b", f"{topic} {learning_objective}", re.I):
                validated["layout"] = "graph_flowchart"
            return validated

        
        except HTTPException:
            raise

        except (json.JSONDecodeError, ValueError) as exc:
            print(
                f"Drawing-plan JSON/validation error "
                f"(attempt {attempt + 1}/2): {type(exc).__name__}: {exc}"
            )

            if attempt == 0:
                
                messages.append({
                    "role": "user",
                    "content": (
                        "Your previous response was invalid. Correct the problem "
                        f"Validation error: {exc}. "
                        "Return a complete valid JSON object with an actions "
                        "array containing 1-24 valid actions. Final action_end must "
                        "equal len(actions)-1. Return JSON only."
                    ),
                })
                continue

            raise HTTPException(
                status_code=502,
                detail=f"Could not generate a valid drawing plan: {exc}"
            ) from exc

        except RateLimitError as exc:
            print(f"Doodle Groq rate limit: {exc}", flush=True)
            raise HTTPException(status_code=429, detail="Visual model rate limit; try again shortly.") from exc

        except Exception as exc:
            import traceback
            traceback.print_exc()
            raise HTTPException(
                status_code=502,
                detail="The AI drawing-plan service is temporarily unavailable."
            ) from exc

    raise HTTPException(
        status_code=502,
        detail="Could not generate a valid drawing plan after retrying."
    )
