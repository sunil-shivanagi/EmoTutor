
/* EmoTutor: validated drawing-plan executor */
(() => {
  const ALLOWED_ACTIONS = new Set([
    "circle", "box", "underline", "label", "arrow",
    "reveal", "move", "rotate", "shorten", "erase"
  ]);

  const MAX_ACTIONS = 100;
  const MAX_DURATION = 10;

  function requireNumber(value, name) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${name} must be a finite number`);
    }
    return value;
  }

  function requireId(value) {
    if (typeof value !== "string" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) {
      throw new Error("Invalid or missing object ID");
    }
    return value;
  }

  function durationOf(action) {
    const duration = action.duration ?? 0.6;
    requireNumber(duration, "duration");
    if (duration < 0 || duration > MAX_DURATION) {
      throw new Error(`Duration must be between 0 and ${MAX_DURATION}s`);
    }
    return duration;
  }

  async function executeAction(action) {
    if (!action || typeof action !== "object" || Array.isArray(action)) {
      throw new Error("Each action must be an object");
    }

    if (!ALLOWED_ACTIONS.has(action.type)) {
      throw new Error(`Unsupported action: ${action.type}`);
    }

    const id = requireId(action.id);
    const duration = durationOf(action);

    switch (action.type) {
      case "circle":
        EmoDoodle.circle(
          id,
          requireNumber(action.cx, "cx"),
          requireNumber(action.cy, "cy"),
          requireNumber(action.radius, "radius"),
          action.style || {}
        );
        break;

      case "box":
        EmoDoodle.box(
          id,
          requireNumber(action.x, "x"),
          requireNumber(action.y, "y"),
          requireNumber(action.width, "width"),
          requireNumber(action.height, "height"),
          action.style || {}
        );
        break;

      case "underline":
        EmoDoodle.underline(
          id,
          requireNumber(action.x1, "x1"),
          requireNumber(action.y, "y"),
          requireNumber(action.x2, "x2"),
          action.style || {}
        );
        break;

      case "label":
        if (typeof action.text !== "string" || action.text.length > 300) {
          throw new Error("Label text must be a string of at most 300 characters");
        }
        EmoDoodle.label(
          id,
          requireNumber(action.x, "x"),
          requireNumber(action.y, "y"),
          action.text,
          action.style || {}
        );
        break;

      case "arrow":
        EmoDoodle.arrow(
          id,
          requireNumber(action.x1, "x1"),
          requireNumber(action.y1, "y1"),
          requireNumber(action.x2, "x2"),
          requireNumber(action.y2, "y2"),
          action.style || {}
        );
        break;

      case "reveal":
        await EmoDoodle.reveal(id, duration);
        break;

      case "move":
        await EmoDoodle.move(
          id,
          requireNumber(action.dx, "dx"),
          requireNumber(action.dy, "dy"),
          duration
        );
        break;

      case "rotate":
        await EmoDoodle.rotate(
          id,
          requireNumber(action.degrees, "degrees"),
          duration
        );
        break;

      case "shorten":
        await EmoDoodle.shorten(
          id,
          requireNumber(action.ratio, "ratio"),
          duration
        );
        break;

      case "erase":
        await EmoDoodle.erase(id, duration);
        break;
    }
  }

  async function play(plan) {
    if (!window.EmoDoodle || !EmoDoodle.draw) {
      throw new Error("Initialize EmoDoodle before playing a plan");
    }

    if (!plan || !Array.isArray(plan.actions)) {
      throw new Error("A plan must contain an actions array");
    }

    if (plan.actions.length > MAX_ACTIONS) {
      throw new Error(`A plan may contain at most ${MAX_ACTIONS} actions`);
    }

    // Validate the action names and IDs before execution.
    const knownIds = new Set();

    for (const action of plan.actions) {
      if (!action || !ALLOWED_ACTIONS.has(action.type)) {
        throw new Error(`Unsupported action: ${action?.type}`);
      }

      const id = requireId(action.id);

      if (["circle", "box", "underline", "label", "arrow"].includes(action.type)) {
        if (knownIds.has(id) || EmoDoodle.objects.has(id)) {
          throw new Error(`Duplicate object ID: ${id}`);
        }
        knownIds.add(id);
      } else if (!knownIds.has(id) && !EmoDoodle.objects.has(id)) {
        throw new Error(`Action refers to an object not yet created: ${id}`);
      }

      durationOf(action);
    }


for (const action of plan.actions) {
  await executeAction(action);
}

// Ensure every created object is revealed, even if the AI
// accidentally omitted its reveal action.
const revealedIds = new Set(
  plan.actions
    .filter(action => action.type === "reveal")
    .map(action => action.id)
);

for (const action of plan.actions) {
  if (
    ["circle", "box", "underline", "label", "arrow"].includes(action.type) &&
    !revealedIds.has(action.id)
  ) {
    await EmoDoodle.reveal(action.id, 0.5);
  }
}

return { success: true, actionsExecuted: plan.actions.length };

  }

  window.EmoDoodlePlanner = { play };
})();
