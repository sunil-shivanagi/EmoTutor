
(() => {
  "use strict";

    // Filled from assets/svg-manifest.json by loadManifest().
  let SVG_DIAGRAMS = {};
  let selectedDiagram = null;

  async function loadManifest() {
    const response = await fetch("assets/svg-manifest.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Could not load SVG manifest: HTTP ${response.status}`);
    }

    const manifest = await response.json();
    const loaded = {};

    for (const entry of manifest.diagrams || []) {
      const valid =
        entry &&
        /^[A-Za-z0-9_-]{1,40}$/.test(entry.id) &&
        typeof entry.title === "string" &&
        typeof entry.url === "string" &&
        /^assets\/[A-Za-z0-9_.-]+\.svg$/.test(entry.url);

      if (!valid) {
        console.warn("Skipping invalid SVG manifest entry:", entry);
        continue;
      }

      loaded[entry.id] = {
        url: entry.url,
        title: entry.title,
        description: String(entry.description || "")
      };
    }

    if (!Object.keys(loaded).length) {
      throw new Error("The SVG manifest contains no valid diagrams.");
    }

    SVG_DIAGRAMS = loaded;

    if (!SVG_DIAGRAMS[selectedDiagram]) {
      selectedDiagram = Object.keys(SVG_DIAGRAMS)[0];
    }
  }

  const DRAWABLE_SELECTOR =
    "path, circle, ellipse, line, polygon, polyline, rect";

  let lesson = null;
  let currentStep = 0;
  let lessonElements = [];
  let remoteSource = null;

  function getElement(id) {
    return document.getElementById(id);
  }

  function setStatus(message, state = null) {
    if (typeof window.setWhiteboardStatus === "function") {
        window.setWhiteboardStatus(message, state);
        return;
    }

    const status = getElement("whiteboard-status");
    if (status) status.textContent = message;
}

  function create(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  async function loadSVG(source = remoteSource || SVG_DIAGRAMS[selectedDiagram], signal) {
    const response = await fetch(
      source.url,
      { signal, ...(source.credit ? { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } } : {}) }
    );

    if (!response.ok) {
      throw new Error(`Could not load the diagram: HTTP ${response.status}`);
    }

    const svgText = await response.text();
    const parsed = new DOMParser().parseFromString(
      svgText,
      "image/svg+xml"
    );

    if (parsed.querySelector("parsererror")) {
      throw new Error("The diagram could not be parsed.");
    }

    const svg = parsed.documentElement;

    if (svg.tagName.toLowerCase() !== "svg") {
      throw new Error("The loaded file does not contain an SVG root.");
    }

    // Some SVG files have width and height but no viewBox.
// Create a matching viewBox without changing the original geometry.
if (!svg.hasAttribute("viewBox")) {
  const width = svg.width.baseVal.value;
  const height = svg.height.baseVal.value;

  if (!width || !height) {
    throw new Error(
      "SVG has neither a valid viewBox nor usable dimensions."
    );
  }

  svg.setAttribute(
    "viewBox",
    `0 0 ${width} ${height}`
  );
}

    svg.querySelectorAll("script, foreignObject").forEach(node => {
      node.remove();
    });

    svg.querySelectorAll("*").forEach(node => {
      [...node.attributes].forEach(attribute => {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim();

        if (name.startsWith("on")) {
          node.removeAttribute(attribute.name);
        }

        if (
          (name === "href" || name.endsWith(":href")) &&
          /^(https?:|data:|javascript:)/i.test(value)
        ) {
          node.removeAttribute(attribute.name);
        }
      });
    });

    return document.importNode(svg, true);
  }

  
function measureGroups(svg) {
    const groups = [...svg.querySelectorAll("g")];

    // Groups are optional. Individual SVG elements can still be analysed.
    if (!groups.length) {
        return { groups: [], metadata: [] };
    }

    const svgRect = svg.getBoundingClientRect();
    const viewBox = svg.viewBox.baseVal;

    if (
        !viewBox.width ||
        !viewBox.height ||
        !svgRect.width ||
        !svgRect.height
    ) {
        throw new Error("The SVG has invalid dimensions.");
    }

    const scaleX = svgRect.width / viewBox.width;
    const scaleY = svgRect.height / viewBox.height;

    const groupIndex = new Map(
        groups.map((group, index) => [group, index])
    );

    const metadata = groups.map((group, index) => {
        const rect = group.getBoundingClientRect();
        let bounds = [viewBox.x + (rect.left-svgRect.left)/scaleX, viewBox.y + (rect.top-svgRect.top)/scaleY, rect.width/scaleX, rect.height/scaleY];
        try {
          const b = group.getBBox();
          const m = svg.getScreenCTM().inverse().multiply(group.getScreenCTM());
          const pts = [[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y]) => new DOMPoint(x,y).matrixTransform(m));
          const xs=pts.map(p=>p.x), ys=pts.map(p=>p.y);
          bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)];
        } catch (_) { /* retain measured fallback */ }
        const parent = group.parentElement.closest("g");
        const parentIndex = parent ? groupIndex.get(parent) : null;

        let depth = 0;
        let ancestor = parent;

        while (ancestor) {
            depth++;
            ancestor = ancestor.parentElement.closest("g");
        }

        const childGroups = [...group.children]
            .filter(child => child.tagName.toLowerCase() === "g")
            .map(child => `group_${groupIndex.get(child) + 1}`);

        const counts = {};

        [...group.children].forEach(child => {
            const type = child.tagName.toLowerCase();
            counts[type] = (counts[type] || 0) + 1;
        });

        return {
            element_ref: `group_${index + 1}`,
            source_id: group.getAttribute("id") || null,
            parent_ref: parentIndex === null
                ? null
                : `group_${parentIndex + 1}`,
            depth,
            child_groups: childGroups,
            direct_children: group.children.length,
            direct_child_types: counts,
            x: Number(bounds[0].toFixed(2)),
            y: Number(bounds[1].toFixed(2)),
            width: Number(bounds[2].toFixed(2)),
            height: Number(bounds[3].toFixed(2))
        };
    });

    return { groups, metadata };
}



   function assignSVGElementRefs(svg) {
  const selector = `${DRAWABLE_SELECTOR}, text, use`;

  const excludedAncestors = [
    "defs",
    "marker",
    "clipPath",
    "mask",
    "pattern",
    "symbol"
  ];

  const elements = [...svg.querySelectorAll(selector)].filter(element => {
    return !element.parentElement.closest(
      excludedAncestors.join(",")
    );
  });

  elements.forEach((element, index) => {
    element.setAttribute(
      "data-emotutor-element-ref",
      `element_${index + 1}`
    );
  });
}
  function measureSVGElements(svg) {
const selector = `${DRAWABLE_SELECTOR}, text, use`;
const EXCLUDED_ANCESTORS = [
  "defs",
  "marker",
  "clipPath",
  "mask",
  "pattern",
  "symbol"
];

const elements = [...svg.querySelectorAll(selector)].filter(element => {
  return !element.parentElement.closest(
    EXCLUDED_ANCESTORS.join(",")
  );
});
    const rootMatrix = svg.getScreenCTM();

    if (!rootMatrix) {
      throw new Error("Could not calculate the SVG coordinate system.");
    }

    const rootInverse = rootMatrix.inverse();

    const groups = [...svg.querySelectorAll("g")];

    const groupIndex = new Map(
      groups.map((group, index) => [group, index])
    );

    const inventory = [];

    assignSVGElementRefs(svg);

    elements.forEach((element, index) => {
  

  try {
        const bbox = element.getBBox();
        const screenMatrix = element.getScreenCTM();

        if (!screenMatrix) return;

        const matrix = rootInverse.multiply(screenMatrix);

        const points = [
          new DOMPoint(bbox.x, bbox.y),
          new DOMPoint(bbox.x + bbox.width, bbox.y),
          new DOMPoint(bbox.x, bbox.y + bbox.height),
          new DOMPoint(bbox.x + bbox.width, bbox.y + bbox.height)
        ].map(point => point.matrixTransform(matrix));

        const xs = points.map(point => point.x);
        const ys = points.map(point => point.y);

        const x = Math.min(...xs);
        const y = Math.min(...ys);
        const width = Math.max(...xs) - x;
        const height = Math.max(...ys) - y;

        const parentGroup = element.parentElement.closest("g");

        const ancestorRefs = [];

let ancestor = parentGroup;

while (ancestor) {
    const index = groupIndex.get(ancestor);

    if (index !== undefined) {
        ancestorRefs.push(`group_${index + 1}`);
    }

    ancestor = ancestor.parentElement.closest("g");
}

        const computed = getComputedStyle(element);
        const isVisible =
  computed.display !== "none" &&
  computed.visibility !== "hidden" &&
  Number(computed.opacity) > 0;

if (!isVisible) return;

        inventory.push({
          element_ref: `element_${index + 1}`,
          source_id: element.getAttribute("id") || null,
          type: element.tagName.toLowerCase(),

          
          parent_ref: parentGroup
            ? `group_${groupIndex.get(parentGroup) + 1}`
            : null,

          ancestor_refs: ancestorRefs,
          group_depth: ancestorRefs.length,

          text: element.tagName.toLowerCase() === "text"
            ? element.textContent.trim().slice(0, 120)
            : null,

          x: Number(x.toFixed(2)),
          y: Number(y.toFixed(2)),
          width: Number(width.toFixed(2)),
          height: Number(height.toFixed(2)),
          visible: isVisible,
          fill: computed.fill,
          stroke: computed.stroke
        });

      } catch (error) {
        console.warn(
          "Could not inspect SVG element:",
          element,
          error
        );
      }
    });

    return inventory;
  }


  function makeGroupPreview(svg, groupIndex, geometry) {
    const preview = svg.cloneNode(true);

    preview.querySelectorAll(DRAWABLE_SELECTOR).forEach(shape => {
      shape.style.setProperty("display", "none", "important");
    });

    const previewGroups = [...preview.querySelectorAll("g")];
    const selected = previewGroups[groupIndex];

    if (!selected) {
      throw new Error(`Could not create preview for group_${groupIndex + 1}.`);
    }

    selected.querySelectorAll(DRAWABLE_SELECTOR).forEach(shape => {
      shape.style.setProperty("display", "inline", "important");
    });

    [...selected.children].forEach(child => {
      if (child.matches(DRAWABLE_SELECTOR)) {
        child.style.setProperty("display", "inline", "important");
      }
    });

    const padding = 5;

    preview.setAttribute(
      "viewBox",
      `${geometry.x - padding} ${geometry.y - padding} ${geometry.width + padding * 2} ${geometry.height + padding * 2}`
    );

    preview.setAttribute("preserveAspectRatio", "xMidYMid meet");

    return preview;
  }

  async function buildContactSheet(svg, groups, metadata) {
    const columns = 6;
    const cardWidth = 220;
    const cardHeight = 155;
    const padding = 16;

    const rows = Math.ceil(groups.length / columns);
    const canvas = document.createElement("canvas");

    canvas.width = columns * cardWidth + padding * 2;
    canvas.height = rows * cardHeight + padding * 2;

    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Could not create contact-sheet canvas.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < groups.length; i++) {
      const x = padding + (i % columns) * cardWidth;
      const y = padding + Math.floor(i / columns) * cardHeight;

      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#cccccc";
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, cardWidth - 8, cardHeight - 8);
      ctx.strokeRect(x, y, cardWidth - 8, cardHeight - 8);

      ctx.fillStyle = "#222222";
      ctx.font = "bold 13px Arial";
      ctx.fillText(`Group ${i + 1}`, x + 10, y + 19);

      const preview = makeGroupPreview(svg, i, metadata[i]);
      preview.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      preview.setAttribute("width", "200");
      preview.setAttribute("height", "120");

      const blob = new Blob(
        [new XMLSerializer().serializeToString(preview)],
        { type: "image/svg+xml;charset=utf-8" }
      );

      const url = URL.createObjectURL(blob);

      try {
        const image = new Image();

        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = url;
        });

        ctx.drawImage(image, x + 8, y + 25, 200, 120);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    return canvas;
  }

  function svgToJPEG(svg) {
    const clone = svg.cloneNode(true);
    const viewBox = clone.viewBox.baseVal;

    const scale = Math.min(
      1,
      512 / Math.max(viewBox.width, viewBox.height)
    );

    const width = Math.max(1, Math.round(viewBox.width * scale));
    const height = Math.max(1, Math.round(viewBox.height * scale));

    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", width);
    clone.setAttribute("height", height);

    const blob = new Blob(
      [new XMLSerializer().serializeToString(clone)],
      { type: "image/svg+xml;charset=utf-8" }
    );

    return imageBlobToJPEG(blob, width, height, 0.82);
  }

  async function imageBlobToJPEG(blob, width, height, quality) {
    const url = URL.createObjectURL(blob);

    try {
      const image = new Image();

      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);

      return canvas.toDataURL("image/jpeg", quality);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function canvasToJPEG(canvas, maxDimension = 384, quality = 0.70) {
    const scale = Math.min(
      1,
      maxDimension / Math.max(canvas.width, canvas.height)
    );

    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));

    const resized = document.createElement("canvas");
    resized.width = width;
    resized.height = height;

    const ctx = resized.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0, width, height);

    return resized.toDataURL("image/jpeg", quality);
  }

  async function postJSON(path, payload, signal) {
    const token = localStorage.getItem("token");

    if (!token) {
      throw new Error("You are not logged in. Please log in first.");
    }

    const response = await fetch(`${API_URL}${path}`, {
      signal,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.detail || `Request failed: HTTP ${response.status}`);
    }

    return result;
  }

  function showHighlightedGroups(svg, groupRefs) {
    svg.querySelectorAll(DRAWABLE_SELECTOR).forEach(shape => {
      shape.style.setProperty("display", "none", "important");
    });

    const allGroups = [...svg.querySelectorAll("g")];

    groupRefs.forEach(ref => {
      const match = /^group_(\d+)$/.exec(ref);
      if (!match) return;

      const selected = allGroups[Number(match[1]) - 1];
      if (!selected) return;

      selected.querySelectorAll(DRAWABLE_SELECTOR).forEach(shape => {
        shape.style.setProperty("display", "inline", "important");
      });

      [...selected.children].forEach(child => {
        if (child.matches(DRAWABLE_SELECTOR)) {
          child.style.setProperty("display", "inline", "important");
        }
      });
    });
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  let highlightedStyles = [];
  let handHighlightAnimations = [];
  function showHighlightedElements(svg, elementRefs) {
    const refs = new Set(elementRefs || []);
    for (const el of svg.querySelectorAll('[data-emotutor-element-ref]')) {
      if (!refs.has(el.getAttribute('data-emotutor-element-ref')) ||
          !el.matches('path,rect,circle,ellipse,polygon,polyline,line,use')) continue;
      const computed = getComputedStyle(el);
      if (computed.display === 'none' || computed.visibility === 'hidden') continue;
      highlightedStyles.push([el, el.getAttribute('style')]);
      el.style.setProperty('stroke', '#7c3aed', 'important');
      el.style.setProperty('stroke-width', '2.5px', 'important');
      el.style.setProperty('stroke-opacity', '1', 'important');
      el.style.setProperty('paint-order', 'stroke fill markers', 'important');
      el.style.setProperty('filter', 'drop-shadow(0 0 0.7px #ffffff)', 'important');
      el.style.setProperty('vector-effect', 'non-scaling-stroke', 'important');
    }
  }

  function showHighlightedRegions(svg, regions) {
    if (!Array.isArray(regions) || !regions.length) return;

    const viewBox = svg.viewBox.baseVal;

    if (
      !viewBox ||
      !viewBox.width ||
      !viewBox.height
    ) {
      console.warn("Cannot highlight regions: SVG viewBox is missing.");
      return;
    }

    const overlay = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "g"
    );

    overlay.classList.add("svg-region-highlights");
    overlay.setAttribute("pointer-events", "none");

    regions.forEach(region => {
      if (!region || typeof region !== "object") return;

      const { x, y, width, height } = region;

      if (
        ![x, y, width, height].every(Number.isFinite) ||
        x < 0 || y < 0 ||
        width <= 0 || height <= 0 ||
        x + width > 1.000001 ||
        y + height > 1.000001
      ) {
        console.warn("Ignoring invalid highlight region:", region);
        return;
      }

      const rect = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "rect"
      );

      rect.setAttribute("x", viewBox.x + x * viewBox.width);
      rect.setAttribute("y", viewBox.y + y * viewBox.height);
      rect.setAttribute("width", width * viewBox.width);
      rect.setAttribute("height", height * viewBox.height);

      rect.setAttribute("fill", "#facc15");
      rect.setAttribute("fill-opacity", "0.16");
      rect.setAttribute("stroke", "#eab308");
      rect.setAttribute("stroke-width", String(
        Math.max(viewBox.width, viewBox.height) * 0.004
      ));

      rect.setAttribute("rx", String(
        Math.max(viewBox.width, viewBox.height) * 0.008
      ));

      overlay.appendChild(rect);
    });

    svg.appendChild(overlay);
  }


  function restoreSVG(svg) {
    handHighlightAnimations.forEach(a=>a.cancel()); handHighlightAnimations=[];
    window.EmoTutorHand?.reset();
    for (const [el, style] of highlightedStyles) {
      if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style);
    }
    highlightedStyles = [];
    svg.querySelectorAll(".svg-region-highlights,.emotutor-step-marks").forEach(overlay => overlay.remove());
  }

    // Doodle layer: hand-drawn box, label and arrow for the current step.
  function annotateStep(svg, step) {
    if (!window.EmoDoodle) return;

    const stageWrap = svg.parentElement;
    const vb = svg.viewBox.baseVal;
    if (!stageWrap || !vb || !vb.width || !vb.height) return;

    // Same viewBox as the SVG, so region fractions map exactly.
    EmoDoodle.init(stageWrap, { viewBox: [vb.x, vb.y, vb.width, vb.height] });

    const region = (step.regions || []).find(r =>
      r && [r.x, r.y, r.width, r.height].every(Number.isFinite)
    );
    if (!region) return;

    // Engine sizes are tuned for a 1000-unit-wide board; scale to this SVG.
    const k = Math.max(vb.width, vb.height) / 1000;
    const pad = 6 * k;

    const x = vb.x + region.x * vb.width - pad;
    const y = vb.y + region.y * vb.height - pad;
    const w = region.width * vb.width + pad * 2;
    const h = region.height * vb.height + pad * 2;

    const name = (step.component_names || []).join(" + ").slice(0, 40);
    const fontSize = 20 * k;
    const labelWidth = name.length * fontSize * 0.5;
    const color = "#e11d48";

    // Label above the region if there is room, otherwise below.
    const above = y - vb.y > 70 * k;
    const cx = x + w / 2;
    const labelX = Math.min(
      Math.max(cx - labelWidth / 2, vb.x + 4 * k),
      vb.x + vb.width - labelWidth - 4 * k
    );
    const labelY = above ? y - 62 * k : y + h + 40 * k;
    const arrowFrom = above ? labelY + fontSize + 6 * k : labelY - 6 * k;
    const arrowTo = above ? y - 4 * k : y + h + 4 * k;

    EmoDoodle.box("note_box", x, y, w, h, { color, width: 3 * k });
    EmoDoodle.reveal("note_box", 0.6);

    if (name) {
      EmoDoodle.label("note_label", labelX, labelY, name, {
        color, fontSize, bold: true
      });
      EmoDoodle.reveal("note_label", 0.4);

      EmoDoodle.arrow("note_arrow", cx, arrowFrom, cx, arrowTo, {
        color, width: 3 * k, headLength: 13 * k
      });
      EmoDoodle.reveal("note_arrow", 0.6);
    }
  }

    // ---------- Plan-driven doodle annotations ----------
  const LABEL_COLOR = "#1d4ed8";
  const MARK_COLOR = "#e11d48";
  let annotationTimers = [];

  function clearAnnotationTimers() {
    annotationTimers.forEach(clearTimeout);
    annotationTimers = [];
    handHighlightAnimations.forEach(a=>a.cancel()); handHighlightAnimations=[];
    window.EmoTutorHand?.reset();
  }

  // Rough narration length until the real audio duration is available.
  function estimateNarrationMs(text) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
    return Math.max(3000, (words / 2.6) * 1000);
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // A component's box = union of its measured elements (viewBox units).
  function componentBox(componentId) {
    const component = (lesson.plan.components || []).find(
      c => c.component_id === componentId
    );
    if (!component) return null;

    const refs = new Set(component.element_refs || []);
    const parts = lessonElements.filter(e => refs.has(e.element_ref) && e.type !== "text");
    if (!parts.length) return null;

    const x1 = Math.min(...parts.map(p => p.x));
    const y1 = Math.min(...parts.map(p => p.y));
    const x2 = Math.max(...parts.map(p => p.x + p.width));
    const y2 = Math.max(...parts.map(p => p.y + p.height));
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  // Point where a ray from the box centre toward `toward` leaves the box.
  function edgePoint(box, toward, gap) {
    const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const dx = toward.x - c.x;
    const dy = toward.y - c.y;
    if (!dx && !dy) return c;
    const t = Math.min(
      (box.w / 2 + gap) / (Math.abs(dx) || 1e-9),
      (box.h / 2 + gap) / (Math.abs(dy) || 1e-9)
    );
    return { x: c.x + dx * t, y: c.y + dy * t };
  }

  function drawMark(svg, mark, id, instant) {
    const vb = svg.viewBox.baseVal;
    const k = Math.max(vb.width, vb.height) / 1000;
    const layer = svg.querySelector('.emotutor-step-marks');
    if (!layer) return;
    const make = (tag, attrs) => {
      const el = document.createElementNS(SVG_NS, tag);
      Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
      layer.appendChild(el); return el;
    };
    const overlap = (a,b) => a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y;
    const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g,'');
    if (mark.type === 'label') {
      const box = componentBox(mark.component_id);
      const component = lesson.plan.components.find(c => c.component_id === mark.component_id);
      if (!box || !component) return;
      const text = component.name;
      if (!text || lessonElements.some(e => e.type === 'text' && norm(e.text) === norm(text))) return;
      const size = 24*k, gap = 12*k;
      const label = make('text', {'font-size':size, 'font-weight':'700', fill:LABEL_COLOR, 'paint-order':'stroke', stroke:'white', 'stroke-width':3*k});
      label.textContent = text;
      const w = label.getComputedTextLength(), h = size*1.25;
      const cx=box.x+box.w/2, cy=box.y+box.h/2;
      const occupied = lessonElements.filter(e=>e.type === 'text').map(e=>({x:e.x,y:e.y,w:e.width,h:e.height}));
      const geometry = lessonElements.filter(e=>e.type !== 'text' && e.width>0 && e.height>0).map(e=>({x:e.x,y:e.y,w:e.width,h:e.height}));
      for (const other of layer.querySelectorAll('text')) if(other!==label) {const b=other.getBBox();occupied.push({x:b.x,y:b.y,w:b.width,h:b.height});}
      const candidates=[];
      for (const offset of [0,-1,1,-2,2,-3,3]) {
        for (const distance of [gap,3*gap,6*gap]) {
          candidates.push({x:box.x+box.w+distance,y:cy-h/2+offset*h}, {x:box.x-w-distance,y:cy-h/2+offset*h}, {x:cx-w/2+offset*w/2,y:box.y-h-distance}, {x:cx-w/2+offset*w/2,y:box.y+box.h+distance});
        }
      }
      const valid=candidates.filter(p=>p.x>=vb.x && p.y>=vb.y && p.x+w<=vb.x+vb.width && p.y+h<=vb.y+vb.height && !occupied.some(b=>overlap({...p,w,h},b)) && !overlap({...p,w,h},box));
      const score=p=>geometry.reduce((n,b)=>n+(overlap({...p,w,h},b)?1:0),0)*10000+Math.hypot(p.x+w/2-cx,p.y+h/2-cy)/k;
      valid.sort((a,b)=>score(a)-score(b));
      const pos=valid[0];
      if (!pos) {label.remove();console.warn('No safe label position:',text);return;}
      label.setAttribute('x',pos.x); label.setAttribute('y',pos.y+size);
      const labelBox={...pos,w,h};
      const target=edgePoint(box,{x:pos.x+w/2,y:pos.y+h/2},0);
      const start=edgePoint(labelBox,target,0);
      const leader=make('path',{d:`M ${start.x} ${start.y} L ${target.x} ${target.y}`,fill:'none',stroke:LABEL_COLOR,'stroke-width':'1.3','vector-effect':'non-scaling-stroke','stroke-linecap':'round'});
      layer.insertBefore(leader,label);
      if(!instant && window.EmoTutorHand?.visible(leader)) {
        try {
          const len=leader.getTotalLength();
          if(len>0) window.EmoTutorHand.track(leader,leader.animate([{strokeDasharray:`${len} ${len}`,strokeDashoffset:len},{strokeDasharray:`${len} ${len}`,strokeDashoffset:0}],{duration:280}));
          window.EmoTutorHand.track(label,label.animate([{opacity:0},{opacity:1}],{duration:350,delay:280,fill:'backwards'}),'text');
        } catch (_) {}
      }
      return;
    }
    // Shape outlines already identify static structures; no oversized circles.
    if (mark.type !== 'arrow') return;
    const a=componentBox(mark.from_component_id), b=componentBox(mark.to_component_id);
    if (!a || !b) return;
    const ac={x:a.x+a.w/2,y:a.y+a.h/2}, bc={x:b.x+b.w/2,y:b.y+b.h/2};
    // For overlapping bounds, use distinct component centres only when neither
    // centre lies inside the other component's bounds. Never guess a flow path.
    const inside=(p,r)=>p.x>=r.x && p.x<=r.x+r.w && p.y>=r.y && p.y<=r.y+r.h;
    if (overlap(a,b) && (inside(ac,b) || inside(bc,a))) return;
    const start=overlap(a,b)?ac:edgePoint(a,bc,0), end=overlap(a,b)?bc:edgePoint(b,ac,0);
    const dx=end.x-start.x, dy=end.y-start.y, length=Math.hypot(dx,dy);
    if(length<15*k || dx*(bc.x-ac.x)+dy*(bc.y-ac.y)<=0) return;
    const head=Math.min(15*k,length*.35), ux=dx/length, uy=dy/length;
    const line=make('path',{d:`M ${start.x} ${start.y} L ${end.x} ${end.y}`,fill:'none',stroke:MARK_COLOR,'stroke-width':4,'vector-effect':'non-scaling-stroke',style:'filter:drop-shadow(0 0 2px white)','stroke-linecap':'round'});
    const tip=make('path',{d:`M ${end.x-ux*head-uy*head*.5} ${end.y-uy*head+ux*head*.5} L ${end.x} ${end.y} L ${end.x-ux*head+uy*head*.5} ${end.y-uy*head-ux*head*.5}`,fill:'none',stroke:MARK_COLOR,'stroke-width':4,'vector-effect':'non-scaling-stroke',style:'filter:drop-shadow(0 0 2px white)','stroke-linejoin':'round'});
    if(!instant && !matchMedia('(prefers-reduced-motion: reduce)').matches && line.animate) {
      const drawing = line.animate([{strokeDasharray:`${length} ${length}`,strokeDashoffset:length},{strokeDasharray:`${length} ${length}`,strokeDashoffset:0}],{duration:450});
      window.EmoTutorHand?.track(line,drawing);
      tip.animate([{opacity:0},{opacity:0},{opacity:1}],{duration:450});
    }
  }

  function safeDraw(svg, mark, id, instant) {
    try {
      drawMark(svg, mark, id, instant);
    } catch (error) {
      console.warn("Annotation skipped:", mark, error);
    }
  }

  
function playStepAnnotations(svg, step) {
    clearAnnotationTimers();
    if (!lesson) return;
    const layer = document.createElementNS(SVG_NS,'g');
    layer.classList.add('emotutor-step-marks');
    layer.setAttribute('pointer-events','none');
    svg.appendChild(layer);
    const total = estimateNarrationMs(step.explanation);
    const marks = [...(step.annotations || [])];
    // Supply static labels for verified step components if the plan omitted them.
    for (const component_id of (step.component_ids || [])) {
      if (!marks.some(m=>m.type==='label' && m.component_id===component_id))
        marks.push({type:'label',component_id,at:0});
    }
    marks.forEach((mark,i) => {
      annotationTimers.push(setTimeout(()=>safeDraw(svg,mark,`s${currentStep}_${i}`,false),clamp(Number(mark.at)||0,0,0.65)*total));
    });
}

 function renderStep() {
    if (!lesson) return;

    const steps = lesson.plan.steps;
    const step = steps[currentStep];
    const svg = document.querySelector("#whiteboard-results svg.svg-lesson-diagram");

    // Restore original styling before highlighting the current step only.
    if (!svg) return;
    restoreSVG(svg);

showHighlightedElements(svg, step.element_refs);
playStepAnnotations(svg, step);
// Trace a bounded selection of actual highlighted outlines; keep original fills.
if(window.EmoTutorHand?.visible(svg)) {
  try {
    const paths=highlightedStyles.map(([el])=>el).filter(el=>typeof el.getTotalLength==='function' && getComputedStyle(el).strokeDasharray==='none' && el.getTotalLength()>0).slice(0,3);
    paths.forEach((el,i)=>{
      const len=el.getTotalLength();
      const anim=el.animate([{strokeDasharray:`${len} ${len}`,strokeDashoffset:len},{strokeDasharray:`${len} ${len}`,strokeDashoffset:0}],{duration:300,delay:i*300,fill:'backwards'});
      handHighlightAnimations.push(anim);window.EmoTutorHand.track(el,anim);
    });
  }catch(_){}
}



    getElement("svg-step-number").textContent =
        `Step ${currentStep + 1} of ${steps.length}`;

    getElement("svg-step-title").textContent =
        (step.component_names || []).join(" + ") ||
        "Diagram explanation";

    getElement("svg-step-focus").textContent =
        step.focus || step.teaching_focus || "";

    getElement("svg-step-explanation").textContent =
        step.explanation || "";

    getElement("svg-step-prev").disabled = currentStep === 0;
    getElement("svg-step-next").disabled =
        currentStep >= steps.length - 1;

    getElement("svg-step-counter").textContent =
        `${currentStep + 1} / ${steps.length}`;
}

  
function renderLesson(svg, plan, source = remoteSource || SVG_DIAGRAMS[selectedDiagram]) {
    const container = getElement("whiteboard-results");
    container.replaceChildren();

    const wrapper = create("section", "svg-lesson");
    const diagramPanel = create("div", "svg-lesson-diagram-panel");

    const heading = create(
        "h3",
        "svg-lesson-heading",
        source.title
    );

    // Preserve source root ID for internal SVG references and styles.
    svg.classList.add("svg-lesson-diagram");
    // Wrapper so the doodle layer can sit exactly on top of the SVG.
    const stageWrap = create("div", "svg-lesson-stage");
    stageWrap.style.position = "relative";
    stageWrap.style.width = "100%";
    svg.style.width = "100%";
    svg.style.height = "auto";
    svg.style.maxHeight = "min(62vh, 680px)";
    svg.style.display = "block";
    stageWrap.appendChild(svg);
    diagramPanel.append(heading, stageWrap);
        const credit = source.credit;
    if (credit) {
      const line = create("p", "svg-credit");
      line.style.cssText = "font-size:12px;opacity:.7;margin:6px 0 0;";
      line.append(
        `Diagram: ${source.title} · ${credit.artist || "Wikimedia Commons"} · ${credit.license || ""} · `
      );
      if (/^https:\/\/commons\.wikimedia\.org\//.test(credit.source_url || "")) {
        const link = create("a", "", "source");
        link.href = credit.source_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        line.append(link);
      }
      diagramPanel.append(line);
    }
    const explanation = create("section", "svg-lesson-explanation");

    const number = create("p", "svg-step-number");
    number.id = "svg-step-number";

    const title = create("h3");
    title.id = "svg-step-title";

    const focus = create("p", "svg-step-focus");
    focus.id = "svg-step-focus";

    const text = create("p", "svg-step-text");
    text.id = "svg-step-explanation";

    explanation.append(number, title, focus, text);

    // Dedicated audio button: the shared TTS function updates this,
    // while the visible narration button keeps its own labels.
    const audioButton = create("button");
    audioButton.type = "button";
    audioButton.hidden = true;

    const narrationButton = create(
        "button",
        "svg-narration-button",
        "▶ Start narration"
    );
    narrationButton.type = "button";

    let narrationActive = false;
    let narrationPaused = false;
    let narrationRunId = 0;
    let stepController = null;

    function stopNarration() {
        window.EmoTutorHand?.pause();
        narrationRunId++;
        stepController?.abort();
        narrationActive = false;
        narrationPaused = false;

        if (window.EmoTutorVoice) {
            window.EmoTutorVoice.stop(audioButton);
        }

        narrationButton.textContent = "▶ Start narration";
    }

    let completed = false;
    visualPlayback = {open: () => { if (!completed && !narrationActive) { narrationActive = true; window.EmoTutorHand?.resume(); renderStep(); playCurrentStep(++narrationRunId); } }, stop: () => { stopNarration(); clearAnnotationTimers(); }};
    cancelNarration = stopNarration;

    async function playCurrentStep(runId) {
        if (!narrationActive || runId !== narrationRunId) return;
        window.EmoTutorHand?.resume();
        const step = plan.steps[currentStep];
        const controller = new AbortController();
        stepController = controller;
        narrationButton.textContent = "Ⅱ Pause lesson";
        const wait = () => new Promise(resolve => {
            if (controller.signal.aborted) return resolve();
            const finish = () => { clearTimeout(timer); controller.signal.removeEventListener("abort", finish); resolve(); };
            const timer = setTimeout(finish, estimateNarrationMs(step.explanation));
            controller.signal.addEventListener("abort", finish, {once:true});
        });
        try {
            if (window.EmoTutorVoice?.teach) {
                await window.EmoTutorVoice.teach(step.explanation, audioButton, controller.signal);
            } else await wait();
        } catch (error) {
            console.warn("Narration fallback:", error);
            await wait();
        }
        if (controller.signal.aborted || !narrationActive || runId !== narrationRunId) return;
        if (currentStep < plan.steps.length - 1) {
            currentStep++;
            renderStep();
            void playCurrentStep(runId);
        } else {
            completed = true;
            narrationActive = false;
            narrationButton.textContent = "↻ Replay lesson";
        }
    }

    narrationButton.addEventListener("click", () => {
        if (narrationActive) { stopNarration(); clearAnnotationTimers(); narrationButton.textContent = '▶ Resume lesson'; return; }
        if (completed) { currentStep = 0; completed = false; }
        narrationActive = true; window.EmoTutorHand?.resume(); renderStep(); playCurrentStep(++narrationRunId);
    });

    const controls = create("div", "svg-step-controls");

    const previous = create("button", "", "← Previous");
    previous.type = "button";
    previous.id = "svg-step-prev";
    previous.addEventListener("click", () => {
        if (currentStep > 0) {
            stopNarration();
            currentStep--;
            completed = false; narrationActive = true; window.EmoTutorHand?.resume(); renderStep(); playCurrentStep(++narrationRunId);
        }
    });

    const counter = create("span");
    counter.id = "svg-step-counter";

    const next = create("button", "", "Next →");
    next.type = "button";
    next.id = "svg-step-next";
    next.addEventListener("click", () => {
        if (currentStep < plan.steps.length - 1) {
            stopNarration();
            currentStep++;
            completed = false; narrationActive = true; window.EmoTutorHand?.resume(); renderStep(); playCurrentStep(++narrationRunId);
        }
    });

    controls.append(previous, counter, next);

    const completeButton = create(
        "button",
        "svg-complete-button",
        "View Complete Explanation"
    );
    completeButton.type = "button";

    const completePanel = create("section", "svg-complete-explanation");
    completePanel.hidden = true;

    const completeHeading = create("h3", "", "Complete Explanation");
    const completeList = create("ol");

    plan.steps.forEach((step) => {
        const item = create("li");
        const itemTitle = create(
            "h4",
            "",
            (step.component_names || []).join(" + ") ||
                "Diagram explanation"
        );
        const itemFocus = create(
            "p",
            "",
            step.focus || step.teaching_focus || ""
        );
        const itemText = create(
            "p",
            "",
            step.explanation || ""
        );

        item.append(itemTitle, itemFocus, itemText);
        completeList.appendChild(item);
    });

    completePanel.append(completeHeading, completeList);

    completeButton.addEventListener("click", () => {
        completePanel.hidden = !completePanel.hidden;

        completeButton.textContent = completePanel.hidden
            ? "View Complete Explanation"
            : "Hide Complete Explanation";
    });

    wrapper.append(
        diagramPanel,
        explanation,
        narrationButton,
        controls,
        completeButton,
        completePanel,
        audioButton
    );

    container.appendChild(wrapper);

    assignSVGElementRefs(svg);

   

    // Assign the same element references to the displayed SVG.
    

    lesson = { svg, plan };
    currentStep = 0;
    renderStep();
    clearAnnotationTimers();
}


  async function startDemo(options = {}) {
    const source = options.source || SVG_DIAGRAMS[selectedDiagram];
    const signal = options.signal;
    const current = () => !signal?.aborted;
    const requestSignal = ms => signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
    const check = () => { if (!current()) throw new Error("Visual request superseded"); };
    const container = getElement("whiteboard-results");
    if (!container || !source || !current()) return false;
    try {
      setStatus("Loading original SVG...", "preparing");
      const svg = await loadSVG(source, requestSignal(15000));
      check();
      const stage = create("div", "svg-measurement-stage");
      stage.setAttribute("aria-hidden", "true");
      stage.appendChild(svg);
      document.body.appendChild(stage);
      try {
      svg.style.cssText += ";width:100%;height:auto;display:block";
      await new Promise(resolve => requestAnimationFrame(resolve));
      check();
      const {groups, metadata} = measureGroups(svg);
      const elements = measureSVGElements(svg);
      if (!elements.length || elements.length > 1000 || groups.length > 100) throw new Error("Unsupported SVG complexity");
      const diagramImage = await svgToJPEG(svg);
      check();
      // Use the original diagram and measured metadata; avoid expensive group rasterization.
      const aiGroups = metadata;
      setStatus("Identifying scientific components...", "preparing");
      const analysisResult = await postJSON("/visuals/analyze-svg", {diagram_image: diagramImage, groups: aiGroups, elements}, requestSignal(30000));
      check();
      const analysis = analysisResult.analysis;
      if (!analysis?.components?.length) throw new Error("No scientific components identified");
      analysis.components = analysis.components.filter(c => !/^Diagram region \d+$/i.test(c.name) && c.element_refs?.length);
      if (!analysis.components.length) throw new Error("No scientifically identified components");
      setStatus("Generating the teaching sequence...", "preparing");
      const result = await postJSON("/visuals/svg-explanation-plan", {analysis, groups: aiGroups, elements}, requestSignal(30000));
      check();
      if (!result.plan?.steps?.length) throw new Error("Empty teaching sequence");
      lessonElements = elements;
      renderLesson(svg, result.plan, source);
      setStatus("SVG lesson ready · " + source.title, "ready");
      return true;
      } finally { stage.remove(); }
    } catch (error) {
      if (current()) {
        console.warn("SVG lesson failed", error);
        cancel();
        setStatus("SVG unavailable; trying another visual strategy...", "preparing");
      }
      return false;
    }
  }

  let manifestPromise;
  function initialize() {
    return manifestPromise ||= loadManifest().catch(error => {
      console.error("SVG manifest failed to load:", error);
    });
  }
  let cancelNarration = null;
  function cancel() {
    clearAnnotationTimers();
    cancelNarration?.();
    cancelNarration = null;
    lesson = null;
  }

        window.EmoTutorSVG = {
    startDemo,
    cancel,
    ready: initialize,

        // id -> description map, sent to the backend visual router.
    getCatalog() {
      return Object.fromEntries(
        Object.entries(SVG_DIAGRAMS).map(([id, diagram]) => [
          id,
          diagram.description || diagram.title
        ])
      );
    },
    // Start a lesson from a diagram retrieved by the backend.
    async startRemote(source, options = {}) {
      return startDemo({...options, source});
    },
    async startDiagram(diagramId, options = {}) {
      if (!SVG_DIAGRAMS[diagramId]) throw new Error(`Unknown SVG diagram: ${diagramId}`);
      selectedDiagram = diagramId;
      const selector = getElement("svg-diagram-selector");
      if (selector) selector.value = diagramId;
      return startDemo({...options, source: SVG_DIAGRAMS[diagramId]});
    },

    async inspectSelectedDiagram() {
      const svg = await loadSVG();

      const stage = create("div", "svg-measurement-stage");
      stage.appendChild(svg);
      document.body.appendChild(stage);

      try {
        await new Promise(resolve => requestAnimationFrame(resolve));

        return measureSVGElements(svg);
      } finally {
        stage.remove();
      }
    }
  };

  document.addEventListener("DOMContentLoaded", initialize);
})();
