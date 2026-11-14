# EmoTutor Scribe Whiteboard — Prototype v2

This revision changes the whiteboard from an image-search-first panel to a curated scribe-style drawing lesson. It includes progressive SVG path drawing and segmented browser narration for two Class 10 Science topics: **Photosynthesis** and **Reflex Arc**. It intentionally does not fall back to unrelated Wikimedia images when a topic is not yet supported.

## Run
1. Extract this archive into a new folder; keep your current project as a backup.
2. Copy `backend/.env.example` to `backend/.env` and configure your own keys. Never share `.env`.
3. From the folder containing `docker-compose.yml`, run `docker compose up -d --build`.
4. In a second terminal, run `cd frontend` then `npx http-server`.
5. Sign in and ask the tutor to explain Photosynthesis or Reflex Arc. The whiteboard mounts the relevant scribe lesson. Press **Play lesson**.

## Scope and limitations
- Diagram components are authored SVG paths, not generated on the fly. Each narration segment reveals corresponding parts of the diagram.
- This version uses browser speech synthesis for the scribe demo. It does **not yet** synchronize to the existing generated EmoTutor audio track; that requires integrating the actual audio timing/segments from the chat/TTS flow.
- Only Photosynthesis and Reflex Arc are currently implemented. Other questions keep the normal chat working and show a clear message instead of unrelated images.
- This is a prototype and should be tested in the user's browser and environment before treating it as production-ready.
