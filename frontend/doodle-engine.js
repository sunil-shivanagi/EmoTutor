
/* EmoTutor reusable doodle primitives */
(() => {
  const engine = {
    draw: null,
    objects: new Map(),

    init(container) {
      const host = typeof container === "string"
        ? document.querySelector(container)
        : container;

      if (!host) throw new Error("Doodle container not found");
      if (!window.SVG || !window.gsap || !window.rough) {
        throw new Error("SVG.js, GSAP or Rough.js did not load");
      }

      host.querySelector(".doodle-stage")?.remove();

      const stage = document.createElement("div");
      stage.className = "doodle-stage";
      stage.style.cssText =
        "position:absolute;inset:0;pointer-events:none;overflow:hidden;";

      if (getComputedStyle(host).position === "static") {
        host.style.position = "relative";
      }

      host.appendChild(stage);
      this.draw = SVG().addTo(stage)
      .size("100%", "100%")
      .viewbox(0, 0, 1000, 420)
      .attr({ preserveAspectRatio: "xMidYMid meet" });
      this.stage = stage;
      this.objects.clear();
      return this;
    },


arrow(id, x1, y1, x2, y2, options = {}) {
  if (!this.draw) throw new Error("Call init() first");
  if (this.objects.has(id)) {
    throw new Error(`Object "${id}" already exists`);
  }

  const color = options.color || "#2878c8";
  const width = options.width || 3;
  const headLength = options.headLength || 13;
  const group = this.draw.group();

  const item = {
    type: "arrow",
    group,
    x1, y1, x2, y2,
    originalX2: x2,
    originalY2: y2,
    paths: [],
    redraw: null
  };

  // Rebuild the shaft and arrowhead at a chosen fraction
  // of the original arrow length.
  item.redraw = (ratio, hideForReveal = false) => {
    group.clear();

    const ex = x1 + (x2 - x1) * ratio;
    const ey = y1 + (y2 - y1) * ratio;
    const angle = Math.atan2(ey - y1, ex - x1);

    const shaft = rough.svg(this.draw.node).line(
      x1, y1, ex, ey,
      {
        stroke: color,
        strokeWidth: width,
        roughness: options.roughness ?? 1.1,
        bowing: 0.8
      }
    );

    group.node.appendChild(shaft);

    const a1 = angle + Math.PI * 0.82;
    const a2 = angle - Math.PI * 0.82;

    const head = this.draw.polyline([
      [ex + headLength * Math.cos(a1), ey + headLength * Math.sin(a1)],
      [ex, ey],
      [ex + headLength * Math.cos(a2), ey + headLength * Math.sin(a2)]
    ]).fill("none").stroke({
      color,
      width,
      linecap: "round",
      linejoin: "round"
    });

    group.add(head);

    item.paths = [...group.node.querySelectorAll("path, polyline")];

    item.paths.forEach(path => {
      try {
        const length = path.getTotalLength();
        path.style.strokeDasharray = length;
        path.style.strokeDashoffset = hideForReveal ? length : 0;
      } catch {}
    });

    item.ratio = ratio;
    item.x2 = ex;
    item.y2 = ey;
  };

  item.redraw(1, true);
  this.objects.set(id, item);
  return item;
},


    reveal(id, duration = 0.8) {
      const item = this.get(id);
      if (item.type === "label") {
        return gsap.fromTo(item.group.node,
          { opacity: 0 },
          { opacity: 1, duration, ease: "power1.inOut" }
        );
      }
      return gsap.to(item.paths, {
        strokeDashoffset: 0,
        duration,
        stagger: 0.08,
        ease: "power1.inOut"
      });
    },

    move(id, dx, dy, duration = 0.5) {
      const item = this.get(id);
      return gsap.to(item.group.node, {
        x: dx,
        y: dy,
        duration,
        ease: "power2.inOut"
      });
    },

    rotate(id, degrees, duration = 0.5) {
  const item = this.get(id);

  let cx = 0;
  let cy = 0;

  if (item.type === "arrow" || item.type === "underline") {
    cx = (item.x1 + item.x2) / 2;
    cy = item.type === "arrow"
      ? (item.y1 + item.y2) / 2
      : item.y;
  } else if (item.type === "circle") {
    cx = item.cx;
    cy = item.cy;
  } else if (item.type === "box") {
    cx = item.x + item.width / 2;
    cy = item.y + item.height / 2;
  } else if (item.type === "label") {
    cx = item.x;
    cy = item.y;
  }

  return gsap.to(item.group.node, {
    rotation: degrees,
    svgOrigin: `${cx} ${cy}`,
    duration,
    ease: "power2.inOut"
  });
},



shorten(id, ratio = 0.7, duration = 0.5) {
  const item = this.get(id);

  if (item.type !== "arrow") {
    throw new Error(`Object "${id}" is not an arrow`);
  }

  ratio = Math.max(0.1, Math.min(1, Number(ratio)));

  const progress = { ratio: item.ratio ?? 1 };

  return gsap.to(progress, {
    ratio,
    duration,
    ease: "power2.inOut",
    onUpdate: () => item.redraw(progress.ratio)
  });
},



    erase(id, duration = 0.3) {
      const item = this.get(id);
      return gsap.to(item.group.node, {
        opacity: 0,
        duration,
        onComplete: () => {
          item.group.remove();
          this.objects.delete(id);
        }
      });
    },

    circle(id, cx, cy, radius, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const color = options.color || "#2878c8";
      const shape = rough.svg(this.draw.node).circle(cx, cy, radius * 2, {
        stroke: color,
        strokeWidth: options.width || 2.5,
        fill: "none",
        roughness: options.roughness ?? 1.1
      });

      const group = this.draw.group();
      group.node.appendChild(shape);

      const paths = [...group.node.querySelectorAll("path, polyline")];
      paths.forEach(path => {
        try {
          const length = path.getTotalLength();
          path.style.strokeDasharray = length;
          path.style.strokeDashoffset = length;
        } catch {}
      });

      this.objects.set(id, { group, paths, type: "circle", cx, cy, radius });
      return this.objects.get(id);
    },

    box(id, x, y, width, height, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const shape = rough.svg(this.draw.node).rectangle(x, y, width, height, {
        stroke: options.color || "#2878c8",
        strokeWidth: options.width || 2.5,
        fill: "none",
        roughness: options.roughness ?? 1.1
      });

      const group = this.draw.group();
      group.node.appendChild(shape);

      const paths = [...group.node.querySelectorAll("path, polyline")];
      paths.forEach(path => {
        try {
          const length = path.getTotalLength();
          path.style.strokeDasharray = length;
          path.style.strokeDashoffset = length;
        } catch {}
      });

      this.objects.set(id, { group, paths, type: "box", x, y, width, height });
      return this.objects.get(id);
    },

    underline(id, x1, y, x2, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const shape = rough.svg(this.draw.node).line(x1, y, x2, y, {
        stroke: options.color || "#e59b22",
        strokeWidth: options.width || 3,
        roughness: options.roughness ?? 1.1
      });

      const group = this.draw.group();
      group.node.appendChild(shape);

      const paths = [...group.node.querySelectorAll("path, polyline")];
      paths.forEach(path => {
        try {
          const length = path.getTotalLength();
          path.style.strokeDasharray = length;
          path.style.strokeDashoffset = length;
        } catch {}
      });

      this.objects.set(id, { group, paths, type: "underline", x1, y, x2 });
      return this.objects.get(id);
    },

    label(id, x, y, text, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const group = this.draw.group();
      const label = this.draw.text(String(text))
        .font({
          family: "Arial, sans-serif",
          size: options.fontSize || 20,
          weight: options.bold ? "bold" : "normal"
        })
        .fill(options.color || "#25334a")
        .move(x, y);

      group.add(label);
      group.opacity(0);

      this.objects.set(id, {
        group,
        paths: [],
        type: "label",
        x, y,
        text: String(text)
      });

      return this.objects.get(id);
    },

    get(id) {
      const item = this.objects.get(id);
      if (!item) throw new Error(`Unknown doodle object: ${id}`);
      return item;
    }
  };


  window.EmoDoodle = engine;
})();
