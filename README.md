# EmoTutor

**An emotion-aware AI tutoring platform with interactive, narrated visual lessons.**

EmoTutor combines conversational tutoring, camera-based facial-state estimation, document-grounded learning and animated whiteboard explanations in a browser-based learning environment.

## Features

- Adaptive AI tutoring through Groq, with explanations tailored to the detected learning state.
- Facial-state classification using ResNet18 and separate eye-aspect-ratio (EAR) based drowsiness detection.
- PDF upload, semantic retrieval and document-grounded responses.
- Interactive whiteboard with two complementary visual engines: SVG and Doodle.
- Progressive diagram annotations, animated marker hand and synchronized narration with playback controls.
- AI-generated quizzes, Hangman, Crossword and study notes.
- Persistent chat sessions, learning topics and study sessions.
- JWT authentication, PostgreSQL persistence and Docker-based backend setup.

## Architecture

```mermaid
flowchart TD
    U[Student] --> F[Browser frontend]
    F --> A[FastAPI backend]
    A --> DB[(PostgreSQL)]
    A --> T[Adaptive tutor and Groq]
    A --> E[Facial-state and EAR analysis]
    A --> R[PDF extraction and semantic retrieval]
    R --> T
    E --> F
    T --> V[Visual routing]
    V --> S[SVG retrieval and analysis]
    V --> D[Doodle plan generation]
    S --> W[Interactive whiteboard]
    D --> W
    W --> F
    A --> N[Optional ElevenLabs TTS]
    N --> F
```

## Visual learning pipeline

```mermaid
flowchart TD
    Q[Question and tutor explanation] --> R[Visual router]
    R -->|Scientific structure| S[Curated or retrieved SVG]
    R -->|Process or simple concept| D[Structured Doodle plan]
    S --> I[SVG inventory and vision analysis]
    I --> P[Component-linked explanation plan]
    I -->|Unsuitable diagram or analysis failure| D
    P --> W[Step-by-step whiteboard]
    D --> W
    W --> H[Drawing hand and narration]
```

The SVG engine uses curated diagrams or retrieves candidate illustrations from Wikimedia Commons. It analyzes SVG elements and groups, maps explanation steps to identified components, and displays highlights, arrows and labels while preserving the original illustration.

The Doodle engine renders structured drawing actions into shapes, labels, arrows and connectors. Layout helpers support linear, branching and cyclic diagrams. Both engines share a whiteboard experience with progressive animation, narration, replay and a marker-hand overlay. The SVG hand traces selected annotations rather than recreating the original illustration.

Visual services include bounded requests, caching, duplicate-work reduction and rate-limit handling. When a suitable SVG cannot be prepared, the application can fall back to Doodle generation. External service quotas may still prevent generation.

## Adaptive tutoring and document retrieval

The emotion pipeline uses MediaPipe facial landmarks and OpenCV preprocessing. A two-output ResNet18 classifier estimates positive or negative facial states; EAR-based drowsiness detection is separate. These estimates are contextual signals, not reliable measurements of a student's internal emotions. The tutor adjusts explanation style using the available state and conversation context.

PDFs are extracted using PyMuPDF, cleaned, chunked and embedded using Sentence Transformers (`all-MiniLM-L6-v2`). Embeddings are stored in PostgreSQL, and NumPy similarity calculations retrieve relevant chunks for the tutor. FAISS is not the active retrieval engine.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | HTML, CSS, JavaScript, SVG.js, GSAP, Rough.js, Web Speech API |
| Backend | Python 3.11, FastAPI, Uvicorn, Pydantic, SQLAlchemy |
| AI | Groq API, GPT-OSS models, vision-assisted SVG analysis |
| Computer vision | PyTorch, TorchVision, ResNet18, MediaPipe, OpenCV |
| Retrieval | PyMuPDF, Sentence Transformers, NumPy |
| Persistence and auth | PostgreSQL, JWT, bcrypt |
| Speech | Browser SpeechSynthesis, optional ElevenLabs |
| Local deployment | Docker Compose |

## Repository structure

```text
EmoTutor/
  backend/
    app/
      auth/          Authentication and authorization
      models/        Database models and emotion model weights
      routes/        API endpoints
      services/      Tutor, retrieval, visual and speech services
      utils/         Shared utilities
      config.py      Environment configuration
      database.py    Database connection
      main.py        FastAPI application
    Dockerfile
    requirements.txt
  frontend/
    assets/          Curated diagrams and drawing hand assets
    index.html       Main learning interface
    script.js        Application and playback coordination
    doodle-engine.js
    doodle-planner.js
    svg-explainer.js
    whiteboard-hand.js
    style.css
    auth.js
    login.html
    signup.html
    login.css
  docker-compose.yml
  .gitignore
  README.md
```

## Getting started (local development)

Prerequisites: Git, Docker with Compose, Python or Node.js for serving the frontend, a modern browser, and a Groq API key. ElevenLabs is optional for backend speech generation. Internet access is needed for external AI services and frontend CDN dependencies.

### 1. Clone the repository

```bash
git clone https://github.com/sunil-shivanagi/EmoTutor.git
cd EmoTutor
```

### 2. Configure the backend

Create `backend/.env` locally with the following variables. Replace placeholders with your own values.

```dotenv
GROQ_API_KEY=your_groq_api_key
ELEVENLABS_API_KEY=
DATABASE_URL=postgresql://postgres:postgres@db:5432/emotutor
SECRET_KEY=replace_with_a_long_random_secret
ALGORITHM=HS256
```

The database URL above matches the current **local development** Compose defaults. The `db` hostname is used inside Docker; a backend running directly on the host needs its own reachable database hostname. URL-encode special characters in database passwords. For an existing database volume, use its actual configured password. Never commit `.env` or real credentials.

### 3. Start the backend and database

From the repository root:

```bash
docker compose up -d --build
docker compose logs -f backend
```

API documentation: http://localhost:8000/docs

### 4. Start the frontend

In a separate terminal, from the repository root:

```bash
cd frontend
python -m http.server 8081
```

Alternatively, run `npx http-server -p 8081` from `frontend/`.

Open http://localhost:8081/login.html, register or sign in, and allow camera access if you want adaptive facial-state features. Localhost or HTTPS is needed for browser camera access.

### 5. Try a visual lesson

Ask the tutor to explain the structure and function of a neuron, or to explain a simple algorithm using a flowchart. When a diagram is ready, open the whiteboard to view the narrated lesson.

## Limitations and deployment notes

- AI-generated explanations and diagrams may contain inaccuracies; they should be checked against reliable educational sources.
- Complex Doodle layouts can still have overlapping shapes or imperfect connector placement.
- Groq and ElevenLabs availability and account quotas affect generation. Browser speech availability depends on the device and browser.
- Facial-state estimation can be inaccurate and should not be used for consequential judgments about students.
- The Compose configuration is intended for local development, not public deployment. Before production use, replace default database credentials, restrict network exposure and CORS, disable development reload, use HTTPS and add appropriate resource limits and monitoring.
- Further work includes automated regression tests, stronger diagram layout, source citations for document-grounded answers and production deployment hardening.

## Third-party assets

Scientific diagrams and other third-party assets retain their respective licenses. Redistribution requires verification of each asset's original source, license and required attribution. Wikimedia Commons files have individual licensing terms.
