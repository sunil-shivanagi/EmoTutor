// 🎨 Reusable inline icons (replace emoji for a cleaner, professional look)
const ICON_SPEAKER = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>`;
const ICON_PAUSE   = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
const ICON_PLAY     = `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;
const ICON_COPY     = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;
const ICON_CHECK    = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
const ICON_THUMBS_UP   = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path></svg>`;
const ICON_THUMBS_DOWN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"></path></svg>`;
let currentCard = 0;
let showingAnswer = false;
let currentPdfId = null;
let currentLearningTopic = null;

// Educational whiteboard state. Visual search is deliberately non-blocking:
// a media-search failure must never make the existing chat fail.
let whiteboardItems = [];
let whiteboardIndex = 0;
let whiteboardSearchController = null;
let visualEpoch = 0;
let visualRetry = null;
let visualPlayback = null;
function resetVisualLesson() {
    visualPlayback?.stop();
    visualPlayback = null;
    visualEpoch++;
    whiteboardSearchController?.abort();
    whiteboardSearchController = null;
    window.EmoTutorSVG?.cancel?.();
    closeWhiteboard();
    visualRetry = null;
    clearWhiteboard();
}

function escapeWhiteboardHTML(value) {
    return String(value ?? "").replace(/[&<>\"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
}

function clearWhiteboard() {
    whiteboardItems = [];
    whiteboardIndex = 0;
    const results = document.getElementById("whiteboard-results");
    if (results) results.innerHTML = '<div class="whiteboard-empty"><span>🎓</span><strong>Your visual learning space</strong><p>Ask a question to prepare a visual lesson.</p></div>';
    setWhiteboardStatus("No diagram prepared yet.", "idle");
    updateWhiteboardControls();
}

function setWhiteboardStatus(message, state = null) {
    const status = document.getElementById("whiteboard-status");
    const statusBar = document.getElementById("visual-status-bar");
    const openButton = document.getElementById("open-whiteboard");

    if (status) {
        status.textContent = message;
    }

    if (!statusBar) return;

    // Determine the visual status if a state wasn't supplied.
    if (!state) {
        if (/ready|completed|curated animated lesson/i.test(message)) {
            state = "ready";
        } else if (/unavailable|could not|failed|error/i.test(message)) {
            state = "error";
        } else if (/choose|no diagram prepared/i.test(message)) {
            state = "idle";
        } else {
            state = "preparing";
        }
    }

    statusBar.dataset.state = state;
    const retry = document.getElementById("retry-visual");
    if (retry) retry.hidden = state !== "error" || !visualRetry;

    // The open button appears only after a lesson is successfully prepared.
    if (openButton) {
        openButton.hidden = state !== "ready";
    }
}

function updateWhiteboardControls() {
    const prev = document.getElementById("whiteboard-prev");
    const next = document.getElementById("whiteboard-next");
    const counter = document.getElementById("whiteboard-counter");
    if (prev) prev.disabled = whiteboardItems.length < 2 || whiteboardIndex <= 0;
    if (next) next.disabled = whiteboardItems.length < 2 || whiteboardIndex >= whiteboardItems.length - 1;
    if (counter) counter.textContent = whiteboardItems.length ? `${whiteboardIndex + 1} / ${whiteboardItems.length}` : "0 / 0";
}

function openWhiteboard() {
    const panel = document.getElementById('whiteboard-panel');

    if (!panel) {
        console.error('Whiteboard panel not found');
        return;
    }

    if (document.getElementById("visual-status-bar")?.dataset.state !== "ready") return;
    panel.inert = false;
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    document.getElementById('close-whiteboard')?.focus();
    stopAudioPlayback();
    window.EmoTutorHand?.resume();
    visualPlayback?.open();
}
function closeWhiteboard() {
    const panel = document.getElementById('whiteboard-panel');

    if (!panel) return;

    if (panel.contains(document.activeElement)) {
        const opener = document.getElementById('open-whiteboard');
        (opener && !opener.hidden ? opener : document.getElementById('user-input'))?.focus();
    }
    visualPlayback?.stop();
    window.EmoTutorHand?.pause();
    panel.inert = true;
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
}

function renderWhiteboardItem() {
    const container = document.getElementById("whiteboard-results");
    if (!container) return;
    const item = whiteboardItems[whiteboardIndex];
    if (!item) {
        container.innerHTML = '<div class="whiteboard-empty"><span>🔎</span><strong>No matching visuals yet</strong><p>Try asking with a more specific topic or concept.</p></div>';
        updateWhiteboardControls();
        return;
    }
    const title = escapeWhiteboardHTML(item.title || "Educational resource");
    const description = escapeWhiteboardHTML(item.description || "");
    const artist = escapeWhiteboardHTML(item.artist || "");
    const license = escapeWhiteboardHTML(item.license || "License information not provided");
    const mediaURL = /^https?:\/\//i.test(item.url || "") ? item.url : "";
    const thumbnailURL = /^https?:\/\//i.test(item.thumbnail_url || "") ? item.thumbnail_url : mediaURL;
    const sourceURL = /^https?:\/\//i.test(item.source_url || "") ? item.source_url : "https://commons.wikimedia.org/";
    let media = "";
    if (item.media_type === "video" && mediaURL) {
        media = `<video class="whiteboard-video" controls preload="metadata" src="${escapeWhiteboardHTML(mediaURL)}">Your browser cannot play this video format. <a href="${escapeWhiteboardHTML(sourceURL)}" target="_blank" rel="noopener">Open source</a>.</video>`;
    } else if (thumbnailURL) {
        media = `<a href="${escapeWhiteboardHTML(sourceURL)}" target="_blank" rel="noopener"><img class="whiteboard-media" src="${escapeWhiteboardHTML(thumbnailURL)}" alt="${title}" loading="lazy"></a>`;
    }
    container.innerHTML = `<article class="whiteboard-card">${media}<div class="whiteboard-card-body"><h3 class="whiteboard-card-title">${title}</h3>${description ? `<p class="whiteboard-meta">${description}</p>` : ""}${artist ? `<p class="whiteboard-meta">Creator: ${artist}</p>` : ""}<p class="whiteboard-meta">License: ${license}</p><a class="whiteboard-source" href="${escapeWhiteboardHTML(sourceURL)}" target="_blank" rel="noopener">View original source ↗</a></div></article>`;
    setWhiteboardStatus(`Results for “${whiteboardCurrentQuery}”`);
    updateWhiteboardControls();
}

let whiteboardCurrentQuery = "";
// Class 10 Science scribe MVP: a curated, deterministic sequence of SVG paths.
// The narration is intentionally segmented so each concept is drawn as it is explained.
const SCRIBE_LESSONS = {
  "reflex arc": {
    title: "Reflex Arc", kicker: "CLASS 10 · BIOLOGY", total: 5,
    steps: [
      { text: "A reflex action is a quick, automatic response to a stimulus, such as touching something hot.", draw: ["stimulus", "hand"] },
      { text: "Receptors in the skin detect the heat and send an impulse along a sensory neuron.", draw: ["receptor", "sensory"] },
      { text: "The sensory neuron carries the impulse to the spinal cord, where the signal is relayed.", draw: ["spinal", "relay"] },
      { text: "A motor neuron carries the instruction back to the arm muscles.", draw: ["motor"] },
      { text: "The muscles contract and the hand pulls away. This pathway is called a reflex arc.", draw: ["response", "labels"] }
    ]
  },
  "photosynthesis": {
    title: "Photosynthesis", kicker: "CLASS 10 · BIOLOGY", total: 5,
    steps: [
      { text: "Photosynthesis is the process by which green plants use sunlight to prepare food.", draw: ["sun", "plant"] },
      { text: "Chlorophyll in the leaves captures energy from sunlight.", draw: ["chlorophyll"] },
      { text: "The roots absorb water from the soil, and water travels up the stem to the leaves.", draw: ["soil", "water"] },
      { text: "Carbon dioxide enters the leaf from the air. Using light energy, the plant converts water and carbon dioxide into glucose.", draw: ["co2", "glucose"] },
      { text: "Oxygen is released into the air. In short: carbon dioxide plus water, with light and chlorophyll, produces glucose and oxygen.", draw: ["oxygen", "equation"] }
    ]
  }
};

let scribeRunId = 0;
let scribePaused = false;
let scribeStep = 0;
let currentScribeLesson = "reflex arc";

function scribeMarkup(lessonKey) {
  const lesson = SCRIBE_LESSONS[lessonKey];
  const svg = lessonKey === "photosynthesis" ? `
    <svg id="scribe-svg" viewBox="0 0 640 390" role="img" aria-label="Photosynthesis diagram drawn progressively">
      <defs><marker id="scribe-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#2764d8"/></marker></defs>
      <g class="scribe-group" data-scribe="sun"><circle class="scribe-path gold" cx="82" cy="62" r="28"/><path class="scribe-path gold" d="M82 19v-9 M82 105v9 M39 62h-9 M125 62h9 M52 32l-7 -7 M112 92l7 7 M112 32l7 -7 M52 92l-7 7"/><text x="37" y="123" class="scribe-label">Sunlight</text></g>
      <g class="scribe-group" data-scribe="plant"><path class="scribe-path ink" d="M320 304 C316 257 326 216 320 173 C318 150 324 128 330 110"/><path class="scribe-path ink" d="M320 229 C286 224 267 203 260 177 C290 176 314 192 320 229 Z"/><path class="scribe-path ink" d="M322 190 C350 185 372 165 378 140 C350 141 328 157 322 190 Z"/><path class="scribe-path ink" d="M329 127 C304 116 298 94 306 75 C330 86 340 104 329 127 Z"/><text x="351" y="132" class="scribe-label">Green leaf</text></g>
      <g class="scribe-group" data-scribe="chlorophyll"><path class="scribe-path green" d="M278 186 Q290 178 303 194 M286 199 Q300 190 312 207 M343 166 Q357 154 369 158"/><text x="386" y="174" class="scribe-label">Chlorophyll</text></g>
      <g class="scribe-group" data-scribe="soil"><path class="scribe-path gold" d="M214 305 H427 M214 316 H427 M214 327 H427"/><path class="scribe-path ink" d="M320 304 C300 321 294 335 285 348 M320 308 C340 324 348 338 357 350 M310 321 l-15 2 M340 329 l15 -2"/><text x="226" y="369" class="scribe-label">Soil and roots</text></g>
      <g class="scribe-group" data-scribe="water"><path class="scribe-path blue" d="M235 274 C249 260 263 260 277 274 M249 285 C263 271 277 271 291 285" marker-end="url(#scribe-arrow)"/><text x="205" y="253" class="scribe-label">Water (H₂O)</text></g>
      <g class="scribe-group" data-scribe="co2"><path class="scribe-path coral" d="M489 198 C462 185 438 184 408 190" marker-end="url(#scribe-arrow)"/><text x="453" y="172" class="scribe-label">Carbon dioxide (CO₂)</text></g>
      <g class="scribe-group" data-scribe="glucose"><path class="scribe-path gold" d="M348 213 C384 228 401 239 418 258" marker-end="url(#scribe-arrow)"/><text x="418" y="276" class="scribe-label">Glucose (food)</text></g>
      <g class="scribe-group" data-scribe="oxygen"><path class="scribe-path blue" d="M372 143 C414 123 434 104 452 78" marker-end="url(#scribe-arrow)"/><text x="440" y="60" class="scribe-label">Oxygen (O₂) released</text></g>
      <g class="scribe-group" data-scribe="equation"><path class="scribe-path gold" d="M35 30 L35 18 L198 18 L198 30"/><text x="32" y="15" class="scribe-label">Light energy</text><text x="54" y="351" class="scribe-label scribe-label-strong">CO₂ + H₂O → glucose + O₂</text></g>
    </svg>` : `
    <svg id="scribe-svg" viewBox="0 0 640 390" role="img" aria-label="A hand, sensory neuron, spinal cord, motor neuron and response drawn progressively">
      <defs><marker id="scribe-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#2764d8"/></marker></defs>
      <g class="scribe-group" data-scribe="stimulus"><path class="scribe-path coral" d="M78 48 l-9 -13 M93 43 l0 -17 M108 48 l9 -13 M63 59 l-15 -4 M119 59 l15 -4"/><text x="82" y="20" class="scribe-label">Hot object</text></g>
      <g class="scribe-group" data-scribe="hand"><path class="scribe-path ink" d="M77 110 C72 91 78 81 86 84 L96 109 L97 78 C98 68 109 69 111 79 L113 106 L119 86 C122 77 133 81 132 91 L128 115 C143 108 151 119 142 134 L126 157 C118 168 94 166 85 151 Z"/><path class="scribe-path ink" d="M85 151 Q101 145 126 157"/></g>
      <g class="scribe-group" data-scribe="receptor"><circle class="scribe-path coral" cx="109" cy="143" r="7"/><path class="scribe-path coral" d="M115 145 l12 8"/><text x="35" y="190" class="scribe-label">Skin receptor</text></g>
      <g class="scribe-group" data-scribe="sensory"><path class="scribe-path blue" d="M128 153 C170 180 195 164 223 180 S268 205 292 192" marker-end="url(#scribe-arrow)"/><path class="scribe-path blue" d="M157 163 l-4 -12 M180 169 l1 -12 M204 173 l5 -11"/><text x="163" y="143" class="scribe-label">Sensory neuron</text></g>
      <g class="scribe-group" data-scribe="spinal"><path class="scribe-path ink" d="M304 102 C284 116 284 141 303 153 C286 169 290 192 308 201 C291 218 296 239 315 248 C337 241 342 220 326 202 C344 187 342 167 325 153 C343 136 338 115 319 103 Z"/><path class="scribe-path ink" d="M310 117 Q321 127 311 139 Q302 150 315 162 Q328 175 315 187 Q303 199 318 211 Q329 222 317 236"/><text x="270" y="83" class="scribe-label">Spinal cord</text></g>
      <g class="scribe-group" data-scribe="relay"><circle class="scribe-path gold" cx="316" cy="176" r="12"/><path class="scribe-path gold" d="M316 164 l-7 -12 M328 176 l13 -5 M309 185 l-9 10"/></g>
      <g class="scribe-group" data-scribe="motor"><path class="scribe-path blue" d="M330 186 C363 208 381 233 411 230 S450 209 471 226" marker-end="url(#scribe-arrow)"/><path class="scribe-path blue" d="M363 207 l8 -9 M388 222 l8 -9 M421 226 l3 -12"/><text x="368" y="190" class="scribe-label">Motor neuron</text></g>
      <g class="scribe-group" data-scribe="response"><path class="scribe-path ink" d="M478 224 C492 209 504 215 508 229 L514 246 L520 218 C523 207 535 211 535 222 L534 249 L542 231 C547 221 557 227 554 238 L548 264 C544 282 526 291 508 281 L490 267 C478 258 470 239 478 224 Z"/><path class="scribe-path coral" d="M485 202 l-8 -13 M502 199 l0 -15 M519 203 l8 -12"/><text x="466" y="316" class="scribe-label">Hand withdraws</text></g>
      <g class="scribe-group" data-scribe="labels"><path class="scribe-path gold" d="M147 339 H482"/><text x="196" y="362" class="scribe-label scribe-label-strong">Stimulus → Receptor → Sensory neuron → Spinal cord → Motor neuron → Response</text></g>
    </svg>`;
  return `<section class="scribe-demo" aria-label="Animated ${lesson.title} lesson">
    <div class="scribe-title-row"><div><span class="scribe-kicker">${lesson.kicker}</span><h3>${lesson.title}</h3></div><span class="scribe-live" id="scribe-live">READY</span></div>
    ${svg}
    <div class="scribe-caption"><span id="scribe-step-count">Step 0 of ${lesson.total}</span><p id="scribe-narration">Press Play to watch the diagram being drawn alongside its explanation.</p></div>
    <div class="scribe-controls"><button type="button" id="scribe-play">▶ Play lesson</button><button type="button" id="scribe-pause" disabled>Ⅱ Pause</button><button type="button" id="scribe-restart">↺ Restart</button></div>
    <p class="scribe-note">Curated SVG strokes appear step by step. This prototype uses browser narration; integration with EmoTutor's generated audio is a separate next step.</p>
  </section>`;
}

function resetScribeDrawing() {
  document.querySelectorAll('#scribe-svg .scribe-group').forEach(g => {
    g.classList.remove('is-visible');
    g.querySelectorAll('.scribe-path').forEach(path => {
      try { const len = path.getTotalLength(); path.style.strokeDasharray = `${len}`; path.style.strokeDashoffset = `${len}`; } catch (_) {}
    });
  });
  const count = document.getElementById('scribe-step-count'); if (count) count.textContent = `Step 0 of ${currentScribeLesson ? SCRIBE_LESSONS[currentScribeLesson].total : 0}`;
  const live = document.getElementById('scribe-live'); if (live) live.textContent = 'READY';
  const play = document.getElementById('scribe-play'); if (play) play.disabled = false;
  const pause = document.getElementById('scribe-pause'); if (pause) { pause.disabled = true; pause.textContent = 'Ⅱ Pause'; }
}


function revealScribeGroup(name) {
  const group = document.querySelector(
    `#scribe-svg [data-scribe="${name}"]`
  );

  if (!group) return;

  group.classList.add("is-visible");

  const paths = group.querySelectorAll(".scribe-path");

  paths.forEach((path, index) => {
    let length = 0;

    try {
      length = path.getTotalLength();
    } catch (_) {
      path.style.opacity = "1";
      return;
    }

    path.style.strokeDasharray = `${length}`;
    path.style.strokeDashoffset = `${length}`;
    path.style.opacity = "1";

    const duration = Math.max(
      0.5,
      Math.min(1.8, length / 150)
    );

    if (window.gsap) {
      gsap.fromTo(
        path,
        { strokeDashoffset: length },
        {
          strokeDashoffset: 0,
          duration,
          delay: index * 0.12,
          ease: "power1.out",
          overwrite: "auto"
        }
      );
    } else {
      path.style.animation =
        `scribe-draw ${duration}s ease forwards`;
      path.style.animationDelay = `${index * 0.12}s`;
    }
  });
}


function runScribeLesson() {
  const lesson = SCRIBE_LESSONS[currentScribeLesson].steps;
  const runId = ++scribeRunId;
  scribePaused = false; scribeStep = 0;
  window.speechSynthesis.cancel();
  resetScribeDrawing();
  const play = document.getElementById('scribe-play'); const pause = document.getElementById('scribe-pause');
  if (play) play.disabled = true; if (pause) pause.disabled = false;
  const next = () => {
    if (runId !== scribeRunId || scribePaused) return;
    if (scribeStep >= lesson.length) {
      const live = document.getElementById('scribe-live'); if (live) live.textContent = 'COMPLETE';
      if (play) { play.disabled = false; play.textContent = '▶ Play again'; } if (pause) pause.disabled = true;
      return;
    }
    const step = lesson[scribeStep];
    step.draw.forEach(revealScribeGroup);
    const narration = document.getElementById('scribe-narration'); if (narration) narration.textContent = step.text;
    const count = document.getElementById('scribe-step-count'); if (count) count.textContent = `Step ${scribeStep + 1} of ${lesson.length}`;
    const live = document.getElementById('scribe-live'); if (live) live.textContent = 'TEACHING';
    const utterance = new SpeechSynthesisUtterance(step.text); utterance.rate = 0.92; utterance.pitch = 1;
    const voices = window.speechSynthesis.getVoices(); const voice = voices.find(v => v.lang === 'en-US') || voices.find(v => v.lang.startsWith('en')); if (voice) utterance.voice = voice;
    utterance.onend = () => { if (runId !== scribeRunId || scribePaused) return; scribeStep++; window.setTimeout(next, 320); };
    utterance.onerror = () => { if (runId === scribeRunId && !scribePaused) { scribeStep++; window.setTimeout(next, 320); } };
    window.speechSynthesis.speak(utterance);
  };
  next();
}

function mountScribeLesson(lessonKey = "reflex arc") {
    currentScribeLesson = lessonKey;

    const results = document.getElementById("whiteboard-results");
    if (!results) return;

    try {
        results.innerHTML = scribeMarkup(lessonKey);
        resetScribeDrawing();

        setWhiteboardStatus(
            `Diagram ready — ${SCRIBE_LESSONS[lessonKey].title}. Open the whiteboard to explore it.`,
            "ready"
        );

        document.getElementById("whiteboard-counter").textContent = "SCRIBE DEMO";
        document.getElementById("whiteboard-prev").disabled = true;
        document.getElementById("whiteboard-next").disabled = true;

        // Keep your existing play, pause and restart event listeners here.

    } catch (error) {
        console.error("Scribe lesson preparation failed:", error);

        setWhiteboardStatus(
            "The diagram could not be prepared. You can retry.",
            "error"
        );
    }

  document.getElementById('whiteboard-counter').textContent = 'SCRIBE DEMO';
  document.getElementById('whiteboard-prev').disabled = true; document.getElementById('whiteboard-next').disabled = true;
  document.getElementById('scribe-play').addEventListener('click', () => {
    if (scribePaused) {
      scribePaused = false; window.speechSynthesis.resume();
      document.getElementById('scribe-live').textContent = 'TEACHING';
      document.getElementById('scribe-play').disabled = true;
      document.getElementById('scribe-play').textContent = '▶ Playing';
      document.getElementById('scribe-pause').disabled = false;
    } else { runScribeLesson(); }
  });
  document.getElementById('scribe-pause').addEventListener('click', () => {
    if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) return;
    scribePaused = true; window.speechSynthesis.pause();
    document.getElementById('scribe-live').textContent = 'PAUSED';
    document.getElementById('scribe-play').disabled = false; document.getElementById('scribe-play').textContent = '▶ Resume lesson';
    document.getElementById('scribe-pause').disabled = true;
  });
  document.getElementById('scribe-restart').addEventListener('click', runScribeLesson);
}



async function generateAIDrawingPlan(topic, explanation, signal) {
    const current = () => !signal?.aborted;
    if (!current()) return false;
    const results = document.getElementById("whiteboard-results");

    if (!results || !explanation?.trim()) return false;

    if (!window.EmoDoodle || !window.EmoDoodlePlanner) {
        console.error("Doodle engine or planner is not loaded.");
        setWhiteboardStatus("AI drawing engine is unavailable.");
        return false;
    }

    try {
        setWhiteboardStatus("Generating an AI whiteboard lesson...");

        results.innerHTML = `
            <div class="whiteboard-empty">
                <strong>Preparing your lesson...</strong>
                <p>Generating drawing actions and explanations.</p>
            </div>
        `;

        const response = await fetch(`${API_URL}/visuals/drawing-plan`, {
            signal: visualRequestSignal(signal, 45000),
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${getToken()}`
            },
            body: JSON.stringify({
                topic: String(topic || "").slice(0, 500),
                explanation: explanation.slice(0, 3500),
                student_level: "Class 10 CBSE",
                 learning_objective: `Teach ${String(topic).slice(0,500)} visually, introducing its important scientific components and explaining their relationships.`
            })
    });
    
        if (!response.ok) {
            throw new Error(
                `Drawing API returned HTTP ${response.status}: ${await response.text()}`
            );
        }

        const data = await response.json();
        const plan = data.plan;
        if (!current()) return false;

        if (
            !data.success ||
            !Array.isArray(plan?.actions) ||
            !Array.isArray(plan?.steps) ||
            plan.steps.length === 0
        ) {
            throw new Error("The API returned an invalid teaching plan.");
        }

        results.innerHTML = `
            <section class="scribe-demo">
                <div class="scribe-title-row">
                    <div>
                        <span class="scribe-kicker">AI-GENERATED WHITEBOARD</span>
                        <h3>Visual explanation</h3>
                    </div>
                    <span class="scribe-live" id="ai-doodle-status">
                        READY
                    </span>
                </div>

                <div id="ai-doodle-stage"
                     style="position:relative;width:100%;height:420px;
                            overflow:hidden;border:1px solid #ddd;
                            border-radius:12px;background:#fff;">
                </div>

                <div class="ai-doodle-teaching">
                    <h4 id="ai-doodle-step-title">
                        Ready to learn?
                    </h4>

                    <p id="ai-doodle-message" class="scribe-note">
                        Press Start lesson to watch the diagram being drawn
                        and hear its explanation.
                    </p>

                    <p id="ai-doodle-progress" class="scribe-note">
                        0 / ${plan.steps.length} steps
                    </p>
                </div>

                <div class="ai-doodle-controls">
                    <button type="button" id="ai-doodle-start">
                        Start lesson
                    </button>

                    <button type="button" id="ai-doodle-replay">
                        Replay lesson
                    </button>
                </div>

                <button type="button" id="ai-doodle-voice"
                        style="display:none;">
                    Narration
                </button>
            </section>
        `;

        const stage = document.getElementById("ai-doodle-stage");
        const status = document.getElementById("ai-doodle-status");
        const title = document.getElementById("ai-doodle-step-title");
        const message = document.getElementById("ai-doodle-message");
        const progress = document.getElementById("ai-doodle-progress");
        const startButton = document.getElementById("ai-doodle-start");
        const replayButton = document.getElementById("ai-doodle-replay");
        const voiceButton = document.getElementById("ai-doodle-voice");

        let lessonRunning = false;
        let nextStep = 0, drawnStep = -1, completed = false, paused = true;
        let narrationController = null, resumePending = false;
        const pauseLesson = () => { window.EmoTutorHand?.pause(); paused = true; resumePending = false; narrationController?.abort(); startButton.textContent = 'Resume lesson'; };
        visualPlayback = {open: () => { if (!completed) { paused = false; if (lessonRunning) resumePending = true; else void runLesson(); } }, stop: pauseLesson};
        signal?.addEventListener("abort", () => window.EmoTutorVoice?.stop(voiceButton), {once:true});

        async function runLesson() {
            if (lessonRunning || !current()) return;

            window.EmoTutorHand?.resume();
            lessonRunning = true;
            paused = false;
            startButton.disabled = false;
            startButton.textContent = "Pause lesson";
            replayButton.disabled = true;

            try {
                window.EmoTutorVoice?.stop(voiceButton);
                if (drawnStep < 0) window.EmoDoodle.init(stage);

                status.textContent = "TEACHING";
                title.textContent = "Let's begin!";
                message.textContent = "Building the diagram...";

                for (let i = nextStep; i < plan.steps.length; i++) {
                    if (paused) return;
                    const step = plan.steps[i];

                    title.textContent = step.title;
                    message.textContent = "Drawing this part...";

                    if (!current()) return;
                    if (drawnStep !== i) { await window.EmoDoodlePlanner.playStep(plan, step, signal); drawnStep = i; }
                    if (!current()) return;

                    message.textContent = step.explanation;
                    progress.textContent =
                        `${i + 1} / ${plan.steps.length} steps`;

                    // Wait until the MP3 narration finishes before
                    // advancing to the next teaching step.
                    if (paused) return;
                    narrationController = new AbortController();
                    await playAudio(step.explanation, voiceButton, {signal: AbortSignal.any([signal, narrationController.signal].filter(Boolean)), onEnded: () => {}, browserFirst: true});
                    if (paused || narrationController.signal.aborted || !current()) return;
                    nextStep = i + 1;
                    if (!current()) return;
                }

                completed = true;
                status.textContent = "COMPLETE";
                title.textContent = "Lesson complete!";
                message.textContent =
                    "You've completed the visual explanation.";

                startButton.hidden = true;
                setWhiteboardStatus("AI-generated lesson completed.", "ready");

            } catch (error) {
                if (!current()) return;
                console.error("AI doodle lesson failed:", error);
                status.textContent = "ERROR";
                paused = true;
                resumePending = false;
                nextStep = 0;
                drawnStep = -1;
                narrationController?.abort();
                message.textContent = "The lesson encountered a problem. Start again to rebuild the diagram.";
            } finally {
                lessonRunning = false;
                if (!paused && !completed && current() && resumePending) { resumePending = false; queueMicrotask(runLesson); }
                startButton.disabled = false;
                replayButton.disabled = false;
                startButton.textContent = paused ? "Resume lesson" : "Start lesson";
            }
        }

        startButton.addEventListener("click", () => {
            if (lessonRunning) pauseLesson(); else { paused = false; void runLesson(); }
        });

        replayButton.addEventListener("click", () => {
            nextStep = 0; drawnStep = -1; completed = false; startButton.hidden = false;
            void runLesson();
        });

        window.EmoDoodle.init(stage);

        setWhiteboardStatus("AI-generated lesson ready.", "ready");
        return true;

    } catch (error) {
    if (!current()) return false;
    console.error("AI Drawing Plan Generation Failed:", error);
    setWhiteboardStatus("Visual lesson unavailable. Your chat explanation is unaffected.", "error");
    const statusBar = document.querySelector(".visual-status-bar");

    if (statusBar) {
    statusBar.dataset.state = "error";
    }

        results.innerHTML = `
            <div class="whiteboard-empty">
                <strong>Diagram temporarily unavailable</strong>
                <p>Your chat explanation is unaffected. You can retry.</p>
                <button type="button" id="ai-doodle-retry">
                    Try again
                </button>
            </div>
        `;

        document.getElementById("ai-doodle-retry")
            ?.addEventListener("click", () => {
                void generateAIDrawingPlan(topic, explanation, signal);
            });
        return false;
    }
}


async function selectVisualMode(question, explanation, signal) {
    try {
        await Promise.race([window.EmoTutorSVG?.ready?.(), new Promise(resolve => setTimeout(resolve, 5000))]);
        if (signal?.aborted) return {mode:"unknown"};
        const catalog = window.EmoTutorSVG?.getCatalog?.() || {};
        const response = await fetch(`${API_URL}/visuals/select-visual`, {
            signal: visualRequestSignal(signal, 15000),
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${getToken()}`
            },
            body: JSON.stringify({
                question: question.slice(0, 1000),
                explanation: explanation.slice(0, 3000),
                catalog
            })
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();

        return data.selection || {
            mode: "unknown",
            reason: "empty_router_response"
        };

    } catch (error) {
        console.warn(
            "Visual router failed. Continuing with SVG fallbacks:",
            error
        );

        return {
            mode: "unknown",
            reason: "router_unavailable"
        };
    }
}

async function findRemoteSVG(question, explanation, signal) {
    try {
        const response = await fetch(`${API_URL}/visuals/find-svg`, {
            signal: visualRequestSignal(signal, 45000),
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${getToken()}`
            },
            body: JSON.stringify({
                question: question.slice(0, 1000),
                explanation: explanation.slice(0, 3000)
            })
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        console.log("find-svg:", data.query, "| reason:", data.reason);
        return data.selection || null;
    } catch (error) {
        console.warn("SVG retrieval unavailable:", error);
        return null;
    }
}




function findLocalSVGForTopic(question, explanation) {
    const catalog = window.EmoTutorSVG?.getCatalog?.() || {};
    const topic = `${question} ${explanation}`.toLowerCase();

    const neuronId = Object.keys(catalog).find(
        id => /neuron/i.test(id)
    );

    const plantCellId = Object.keys(catalog).find(
        id => /plant.?cell/i.test(id)
    );

    const neuralTopic =
        /\b(neuron|neurons|nerve|axon|dendrit\w*|myelin|node of ranvier|action potential|synap\w*|neurotransmitter|vesicle)\b/i;

    const plantTopic =
        /\b(plant cell|plant cells|chloroplast|cell wall|plant organelle)\b/i;

    if (plantCellId && plantTopic.test(topic)) {
        return plantCellId;
    }

    if (neuronId && neuralTopic.test(topic)) {
        return neuronId;
    }

    return null;
}


function visualRequestSignal(signal, ms) {
    const timeout = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function presentRoutedVisual(question, explanation, signal) {
    const current = () => !signal.aborted;
    setWhiteboardStatus("Selecting a visual teaching strategy...", "preparing");
    const selection = await selectVisualMode(question, explanation, signal);
    if (!current()) return;
    console.log("Visual router:", selection);
    const options = {signal};
    if (selection.mode === "svg" && selection.diagram_id) {
        try {
            if (await window.EmoTutorSVG?.startDiagram(selection.diagram_id, options)) return;
        } catch (error) { console.warn("Curated SVG failed", error); }
    }
    if (!current()) return;
    if (selection.mode !== "doodle" && window.EmoTutorSVG?.startRemote) {
        setWhiteboardStatus("Searching scientific SVG libraries...", "preparing");
        const found = await findRemoteSVG(question, explanation, signal);
        if (!current()) return;
        if (found?.url && found?.title) {
            try {
                if (await window.EmoTutorSVG.startRemote({
                    url: `${API_URL}/visuals/svg-proxy?url=${encodeURIComponent(found.url)}`,
                    title: found.title.replace(/\.svg$/i, ""),
                    credit: {artist: found.artist, license: found.license, source_url: found.source_url}
                }, options)) return;
            } catch (error) { console.warn("Retrieved SVG failed", error); }
        }
    }
    if (!current()) return;
    console.log("Using Doodle teaching engine");
    setWhiteboardStatus("Preparing Doodle lesson...", "preparing");
    await generateAIDrawingPlan(question, explanation, signal);
}

async function searchEducationalVisuals(question, explanation = "") {
    const query = String(question || "").trim();
    if (query.length < 2 || !explanation.trim()) return;
    resetVisualLesson();
    visualRetry = {question: query, explanation};
    const controller = new AbortController();
    whiteboardSearchController = controller;
    closeWhiteboard();
    const deadline = setTimeout(() => {
        if (whiteboardSearchController !== controller || controller.signal.aborted) return;
        controller.abort();
        window.EmoTutorSVG?.cancel?.();
        visualPlayback?.stop();
        visualPlayback = null;
        setWhiteboardStatus("Diagram preparation timed out. Your chat explanation is unaffected. Retry when ready.", "error");
    }, 150000);
    try {
        await presentRoutedVisual(query, explanation, controller.signal);
        if (!controller.signal.aborted && document.getElementById("visual-status-bar")?.dataset.state === "preparing") {
            setWhiteboardStatus("Diagram unavailable. Your chat explanation is unaffected.", "error");
        }
    } catch (error) {
        if (!controller.signal.aborted) {
            console.error("Visual integration failed", error);
            setWhiteboardStatus("Visual lesson unavailable. Your chat explanation is unaffected.", "error");
        }
    } finally { clearTimeout(deadline); }
}

    document.getElementById("scribe-photosynthesis-shortcut")?.addEventListener("click", () => mountScribeLesson("photosynthesis"));
    document.getElementById("scribe-reflex-shortcut")?.addEventListener("click", () => mountScribeLesson("reflex arc"));


document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("open-whiteboard")
        ?.addEventListener("click", openWhiteboard);

    document.getElementById("close-whiteboard")
        ?.addEventListener("click", closeWhiteboard);

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeWhiteboard();
        }
    });

    document.getElementById("retry-visual")?.addEventListener("click", () => {
        if (visualRetry) void searchEducationalVisuals(visualRetry.question, visualRetry.explanation);
    });
    document.getElementById("whiteboard-prev")
        ?.addEventListener("click", () => {
            if (whiteboardIndex > 0) {
                whiteboardIndex--;
                renderWhiteboardItem();
            }
        });

    document.getElementById("whiteboard-next")
        ?.addEventListener("click", () => {
            if (whiteboardIndex < whiteboardItems.length - 1) {
                whiteboardIndex++;
                renderWhiteboardItem();
            }
        });
});

if (!localStorage.getItem("token")) {
    window.location.href = "login.html";
}

document.addEventListener("DOMContentLoaded", async () => {
    checkLogin();
    loadUser();
    await loadSessions();
    await loadPDFs();
    const lastSession = localStorage.getItem("lastSession");

    if (lastSession) {
        openSession(lastSession);
    }
});

// 🔊 Update the tts-btn's icon + label together (keeps markup structure intact)
function setTTSButtonState(button, icon, label){
    if (!button) return;
    button.innerHTML = `<span class="btn-icon">${icon}</span><span class="btn-label">${label}</span>`;
}

function getToken() {
    return localStorage.getItem("token");
}

// Audio playback state (uses the backend /tts route rather than browser speech synthesis).
let activeAudio = null;
let activeAudioUrl = null;
let activeButton = null;
let audioLoading = false;

// 📚 Track learning context
let lastChatTopic = "";
let pdfUploaded   = false;
let pdfFileName   = "";
// 📚 Chat topic tracking
let chatTopics = [];  // stores all questions student asked
let currentEmotion = "neutral";
let currentSessionId = null;
let currentStudySessionId = null;
let readingTimer = null;

// Pre-load voices as soon as page loads
window.speechSynthesis?.getVoices();

// 🎯 Send on Enter
document.getElementById("user-input").addEventListener("keypress", function(e) {
    if (e.key === "Enter") {
        sendMessage();
    }
});

async function createNewSession(pdfId = null) {
    try {
        const response = await fetch(`${API_URL}/session/new`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${getToken()}`
            },
            body: JSON.stringify({
                pdf_id: pdfId
            })
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(error);
        }

        const data = await response.json();

        resetVisualLesson();
        currentSessionId = data.session_id;
        currentPdfId = data.pdf_id ?? null;

        localStorage.setItem(
            "lastSession",
            currentSessionId
        );

        console.log(
            "New Session:",
            currentSessionId,
            "PDF:",
            currentPdfId
        );

        await loadSessions();

        document.getElementById("chat-box").innerHTML = `
            <div class="welcome">
                <h2>Hello! I'm your AI Tutor</h2>
                <p>I detect how you're feeling and adapt explanations.</p>
            </div>
        `;

    } catch (err) {
        console.error(
            "Failed to create session:",
            err
        );

        alert("Could not create chat session.");
    }
}

async function loadSessions() {
    try{
        const response = await fetch(`${API_URL}/session/list`,{
            headers:{
                Authorization:`Bearer ${getToken()}`
            }
        });
        const sessions = await response.json();
        const container = document.getElementById("sessions-container");
        container.innerHTML="";
        sessions.forEach(session=>{
            container.innerHTML += `
                <div class="session-item">

    <div class="session-info" onclick="openSession(${session.id})">
        <strong>${session.title}</strong>
        <small>${session.created_at}</small>
    </div>

    <button class="delete-session"
            onclick="deleteSession(${session.id}, event)">
        🗑️
    </button>

</div>
            `;
        });
    }
    catch(err){
        console.log(err);
    }
}

// 💬 MAIN CHAT FUNCTION
async function sendMessage() {

    let inputField =
        document.getElementById("user-input");

    let input =
        inputField.value.trim();

    if (!input) return;
    resetVisualLesson();

    addMessage(input, "user");

    inputField.value = "";

    chatTopics.push(input);

    let loadingId =
        addTypingIndicator();

    // Create normal session if needed
    if (!currentSessionId) {

        try {

            await createNewSession();

        } catch (err) {

            console.error(
                "Failed to create session:",
                err
            );

            updateMessage(
                loadingId,
                "❌ Could not create chat session",
                ""
            );

            return;
        }
    }

    try {

        const requestVisualEpoch = visualEpoch;
        const requestSession = currentSessionId;
        const bodyData = {
            message: input,
            emotion: currentEmotion,
            session_id: currentSessionId
        };

        console.log(
            "Sending chat:",
            bodyData
        );

        const res = await fetch(
            `${API_URL}/chat`,
            {
                signal: AbortSignal.timeout(90000),
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization":
                        `Bearer ${getToken()}`
                },

                body: JSON.stringify(
                    bodyData
                )
            }
        );

        if (!res.ok) {

            const errorText =
                await res.text();

            throw new Error(
                `HTTP ${res.status}: ${errorText}`
            );
        }

        const data =
            await res.json();

        console.log(
            "CHAT RESPONSE:",
            data
        );

        const reply =
            data.reply ||
            data.answer ||
            "No response";

        if (data.session_id) {

            currentSessionId =
                data.session_id;
        }

        if (readingTimer) {

            clearTimeout(
                readingTimer
            );
        }

        if (
            data.reading_time &&
            data.study_session_id
        ) {

            currentStudySessionId =
                data.study_session_id;

            readingTimer = setTimeout(
                checkStudyResult,
                data.reading_time * 1000
            );
        }

        lastChatTopic = input;

    const plainText =
        data.plain_text ||
        reply
            .replace(/<[^>]*>/g, "")
            .replace(/\*\*\*/g, "")
            .replace(/\*\*/g, "")
            .replace(/#{1,6}\s/g, "")
            .replace(/`{1,3}/g, "")
            .replace(/\n+/g, " ")
            .trim();

    console.log("ABOUT TO UPDATE UI");
    console.log("loadingId:", loadingId);
    console.log("reply:", reply);

        updateMessage(
            loadingId,
            reply,
            plainText
        );

        // Start visual retrieval in the background; do not block the chat reply.
        if (requestVisualEpoch === visualEpoch && String(requestSession) === String(currentSessionId)) {
            void searchEducationalVisuals(input, plainText);
        }

    } catch (error) {

        console.error(
            "Chat error:",
            error
        );

        updateMessage(
            loadingId,
            error.name === "TimeoutError" ? "The tutor request timed out. Please try again." :
            /HTTP (429|503):/.test(error.message) ? "The tutor is temporarily unavailable or rate limited. Please try again later." :
            "❌ Error connecting to server",
            ""
        );
    }
}
// 📄 Upload PDF
async function uploadPDF() {
    let fileInput = document.getElementById("pdf-file");

    if (!fileInput.files[0]) {
        alert("Select a PDF first!");
        return;
    }

    let formData = new FormData();
    formData.append("file", fileInput.files[0]);

    try {
        const res = await fetch(`${API_URL}/upload-pdf`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${getToken()}`
            },
            body: formData
        });
        const data = await res.json();
        console.log("UPLOAD RESPONSE:", data);
        await loadPDFs();

        // Create a fresh chat attached to this PDF
        await createNewSession(
            data.pdf_id
        );
        console.log("Current PDF:", currentPdfId);
        alert("✅ PDF uploaded successfully!");
        pdfUploaded = true;
        pdfFileName = fileInput.files[0].name;
        document.querySelector(".upload-icon").innerHTML=ICON_CHECK;
        document.getElementById("quiz-trigger-btn").innerText =`📝 Quiz — ${pdfFileName.replace(".pdf", "")}`;
         // 👇 Show quiz button after upload
        //document.getElementById("quiz-trigger").style.display = "block";
    } catch (error) {
        alert("❌ Error uploading PDF");
    }
}

// 📎 Show selected filename as a tooltip as soon as a file is chosen
document
.getElementById("pdf-file")
.addEventListener("change",function(){
    if(this.files.length){
        document.querySelector(".upload-btn").title=this.files[0].name;
    }
});

async function detectEmotionFromCamera() {
    const video = document.getElementById("video");
    if (!video || !currentStudySessionId) return;
    if (!video.srcObject || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!(blob instanceof Blob) || blob.size === 0) {
        console.warn("Camera frame could not be encoded; skipping emotion detection.");
        return;
    }

    const formData = new FormData();
    formData.append("file", blob, "frame.jpg");
    formData.append("session_id", String(currentStudySessionId));

    try {
        const res = await fetch(`${API_URL}/detect-emotion`, { method: "POST", body: formData });
        if (!res.ok) throw new Error(`Emotion API HTTP ${res.status}: ${await res.text()}`);
        const data = await res.json();
        if (!data.emotion) throw new Error("Emotion API did not return an emotion.");
        currentEmotion = String(data.emotion).toLowerCase();
        const emotionText = document.querySelector(".emotion-btn .emotion-text");
        if (emotionText) emotionText.innerText = data.emotion;
    } catch (err) {
        console.error("Emotion detection failed:", err);
    }
}


// Play/pause the answer using generated MP3 audio from the backend.
let ttsUnavailable = false;
let speechJob = null;
function stopAudioPlayback(button) {
    if (speechJob && (!button || speechJob.button === button)) speechJob.finish(false);
}
function playAudio(text, button, options = {}) {
    text = String(text || '').trim().slice(0, 4500);
    if (speechJob && speechJob.button === button && !options.onEnded && !options.onError) {
        speechJob.toggle(); return Promise.resolve();
    }
    stopAudioPlayback();
    if (options.signal?.aborted) return Promise.resolve();
    if (!text) text = " ";
    const controller = new AbortController();
    let audio, url, utterance, timer, done = false, paused = false;
    let mode = 'loading';
    const readingMs = Math.max(3000, text.split(/\s+/).length * 460);
    return new Promise(resolve => {
        const finish = (success, notify = true) => {
            if (done) return;
            done = true; controller.abort(); clearTimeout(timer);
            options.signal?.removeEventListener('abort', abort);
            if (audio) { audio.onended = audio.onerror = null; audio.pause(); }
            if (url) URL.revokeObjectURL(url);
            if (utterance) { utterance.onend = utterance.onerror = null; window.speechSynthesis.cancel(); }
            if (speechJob === job) speechJob = null;
            setTTSButtonState(button, ICON_SPEAKER, 'Listen');
            resolve();
            if (notify) (success ? options.onEnded : options.onError)?.();
        };
        const abort = () => finish(false, false);
        const timed = () => {
            if (done) return;
            clearTimeout(timer); mode = 'text';
            setTTSButtonState(button, ICON_SPEAKER, 'Reading explanation');
            timer = setTimeout(() => finish(true), readingMs);
        };
        const browser = () => {
            if (done) return;
            clearTimeout(timer);
            if (audio) { audio.onended = audio.onerror = null; audio.pause(); }
            if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { timed(); return; }
            try {
                mode = 'browser'; utterance = new SpeechSynthesisUtterance(text);
                utterance.lang = 'en-US'; utterance.rate = 0.9;
                speechSynthesis.cancel();
                speechSynthesis.resume();
                utterance.onend = () => finish(true);
                utterance.onerror = event => { console.warn("Browser narration error:", event.error); timed(); };
                timer = setTimeout(() => { utterance.onend = utterance.onerror = null; speechSynthesis.cancel(); timed(); }, readingMs * 2 + 5000);
                speechSynthesis.speak(utterance);
                setTTSButtonState(button, ICON_PAUSE, 'Pause');
            } catch (_) { timed(); }
        };
        const job = {button, finish: () => finish(false, false), toggle() {
            if (mode === 'loading' || mode === 'text') { finish(false, false); return; }
            paused = !paused;
            if (mode === 'browser') { paused ? speechSynthesis.pause() : speechSynthesis.resume(); }
            else if (audio) { if (paused) audio.pause(); else audio.play().catch(browser); }
            setTTSButtonState(button, paused ? ICON_PLAY : ICON_PAUSE, paused ? 'Resume' : 'Pause');
        }};
        speechJob = job;
        options.signal?.addEventListener('abort', abort, {once:true});
        setTTSButtonState(button, ICON_SPEAKER, 'Generating audio...');
        (async () => {
            if (options.browserFirst || ttsUnavailable) { browser(); return; }
            try {
                const response = await fetch(`${API_URL}/tts`, {method:'POST', headers:{'Content-Type':'application/json'}, signal:visualRequestSignal(controller.signal,22000), body:JSON.stringify({text})});
                if (!response.ok) {
                    const detail = await response.text();
                    if (response.status === 503 && /quota_exceeded|not_configured/.test(detail)) ttsUnavailable = true;
                    throw new Error(`TTS HTTP ${response.status}`);
                }
                const blob = await response.blob();
                if (done) return;
                if (!blob.size) throw new Error('Empty audio');
                url = URL.createObjectURL(blob); audio = new Audio(url); mode = 'audio';
                audio.onended = () => finish(true); audio.onerror = browser;
                timer = setTimeout(browser, readingMs * 3 + 10000);
                await audio.play();
                if (!done && mode === 'audio') setTTSButtonState(button, ICON_PAUSE, 'Pause');
            } catch (error) { if (!done) { console.warn('Using browser narration:', error); browser(); } }
        })();
    });
}
window.EmoTutorVoice = {
    play: (text, button, onEnded, onError) => playAudio(text, button, {onEnded,onError}),
    teach: (text, button, signal) => playAudio(text, button, {signal, browserFirst: true, onEnded: () => {}}),
    toggle: (text, button) => playAudio(text, button),
    stop: stopAudioPlayback
};

// ⌨️ Show animated typing indicator
function addTypingIndicator(){
    let chat=document.getElementById("chat-box");
    let id="typing-"+Date.now();
    let div=document.createElement("div");
    div.className="message bot";
    div.id=id;
    div.innerHTML=`
    <div class="message-content">
        <div class="thinking-box">
            🤖 AI is thinking...
            <div class="typing">
                <span></span>
                <span></span>
                <span></span>
            </div>
        </div>
    </div>
    `;
    chat.appendChild(div);
    chat.scrollTop=chat.scrollHeight;
    return id;
}

// 🧾 Add message to chat
function addMessage(text, type) {

    let chatBox = document.getElementById("chat-box");
    let id = "msg-" + Date.now();

    let div = document.createElement("div");
    div.classList.add("message", type);
    div.id = id;

    div.innerHTML = `
        <p>${text}</p>
        <small>${getTime()}</small>
    `;

    chatBox.appendChild(div);
    chatBox.scrollTop = chatBox.scrollHeight;

    return id;
}


// 🔄 Update message with Play button

function updateMessage(id, newText, ttsText = "") {

    console.log("updateMessage called:", id);

    const div = document.getElementById(id);

    if (!div) {
        console.error("Typing element NOT FOUND:", id);
        return;
    }

    console.log("Typing element found:", div);

    try {

        let renderedText;

        if (typeof marked !== "undefined") {
            renderedText = marked.parse(newText);
        } else {
            console.warn("marked.js not available");
            renderedText = newText.replace(/\n/g, "<br>");
        }

        div.innerHTML = `
            <div class="message-content">
                <div class="markdown-body">
                    ${renderedText}
                </div>

                <div class="msg-footer">
                    <div class="action-buttons">

                        <button class="tts-btn">
                            <span class="btn-icon">${ICON_SPEAKER}</span>
                            <span class="btn-label">Listen</span>
                        </button>

                        <button class="copy-btn">
                            <span class="btn-icon">${ICON_COPY}</span>
                            <span class="btn-label">Copy</span>
                        </button>

                        <button class="like-btn" title="Good response">
                            ${ICON_THUMBS_UP}
                        </button>

                        <button class="dislike-btn" title="Bad response">
                            ${ICON_THUMBS_DOWN}
                        </button>

                    </div>

                    <small>${getTime()}</small>
                </div>
            </div>
        `;

        // ---------------------------------------------
        // TTS
        // ---------------------------------------------

        const btn = div.querySelector(".tts-btn");

        if (btn) {
            btn.addEventListener("click", () => {
                playAudio(ttsText, btn, {browserFirst: true});
            });
        }

        // ---------------------------------------------
        // Copy
        // ---------------------------------------------

        const copyBtn = div.querySelector(".copy-btn");

        if (copyBtn) {

            copyBtn.onclick = async () => {

                try {

                    await navigator.clipboard.writeText(ttsText);

                    copyBtn.innerHTML = `
                        <span class="btn-icon">${ICON_CHECK}</span>
                        <span class="btn-label">Copied</span>
                    `;

                    setTimeout(() => {

                        copyBtn.innerHTML = `
                            <span class="btn-icon">${ICON_COPY}</span>
                            <span class="btn-label">Copy</span>
                        `;

                    }, 1500);

                } catch (error) {

                    console.error(
                        "Copy failed:",
                        error
                    );

                }
            };
        }

        // ---------------------------------------------
        // Highlight code
        // ---------------------------------------------

        if (typeof hljs !== "undefined") {

            div.querySelectorAll("pre code").forEach(block => {

                try {
                    hljs.highlightElement(block);
                } catch (error) {
                    console.warn(
                        "Code highlighting failed:",
                        error
                    );
                }

            });

        }

        // ---------------------------------------------
        // Scroll
        // ---------------------------------------------

        const chatBox =
            document.getElementById("chat-box");

        if (chatBox) {

            chatBox.scrollTo({
                top: chatBox.scrollHeight,
                behavior: "smooth"
            });

        }

        console.log("Message successfully rendered.");

    } catch (error) {

        console.error(
            "updateMessage ERROR:",
            error
        );

        // ---------------------------------------------
        // IMPORTANT:
        // Even if markdown/TTS/etc. fails,
        // don't leave "AI is thinking..."
        // ---------------------------------------------

        div.innerHTML = `
            <div class="message-content">
                <div class="markdown-body">
                    ${newText.replace(/\n/g, "<br>")}
                </div>
            </div>
        `;
    }
}


// 🕒 Get current time
function getTime() {
    let now = new Date();
    return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}


// ========== QUIZ FUNCTIONS ==========

let quizData = [];

async function openQuizModal() {

    document.getElementById("quiz-modal").style.display = "flex";
    document.getElementById("quiz-setup").style.display = "block";
    document.getElementById("quiz-questions").style.display = "none";
    document.getElementById("quiz-results").style.display = "none";
    document.getElementById("quiz-loading").style.display = "none";

    const chatLabel =
        document.getElementById("src-chat-label");

    const topicListDiv =
        document.getElementById("chat-topic-list");

    // -----------------------------------------------------
    // Load topics from database
    // -----------------------------------------------------

    if (!currentSessionId) {

        chatLabel.style.display = "none";

    } else {

        try {

            const response = await fetch(
                `${API_URL}/session/${currentSessionId}/topics`,
                {
                    headers: {
                        "Authorization":
                            `Bearer ${getToken()}`
                    }
                }
            );

            if (!response.ok) {
                throw new Error(
                    "Failed to load learning topics"
                );
            }

            const data = await response.json();

            const topics = data.topics || [];

            if (topics.length > 0) {

                chatLabel.style.display = "flex";

                const options = topics
                    .map(topic => {

                        const currentLabel =
                            topic.is_current
                                ? " (Current)"
                                : "";

                        return `
                            <option value="${topic.id}">
                                ${topic.topic}${currentLabel}
                            </option>
                        `;
                    })
                    .join("");

                topicListDiv.innerHTML = `
                    <select
                        id="chat-topic-select"
                        style="
                            width:100%;
                            padding:8px;
                            margin-top:6px;
                            border:1px solid #ddd;
                            border-radius:6px;
                            font-size:13px;
                        "
                    >
                        ${options}
                    </select>
                `;

                // Automatically select current topic
                const currentTopic =
                    topics.find(
                        topic => topic.is_current
                    );

                if (currentTopic) {

                    document.getElementById(
                        "chat-topic-select"
                    ).value = currentTopic.id;
                }

            } else {

                chatLabel.style.display = "none";

            }

        } catch (error) {

            console.error(
                "Failed to load topics:",
                error
            );

            chatLabel.style.display = "none";
        }
    }

    // -----------------------------------------------------
    // PDF option
    // -----------------------------------------------------

    const pdfLabel =
        document.getElementById("src-pdf-label");

    if (pdfUploaded) {

        pdfLabel.style.display = "flex";

        document.getElementById(
            "pdf-name-preview"
        ).innerText = pdfFileName;

    } else {

        pdfLabel.style.display = "none";
    }

    // -----------------------------------------------------
    // Automatically choose best source
    // -----------------------------------------------------

    if (pdfUploaded) {

        document.querySelector(
            'input[name="quiz-source"][value="pdf"]'
        ).checked = true;

        document.getElementById(
            "custom-topic-div"
        ).style.display = "none";

    } else if (currentSessionId) {

        const topicsResponse =
            await fetch(
                `${API_URL}/session/${currentSessionId}/topics`,
                {
                    headers: {
                        "Authorization":
                            `Bearer ${getToken()}`
                    }
                }
            );

        if (topicsResponse.ok) {

            const topicsData =
                await topicsResponse.json();

            if (
                topicsData.topics &&
                topicsData.topics.length > 0
            ) {

                document.querySelector(
                    'input[name="quiz-source"][value="chat"]'
                ).checked = true;

                document.getElementById(
                    "custom-topic-div"
                ).style.display = "none";

            } else {

                document.querySelector(
                    'input[name="quiz-source"][value="custom"]'
                ).checked = true;

                document.getElementById(
                    "custom-topic-div"
                ).style.display = "block";
            }
        }

    } else {

        document.querySelector(
            'input[name="quiz-source"][value="custom"]'
        ).checked = true;

        document.getElementById(
            "custom-topic-div"
        ).style.display = "block";
    }

    // -----------------------------------------------------
    // Source radio buttons
    // -----------------------------------------------------

    document
        .querySelectorAll(
            'input[name="quiz-source"]'
        )
        .forEach(radio => {

            radio.addEventListener(
                "change",
                () => {

                    const value =
                        document.querySelector(
                            'input[name="quiz-source"]:checked'
                        ).value;

                    document.getElementById(
                        "custom-topic-div"
                    ).style.display =
                        value === "custom"
                            ? "block"
                            : "none";
                }
            );
        });
}


function closeQuizModal() {
    document.getElementById("quiz-modal").style.display = "none";
}

async function startQuiz() {

    const source =
        document.querySelector(
            'input[name="quiz-source"]:checked'
        )?.value || "custom";

    const type =
        document.getElementById(
            "quiz-type"
        ).value;

    const num =
        parseInt(
            document.getElementById(
                "quiz-num"
            ).value
        );

    let topic = null;
    let topicId = null;

    // -----------------------------------------------------
    // Stored learning topic
    // -----------------------------------------------------

    if (source === "chat") {

        const select =
            document.getElementById(
                "chat-topic-select"
            );

        if (!select || !select.value) {

            alert(
                "No learning topic available."
            );

            return;
        }

        topicId =
            parseInt(select.value);

    }

    // -----------------------------------------------------
    // PDF
    //
    // We still use the selected learning topic
    // to search inside the PDF.
    // -----------------------------------------------------

    else if (source === "pdf") {

        const select =
            document.getElementById(
                "chat-topic-select"
            );

        if (select && select.value) {

            topicId =
                parseInt(select.value);

        } else {

            alert(
                "Please discuss a topic before taking a PDF quiz."
            );

            return;
        }
    }

    // -----------------------------------------------------
    // Custom topic
    // -----------------------------------------------------

    else {

        topic =
            document.getElementById(
                "quiz-topic"
            ).value.trim();

        if (!topic) {

            alert(
                "Please enter a topic!"
            );

            return;
        }
    }

    // -----------------------------------------------------
    // Show loading
    // -----------------------------------------------------

    document.getElementById(
        "quiz-loading"
    ).style.display = "block";

    try {

        const response =
            await fetch(
                `${API_URL}/generate-quiz`,
                {
                    method: "POST",

                    headers: {
                        "Content-Type":
                            "application/json",

                        "Authorization":
                            `Bearer ${getToken()}`
                    },

                    body: JSON.stringify({

                        topic: topic,

                        topic_id: topicId,

                        session_id:
                            currentSessionId,

                        quiz_type: type,

                        num_questions: num,

                        use_pdf:
                            source === "pdf"
                    })
                }
            );

        if (!response.ok) {

            const errorText =
                await response.text();

            throw new Error(
                `HTTP ${response.status}: ${errorText}`
            );
        }

        const data =
            await response.json();

        console.log(
            "QUIZ RESPONSE:",
            data
        );

        quizData =
            data.quiz || [];

        if (
            !quizData ||
            quizData.length === 0
        ) {

            alert(
                "Could not generate quiz. Try another topic."
            );

            return;
        }

        // -------------------------------------------------
        // Use topic returned by backend
        // -------------------------------------------------

        const finalTopic =
            data.topic ||
            topic ||
            "Selected Topic";

        renderQuiz(
            finalTopic,
            type
        );

    } catch (error) {

        console.error(
            "Quiz generation error:",
            error
        );

        alert(
            "❌ Error generating quiz"
        );

    } finally {

        document.getElementById(
            "quiz-loading"
        ).style.display = "none";
    }
}


function renderQuiz(topic, type) {

    document.getElementById("quiz-setup").style.display     = "none";
    document.getElementById("quiz-questions").style.display = "block";
    document.getElementById("quiz-meta").innerText =
        `Topic: ${topic} • ${quizData.length} Questions`;

    let container = document.getElementById("questions-container");
    container.innerHTML = "";

    quizData.forEach((q, i) => {

        let html = `<div class="quiz-question" style="margin-bottom:24px;
                        padding:16px; background:#f9f9f9; border-radius:10px;">
                        <p style="font-weight:bold; margin-bottom:10px;">
                            Q${i + 1}. ${q.question}
                        </p>`;

        if (q.type === "mcq") {
            Object.entries(q.options).forEach(([key, val]) => {
                html += `
                    <label style="display:block; margin:6px 0; cursor:pointer;">
                        <input type="radio" name="q${i}" value="${key}"
                               style="margin-right:8px;">
                        <strong>${key}.</strong> ${val}
                    </label>`;
            });

        } else if (q.type === "truefalse") {
            html += `
                <label style="margin-right:20px; cursor:pointer;">
                    <input type="radio" name="q${i}" value="True"
                           style="margin-right:6px;"> True
                </label>
                <label style="cursor:pointer;">
                    <input type="radio" name="q${i}" value="False"
                           style="margin-right:6px;"> False
                </label>`;

        } else if (q.type === "shortanswer") {
            html += `
                <input type="text" id="short-${i}"
                       placeholder="Type your answer..."
                       style="width:100%; padding:8px; border:1px solid #ddd;
                              border-radius:6px; font-size:14px;"/>`;
        }

        html += `</div>`;
        container.innerHTML += html;
    });
}

function submitQuiz() {

    let score  = 0;
    let review = "";

    quizData.forEach((q, i) => {

        let userAnswer = "";

        if (q.type === "mcq" || q.type === "truefalse") {
            let selected = document.querySelector(`input[name="q${i}"]:checked`);
            userAnswer = selected ? selected.value : "No answer";
        } else if (q.type === "shortanswer") {
            userAnswer = document.getElementById(`short-${i}`)?.value.trim() || "No answer";
        }

        let correct = userAnswer.toLowerCase().trim() === q.answer.toLowerCase().trim();
        if (correct) score++;

        let borderColor = correct ? "#4CAF50" : "#f44336";

        review += `
            <div style="margin-bottom:20px; padding:14px;
                        border-left:4px solid ${borderColor};
                        background:#fafafa; border-radius:8px;">
                <p style="font-weight:bold; margin-bottom:10px;">
                    Q${i+1}. ${q.question}
                </p>`;

        // MCQ — show all options with highlights
        if (q.type === "mcq" && q.options) {
            Object.entries(q.options).forEach(([key, val]) => {

                let isCorrect  = key.toLowerCase() === q.answer.toLowerCase();
                let isSelected = key.toLowerCase() === userAnswer.toLowerCase();

                let bg     = "";
                let icon   = "";
                let weight = "normal";

                if (isCorrect) {
                    bg   = "background:#e6f9e6;";
                    icon = " ✅";
                    weight = "bold";
                }
                if (isSelected && !isCorrect) {
                    bg   = "background:#fde8e8;";
                    icon = " ❌";
                    weight = "bold";
                }

                review += `
                    <div style="padding:6px 10px; margin:4px 0;
                                border-radius:6px; ${bg} font-weight:${weight};">
                        <strong>${key}.</strong> ${val}${icon}
                    </div>`;
            });

        // True/False — show both options with highlights
        } else if (q.type === "truefalse") {
            ["True", "False"].forEach(option => {

                let isCorrect  = option.toLowerCase() === q.answer.toLowerCase();
                let isSelected = option.toLowerCase() === userAnswer.toLowerCase();

                let bg   = "";
                let icon = "";
                let weight = "normal";

                if (isCorrect) {
                    bg   = "background:#e6f9e6;";
                    icon = " ✅";
                    weight = "bold";
                }
                if (isSelected && !isCorrect) {
                    bg   = "background:#fde8e8;";
                    icon = " ❌";
                    weight = "bold";
                }

                review += `
                    <div style="padding:6px 10px; margin:4px 0;
                                border-radius:6px; ${bg} font-weight:${weight};">
                        ${option}${icon}
                    </div>`;
            });

        // Short answer — show user answer vs correct
        } else if (q.type === "shortanswer") {
            review += `
                <div style="padding:6px 10px; margin:4px 0; border-radius:6px;
                            background:${correct ? "#e6f9e6" : "#fde8e8"};">
                    Your answer: <strong>${userAnswer}</strong> ${correct ? "✅" : "❌"}
                </div>`;
            if (!correct) {
                review += `
                    <div style="padding:6px 10px; margin:4px 0;
                                border-radius:6px; background:#e6f9e6;">
                        Correct answer: <strong>${q.answer}</strong> ✅
                    </div>`;
            }
        }

        review += `</div>`;
    });

    // Show results screen
    document.getElementById("quiz-questions").style.display = "none";
    document.getElementById("quiz-results").style.display   = "block";

    let percent = Math.round((score / quizData.length) * 100);

    document.getElementById("score-display").innerText = `${score} / ${quizData.length}`;

    let message = percent >= 80 ? "🎉 Excellent work!" :
                  percent >= 50 ? "👍 Good effort, keep going!" :
                                  "📚 Review the material and try again!";

    document.getElementById("score-message").innerText  = message;
    document.getElementById("answers-review").innerHTML = review;
}

function retakeQuiz() {
    document.getElementById("quiz-setup").style.display    = "block";
    document.getElementById("quiz-questions").style.display = "none";
    document.getElementById("quiz-results").style.display   = "none";
    document.getElementById("quiz-topic").value = "";
}

async function checkStudyResult() {
    if (!currentStudySessionId) return;
    try {
        let res = await fetch(`${API_URL}/session-result/${currentStudySessionId}`,{
            headers: {
                "Authorization": `Bearer ${getToken()}`
            }
        });
        let data = await res.json();
        if (data.message) {
            showTutorSuggestion(data.message, data.action);
        }
    } catch (err) {
        console.log(err);
    }
}

function showTutorSuggestion(message, action) {
    let box = document.createElement("div");
    box.className = "tutor-popup";

    // If drowsy — show game options instead of generic popup
    if (action === "break" || currentEmotion === "drowsy") {
        box.innerHTML = `
            <p>😴 You seem drowsy! Wake up your brain with a game!</p>
            <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
                <button onclick="launchGame('hangman'); this.closest('.tutor-popup').remove()"
                    style="padding:8px; background:#2563eb; color:white;
                           border:none; border-radius:8px; cursor:pointer;">
                    🔤 Play Hangman
                </button>
                <button onclick="launchGame('crossword'); this.closest('.tutor-popup').remove()"
                    style="padding:8px; background:#1B6CA8; color:white;
                           border:none; border-radius:8px; cursor:pointer;">
                    ✏️ Play Crossword
                </button>
                <button onclick="this.closest('.tutor-popup').remove()"
                    style="padding:8px; background:#eee; border:none;
                           border-radius:8px; cursor:pointer; color:#555;">
                    I'm fine, continue
                </button>
            </div>
        `;
    } else {
        box.innerHTML = `
            <p>${message}</p>
            <div>
                <button onclick="handleTutorAction('${action}')">Yes</button>
                <button onclick="this.closest('.tutor-popup').remove()">Later</button>
            </div>
        `;
    }

    document.body.appendChild(box);
}

function handleTutorAction(action) {

    document.querySelectorAll(".tutor-popup").forEach(e => e.remove());

    if (action === "quiz") {
        startQuickQuiz();
    }
    else if (action === "simplify") {
        document.getElementById("user-input").value =
            "Can you explain that in simpler words?";
        sendMessage();
    }
    else if (action === "break") {
        addMessage("☕ Take a short break. Come back when ready.", "bot");
    }
    else {
        addMessage("How else can I help you?", "bot");
    }
}

let emoTutorCameraStarted = false;
async function startEmoTutorCamera() {
    const video = document.getElementById("video");
    if (!video || emoTutorCameraStarted) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        console.warn("Camera requires localhost or HTTPS. Open EmoTutor at http://localhost:8081/index.html.");
        return;
    }
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
        video.srcObject = stream;
        await video.play();
        emoTutorCameraStarted = true;
        console.log("EmoTutor camera started.");
    } catch (err) {
        console.error("Camera permission/startup failed:", err.name, err.message);
    }
}
window.addEventListener("DOMContentLoaded", startEmoTutorCamera);
setInterval(() => { void detectEmotionFromCamera(); }, 3000);

async function startQuickQuiz() {

    if (!currentSessionId) {

        alert(
            "No active learning session."
        );

        return;
    }

    try {

        // ---------------------------------------------
        // Get current session topics
        // ---------------------------------------------

        const response =
            await fetch(
                `${API_URL}/session/${currentSessionId}/topics`,
                {
                    headers: {
                        "Authorization":
                            `Bearer ${getToken()}`
                    }
                }
            );

        if (!response.ok) {

            throw new Error(
                "Could not load current topic."
            );
        }

        const data =
            await response.json();

        // ---------------------------------------------
        // Find current topic
        // ---------------------------------------------

        const currentTopic =
            data.topics?.find(
                topic => topic.is_current
            );

        if (!currentTopic) {

            alert(
                "You haven't started learning a topic yet."
            );

            return;
        }

        console.log(
            "Starting quick quiz on:",
            currentTopic.topic
        );

        // ---------------------------------------------
        // Generate quiz directly
        // ---------------------------------------------

        document.getElementById(
            "quiz-modal"
        ).style.display = "flex";

        document.getElementById(
            "quiz-setup"
        ).style.display = "none";

        document.getElementById(
            "quiz-questions"
        ).style.display = "none";

        document.getElementById(
            "quiz-results"
        ).style.display = "none";

        document.getElementById(
            "quiz-loading"
        ).style.display = "block";

        const quizResponse =
            await fetch(
                `${API_URL}/generate-quiz`,
                {
                    method: "POST",

                    headers: {
                        "Content-Type":
                            "application/json",

                        "Authorization":
                            `Bearer ${getToken()}`
                    },

                    body: JSON.stringify({

                        topic_id:
                            currentTopic.id,

                        session_id:
                            currentSessionId,

                        topic: null,

                        quiz_type: "mcq",

                        num_questions: 5,

                        use_pdf:
                            currentPdfId !== null
                    })
                }
            );

        if (!quizResponse.ok) {

            const errorText =
                await quizResponse.text();

            throw new Error(
                errorText
            );
        }

        const quizResult =
            await quizResponse.json();

        console.log(
            "QUICK QUIZ:",
            quizResult
        );

        quizData =
            quizResult.quiz || [];

        if (
            !quizData ||
            quizData.length === 0
        ) {

            alert(
                "Could not generate the quiz."
            );

            return;
        }

        renderQuiz(
            quizResult.topic ||
            currentTopic.topic,
            "mcq"
        );

    } catch (error) {

        console.error(
            "Quick quiz error:",
            error
        );

        alert(
            "❌ Could not start quiz."
        );

    } finally {

        document.getElementById(
            "quiz-loading"
        ).style.display = "none";
    }
}

// ========== GAME SYSTEM ==========

let hangmanWords    = [];
let hangmanIndex    = 0;
let hangmanWord     = "";
let hangmanGuessed  = [];
let hangmanWrong    = [];
let hangmanMaxWrong = 6;

let crosswordWords  = [];
let crosswordGrid   = [];
let crosswordCells  = {};

// ── Drowsy trigger ────────────────────────────────────────────
function triggerDrowsyGame() {
    document.getElementById("drowsy-popup").style.display = "block";
}

// ── Launch selected game ──────────────────────────────────────
async function launchGame(type) {

    document.getElementById("drowsy-popup").style.display = "none";

    if (!currentSessionId) {
        alert("No active learning session.");
        return;
    }

    try {

        // Get stored learning topics for this session
        const response = await fetch(
            `${API_URL}/session/${currentSessionId}/topics`,
            {
                headers: {
                    "Authorization": `Bearer ${getToken()}`
                }
            }
        );

        if (!response.ok) {
            throw new Error("Could not load learning topics.");
        }

        const data = await response.json();

        // Find the topic currently being studied
        const currentTopic = data.topics?.find(
            topic => topic.is_current
        );

        if (!currentTopic) {

            alert(
                "You haven't started learning a topic yet."
            );

            return;
        }

        console.log(
            "Launching game:",
            type,
            "Topic:",
            currentTopic.topic,
            "Topic ID:",
            currentTopic.id
        );

        // -------------------------------------------------
        // HANGMAN
        // -------------------------------------------------

        if (type === "hangman") {

            document.getElementById(
                "hangman-modal"
            ).style.display = "flex";

            await loadHangmanWords(
                currentTopic.topic,
                currentTopic.id
            );
        }

        // -------------------------------------------------
        // CROSSWORD
        // -------------------------------------------------

        else if (type === "crossword") {

            document.getElementById(
                "crossword-modal"
            ).style.display = "flex";

            await loadCrosswordWords(
                currentTopic.topic,
                currentTopic.id
            );
        }

    } catch (error) {

        console.error(
            "Failed to launch game:",
            error
        );

        alert(
            "❌ Could not start the game."
        );
    }
}

function closeGame(type) {
    document.getElementById(`${type}-modal`).style.display = "none";
}

// ══════════════════════════════════════════════════════════════
// HANGMAN
// ══════════════════════════════════════════════════════════════

async function loadHangmanWords(topic, topicId) {

    document.getElementById(
        "hangman-status"
    ).innerText = "⏳ Loading words...";

    document.getElementById(
        "hangman-word"
    ).innerText = "";

    document.getElementById(
        "hangman-keyboard"
    ).innerHTML = "";

    document.getElementById(
        "hangman-wrong"
    ).innerText = "";

    try {

        const res = await fetch(
            `${API_URL}/generate-hangman`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${getToken()}`
                },

                body: JSON.stringify({

                    topic: null,

                    session_id:
                        currentSessionId,

                    topic_id:
                        topicId,

                    use_pdf: true,

                    num_words: 5
                })
            }
        );

        if (!res.ok) {

            const errorText =
                await res.text();

            throw new Error(
                `HTTP ${res.status}: ${errorText}`
            );
        }

        const data =
            await res.json();

        console.log(
            "HANGMAN RESPONSE:",
            data
        );

        hangmanWords =
            data.words || [];

        hangmanIndex = 0;

        if (
            hangmanWords.length === 0
        ) {

            document.getElementById(
                "hangman-status"
            ).innerText =
                "❌ Could not load words.";

            return;
        }

        // Show topic to student
        document.getElementById(
            "hangman-status"
        ).innerText =
            `📚 Topic: ${data.topic}`;

        startHangmanWord();

    } catch (e) {

        console.error(
            "Hangman error:",
            e
        );

        document.getElementById(
            "hangman-status"
        ).innerText =
            "❌ Error loading words.";
    }
}

function startHangmanWord() {
    let wordObj     = hangmanWords[hangmanIndex];
    hangmanWord     = wordObj.word.toUpperCase();
    hangmanGuessed  = [];
    hangmanWrong    = [];

    document.getElementById("hangman-hint").innerText   = `💡 Hint: ${wordObj.hint}`;
    document.getElementById("hangman-status").innerText = "";
    document.getElementById("hangman-next").style.display = "none";
    document.getElementById("hangman-wrong").innerText  = "";

    drawHangman(0);
    renderHangmanWord();
    renderHangmanKeyboard();
}

function renderHangmanWord() {
    let display = hangmanWord.split("").map(l =>
        hangmanGuessed.includes(l) ? l : "_"
    ).join("  ");
    document.getElementById("hangman-word").innerText = display;
}

function renderHangmanKeyboard() {
    let keyboard = document.getElementById("hangman-keyboard");
    keyboard.innerHTML = "";

    "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").forEach(letter => {
        let btn = document.createElement("button");
        btn.innerText = letter;
        btn.style.cssText = `
            width:36px; height:36px; border:1px solid #ddd;
            border-radius:6px; cursor:pointer; font-size:13px;
            font-weight:bold; background:white;
            transition: all 0.2s;
        `;

        if (hangmanGuessed.includes(letter) || hangmanWrong.includes(letter)) {
            btn.disabled = true;
            btn.style.background = hangmanWrong.includes(letter) ? "#fde8e8" : "#e6f9e6";
            btn.style.color      = hangmanWrong.includes(letter) ? "#f44336" : "#4CAF50";
        }

        btn.addEventListener("click", () => guessHangmanLetter(letter));
        keyboard.appendChild(btn);
    });
}

function guessHangmanLetter(letter) {
    if (hangmanGuessed.includes(letter) || hangmanWrong.includes(letter)) return;

    if (hangmanWord.includes(letter)) {
        hangmanGuessed.push(letter);
    } else {
        hangmanWrong.push(letter);
    }

    drawHangman(hangmanWrong.length);
    renderHangmanWord();
    renderHangmanKeyboard();
    document.getElementById("hangman-wrong").innerText = hangmanWrong.join("  ");

    // Check win
    let allGuessed = hangmanWord.split("").every(l => hangmanGuessed.includes(l));
    if (allGuessed) {
        document.getElementById("hangman-status").innerText = "🎉 Correct! Well done!";
        document.getElementById("hangman-status").style.color = "#4CAF50";
        document.getElementById("hangman-next").style.display = "inline-block";
        return;
    }

    // Check loss
    if (hangmanWrong.length >= hangmanMaxWrong) {
        document.getElementById("hangman-status").innerText =
            `❌ The word was: ${hangmanWord}`;
        document.getElementById("hangman-status").style.color = "#f44336";
        document.getElementById("hangman-next").style.display = "inline-block";
        // Disable all keys
        document.querySelectorAll("#hangman-keyboard button").forEach(b => b.disabled = true);
    }
}

function nextHangmanWord() {
    hangmanIndex++;
    if (hangmanIndex >= hangmanWords.length) {
        document.getElementById("hangman-status").innerText = "🏆 You completed all words!";
        document.getElementById("hangman-next").style.display = "none";
        document.getElementById("hangman-keyboard").innerHTML = "";
        document.getElementById("hangman-word").innerText = "";
        return;
    }
    startHangmanWord();
}

// ── Hangman Drawing ───────────────────────────────────────────
function drawHangman(wrong) {
    let canvas = document.getElementById("hangman-canvas");
    let ctx    = canvas.getContext("2d");
    ctx.clearRect(0, 0, 200, 200);
    ctx.strokeStyle = "#2E4057";
    ctx.lineWidth   = 3;
    ctx.lineCap     = "round";

    // Gallows
    ctx.beginPath();
    ctx.moveTo(20, 190); ctx.lineTo(180, 190); // base
    ctx.moveTo(60, 190); ctx.lineTo(60, 20);   // pole
    ctx.moveTo(60, 20);  ctx.lineTo(130, 20);  // top
    ctx.moveTo(130, 20); ctx.lineTo(130, 45);  // rope
    ctx.stroke();

    if (wrong < 1) return;
    // Head
    ctx.beginPath();
    ctx.arc(130, 60, 15, 0, Math.PI * 2);
    ctx.stroke();

    if (wrong < 2) return;
    // Body
    ctx.beginPath();
    ctx.moveTo(130, 75); ctx.lineTo(130, 130);
    ctx.stroke();

    if (wrong < 3) return;
    // Left arm
    ctx.beginPath();
    ctx.moveTo(130, 90); ctx.lineTo(105, 115);
    ctx.stroke();

    if (wrong < 4) return;
    // Right arm
    ctx.beginPath();
    ctx.moveTo(130, 90); ctx.lineTo(155, 115);
    ctx.stroke();

    if (wrong < 5) return;
    // Left leg
    ctx.beginPath();
    ctx.moveTo(130, 130); ctx.lineTo(105, 160);
    ctx.stroke();

    if (wrong < 6) return;
    // Right leg
    ctx.beginPath();
    ctx.moveTo(130, 130); ctx.lineTo(155, 160);
    ctx.stroke();
}

// ══════════════════════════════════════════════════════════════
// CROSSWORD
// ══════════════════════════════════════════════════════════════

const GRID_SIZE = 15;

async function loadCrosswordWords(topic, topicId) {

    document.getElementById(
        "crossword-grid"
    ).innerHTML =
        "⏳ Generating crossword...";

    document.getElementById(
        "crossword-across"
    ).innerHTML = "";

    document.getElementById(
        "crossword-down"
    ).innerHTML = "";

    document.getElementById(
        "crossword-result"
    ).innerText = "";

    try {

        const res = await fetch(
            `${API_URL}/generate-crossword`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${getToken()}`
                },

                body: JSON.stringify({

                    topic: null,

                    session_id:
                        currentSessionId,

                    topic_id:
                        topicId,

                    use_pdf: true,

                    num_words: 6
                })
            }
        );

        if (!res.ok) {

            const errorText =
                await res.text();

            throw new Error(
                `HTTP ${res.status}: ${errorText}`
            );
        }

        const data =
            await res.json();

        console.log(
            "CROSSWORD RESPONSE:",
            data
        );

        crosswordWords =
            data.words || [];

        if (
            crosswordWords.length === 0
        ) {

            document.getElementById(
                "crossword-grid"
            ).innerHTML =
                "❌ Could not generate crossword.";

            return;
        }

        buildCrossword();

    } catch (e) {

        console.error(
            "Crossword error:",
            e
        );

        document.getElementById(
            "crossword-grid"
        ).innerHTML =
            "❌ Error loading crossword.";
    }
}

function buildCrossword() {
    // Init empty grid
    crosswordGrid = Array(GRID_SIZE).fill(null).map(() => Array(GRID_SIZE).fill(null));
    crosswordCells = {};

    let placed  = [];
    let across  = [];
    let down    = [];
    let clueNum = 1;

    crosswordWords.forEach((item, idx) => {
        let word = item.word.toUpperCase();
        let placed_word = false;

        if (placed.length === 0) {
            // Place first word horizontally in center
            let row = Math.floor(GRID_SIZE / 2);
            let col = Math.floor((GRID_SIZE - word.length) / 2);
            placeWord(word, row, col, "across");
            across.push({ num: clueNum, clue: item.clue, word });
            placed.push({ word, row, col, dir: "across" });
            clueNum++;
            placed_word = true;

        } else {
            // Try to intersect with already placed words
            for (let p of placed) {
                for (let pi = 0; pi < p.word.length; pi++) {
                    for (let wi = 0; wi < word.length; wi++) {
                        if (p.word[pi] !== word[wi]) continue;

                        let row, col, dir;

                        if (p.dir === "across") {
                            // Place new word down
                            row = p.row - wi;
                            col = p.col + pi;
                            dir = "down";
                        } else {
                            // Place new word across
                            row = p.row + pi;
                            col = p.col - wi;
                            dir = "across";
                        }

                        if (canPlace(word, row, col, dir)) {
                            placeWord(word, row, col, dir);
                            if (dir === "across") {
                                across.push({ num: clueNum, clue: item.clue, word });
                            } else {
                                down.push({ num: clueNum, clue: item.clue, word });
                            }
                            placed.push({ word, row, col, dir });
                            clueNum++;
                            placed_word = true;
                            break;
                        }
                    }
                    if (placed_word) break;
                }
                if (placed_word) break;
            }

            // If couldn't intersect, place independently
            if (!placed_word) {
                for (let r = 2; r < GRID_SIZE - 2; r++) {
                    for (let c = 2; c < GRID_SIZE - word.length - 1; c++) {
                        if (canPlace(word, r, c, "across")) {
                            placeWord(word, r, c, "across");
                            across.push({ num: clueNum, clue: item.clue, word });
                            placed.push({ word, row: r, col: c, dir: "across" });
                            clueNum++;
                            placed_word = true;
                            break;
                        }
                    }
                    if (placed_word) break;
                }
            }
        }
    });

    renderCrosswordGrid(placed, across, down);
}

function canPlace(word, row, col, dir) {
    for (let i = 0; i < word.length; i++) {
        let r = dir === "down"   ? row + i : row;
        let c = dir === "across" ? col + i : col;

        if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return false;

        let cell = crosswordGrid[r][c];
        if (cell !== null && cell !== word[i]) return false;
    }
    return true;
}

function placeWord(word, row, col, dir) {
    for (let i = 0; i < word.length; i++) {
        let r = dir === "down"   ? row + i : row;
        let c = dir === "across" ? col + i : col;
        crosswordGrid[r][c] = word[i];
    }
}

function renderCrosswordGrid(placed, across, down) {
    // Find bounding box
    let minR = GRID_SIZE, maxR = 0, minC = GRID_SIZE, maxC = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
            if (crosswordGrid[r][c] !== null) {
                minR = Math.min(minR, r);
                maxR = Math.max(maxR, r);
                minC = Math.min(minC, c);
                maxC = Math.max(maxC, c);
            }
        }
    }

    // Clue numbers map
    let clueNums = {};
    [...across, ...down].forEach(item => {
        placed.forEach(p => {
            if (p.word === item.word) {
                let key = `${p.row},${p.col}`;
                clueNums[key] = item.num;
            }
        });
    });

    let table = document.createElement("table");
    table.style.cssText = "border-collapse:collapse; margin:0 auto;";

    crosswordCells = {};

    for (let r = minR; r <= maxR; r++) {
        let tr = document.createElement("tr");
        for (let c = minC; c <= maxC; c++) {
            let td = document.createElement("td");
            td.style.cssText = `
                width:34px; height:34px; border:1px solid #ccc;
                position:relative; padding:0;
                background: ${crosswordGrid[r][c] !== null ? "white" : "#2E4057"};
            `;

            if (crosswordGrid[r][c] !== null) {
                // Clue number label
                let key = `${r},${c}`;
                if (clueNums[key]) {
                    let num = document.createElement("span");
                    num.innerText = clueNums[key];
                    num.style.cssText = `
                        position:absolute; top:1px; left:2px;
                        font-size:9px; color:#666; line-height:1;
                    `;
                    td.appendChild(num);
                }

                // Input cell
                let input = document.createElement("input");
                input.maxLength = 1;
                input.dataset.answer = crosswordGrid[r][c];
                input.style.cssText = `
                    width:100%; height:100%; border:none; outline:none;
                    text-align:center; font-size:16px; font-weight:bold;
                    text-transform:uppercase; background:transparent;
                    cursor:pointer; caret-color:#2563eb;
                `;
                input.addEventListener("input", () => {
                    input.value = input.value.toUpperCase().slice(-1);
                });
                td.appendChild(input);
                crosswordCells[`${r},${c}`] = input;
            }

            tr.appendChild(td);
        }
        table.appendChild(tr);
    }

    document.getElementById("crossword-grid").innerHTML = "";
    document.getElementById("crossword-grid").appendChild(table);

    // Render clues
    let acrossDiv = document.getElementById("crossword-across");
    let downDiv   = document.getElementById("crossword-down");

    acrossDiv.innerHTML = across.map(a =>
        `<p style="font-size:13px; margin:4px 0;">
            <strong>${a.num}.</strong> ${a.clue}
        </p>`
    ).join("");

    downDiv.innerHTML = down.map(d =>
        `<p style="font-size:13px; margin:4px 0;">
            <strong>${d.num}.</strong> ${d.clue}
        </p>`
    ).join("");
}

function checkCrossword() {
    let total   = 0;
    let correct = 0;

    Object.entries(crosswordCells).forEach(([key, input]) => {
        total++;
        let userVal = input.value.toUpperCase();
        let answer  = input.dataset.answer;

        if (userVal === answer) {
            correct++;
            input.style.color      = "#4CAF50";
            input.style.background = "#e6f9e6";
        } else {
            input.style.color      = "#f44336";
            input.style.background = "#fde8e8";
        }
    });

    let percent = Math.round((correct / total) * 100);
    let msg     = percent === 100 ? "🎉 Perfect! All correct!" :
                  percent >= 60   ? `👍 ${correct}/${total} correct! Keep going!` :
                                    `📚 ${correct}/${total} correct. Try again!`;

    document.getElementById("crossword-result").innerText = msg;
}

function openGamePicker() {
    // Reuse the same showTutorSuggestion game popup
    if (!document.querySelector(".tutor-popup")) {
        showTutorSuggestion("drowsy", "break");
    } else {
        // If already open, remove and reopen
        document.querySelectorAll(".tutor-popup").forEach(e => e.remove());
        showTutorSuggestion("drowsy", "break");
    }
}

// ⬇ Export the conversation as a text file
function downloadChat(){
    let text=document.getElementById("chat-box").innerText;
    let blob=new Blob([text],{type:"text/plain"});
    let a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="StudySession.txt";
    a.click();
}

// 🗑 Reset the chat back to the welcome screen
function clearChat(){
    document.getElementById("chat-box").innerHTML=`
    <div class="welcome">
        <h2>Hello! I'm your AI Tutor</h2>
        <p>I detect how you're feeling and adapt explanations.</p>
    </div>
    `;
}

function openSessions() {
    const chatBox = document.getElementById("chat-box");
    chatBox.scrollTop = chatBox.scrollHeight;
}

function toggleTheme() {
    document.body.classList.toggle("dark-mode");
}

function logoutUser() {
    if (!confirm("Do you want to logout?"))
        return;
    localStorage.removeItem("token");
    localStorage.removeItem("name");
    localStorage.removeItem("lastSession");
    clearChat();
    window.location.href = "login.html";
}

async function openSession(sessionId) {

    try {

        resetVisualLesson();
        currentSessionId = sessionId;

        localStorage.setItem(
            "lastSession",
            sessionId
        );

        const response = await fetch(
            `${API_URL}/session/${sessionId}`,
            {
                headers: {
                    Authorization:
                        `Bearer ${getToken()}`
                }
            }
        );

        if (!response.ok) {
            throw new Error(
                "Failed to load session"
            );
        }

        const data = await response.json();

        // ---------------------------------------------
        // Restore PDF attached to this conversation
        // ---------------------------------------------

        if (data.pdf) {

            currentPdfId = data.pdf.id;

            console.log(
                "Session PDF:",
                data.pdf.filename
            );

        } else {

            currentPdfId = null;
        }

        // ---------------------------------------------
        // Restore messages
        // ---------------------------------------------

        const chatBox =
            document.getElementById(
                "chat-box"
            );

        chatBox.innerHTML = "";

        const messages =
            data.messages || [];

        messages.forEach(chat => {

            addMessage(
                chat.question,
                "user"
            );

            const id =
                addTypingIndicator();

            updateMessage(
                id,
                chat.answer,
                chat.answer
            );
        });

        chatBox.scrollTop =
            chatBox.scrollHeight;

        console.log(
            "Opened session:",
            sessionId,
            "PDF:",
            currentPdfId
        );

    } catch (error) {

        console.error(
            "Failed to open session:",
            error
        );

        alert(
            "Could not load this conversation."
        );
    }
}


async function deleteSession(sessionId, event) {
    event.stopPropagation();
    if (!confirm("Delete this chat?"))
        return;
    await fetch(`${API_URL}/session/${sessionId}`, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${getToken()}`
        }
    });

    if (currentSessionId == sessionId) {
        resetVisualLesson();
        currentSessionId = null;
        localStorage.removeItem("lastSession");
        clearChat();
    }
    loadSessions();
}

async function searchChats(){
    let keyword = document
        .getElementById("search-chat")
        .value
        .trim();
    if(keyword===""){
        loadSessions();
        return;
    }
    const res = await fetch(
        `${API_URL}/session/search/${keyword}`,
        {
            headers:{
                Authorization:`Bearer ${getToken()}`
            }
        }
    );
    const sessions = await res.json();
    const container = document.getElementById("sessions-container");
    container.innerHTML="";
    sessions.forEach(session=>{
        container.innerHTML += `
            <div class="session-item"
                 onclick="openSession(${session.id})">
                <strong>${session.title}</strong><br>
                <small>${session.created_at}</small>
            </div>
        `;
    });
}

async function generateNotes() {
    if (!currentSessionId) {
        alert("No chat available.");
        return;
    }
    try {
        let res = await fetch(
            `${API_URL}/notes/${currentSessionId}`,
            {
                headers: {
                    Authorization: `Bearer ${getToken()}`
                }
            }
        );
        let data = await res.json();
        console.log(data.notes);
        showNotesModal(data.notes);
    } catch (err) {
        console.log(err);
    }
}

function showNotesModal(notes) {
    document.getElementById("notes-content").innerHTML =
        marked.parse(notes);
    document.getElementById("notes-modal").style.display = "flex";
}

function closeNotesModal() {
    document.getElementById("notes-modal").style.display = "none";
}

async function downloadNotesPDF() {
    const { jsPDF } = window.jspdf;
    const element = document.getElementById("notes-content");
    const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true
    });
    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF("p", "mm", "a4");
    const pageWidth = 210;
    const pageHeight = 297;
    const imgWidth = pageWidth;
    const imgHeight = canvas.height * imgWidth / canvas.width;
    let heightLeft = imgHeight;
    let position = 0;
    pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;
    while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(
            imgData,
            "PNG",
            0,
            position,
            imgWidth,
            imgHeight
        );
        heightLeft -= pageHeight;
    }
    pdf.save("Study_Notes.pdf");
}

async function loadPDFs() {
    const res = await fetch(`${API_URL}/pdfs`, {
        headers: {
            Authorization: `Bearer ${getToken()}`
        }
    });
    const pdfs = await res.json();
    const container = document.getElementById("pdf-list");
    container.innerHTML = "";
    pdfs.forEach(pdf => {
        container.innerHTML += `
            <div class="pdf-item"
                 onclick="selectPDF(${pdf.id}, '${pdf.filename}')">
                📄 ${pdf.filename}
            </div>
        `;
    });
}

async function selectPDF(id, filename) {

    console.log(
        "Selecting PDF:",
        id,
        filename
    );

    try {

        // Create a NEW conversation attached to this PDF
        await createNewSession(id);

        console.log(
            "PDF chat session created:",
            currentSessionId
        );

        alert(
            `📄 ${filename} selected`
        );

    } catch (error) {

        console.error(
            "Failed to select PDF:",
            error
        );

        alert(
            "Could not open PDF chat."
        );
    }
}

//===========================================
