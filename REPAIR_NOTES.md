# EmoTutor repair notes

## Important: restore your private environment variables

The uploaded archive contained `backend/.env` with credentials. This repaired copy intentionally does not include those secrets. Create `backend/.env` from `backend/.env.example` and fill in your own values for `GROQ_API_KEY`, `ELEVENLABS_API_KEY`, `DATABASE_URL`, `SECRET_KEY`, and `ALGORITHM`. Rotate the Groq and ElevenLabs API keys that were in the uploaded archive before using them again.

## Start the backend

Open PowerShell terminal 1:

```powershell
cd path\to\EmoTutor\backend
python -m uvicorn app.main:app --reload
```

Check `http://127.0.0.1:8000/` and `http://127.0.0.1:8000/docs`.

## Start the frontend

Open PowerShell terminal 2:

```powershell
cd path\to\EmoTutor\frontend
npx http-server -p 8081
```

Open **http://localhost:8081/login.html** or **http://localhost:8081/index.html**. Do not use `http://192.168.x.x:8081` for camera access: browser camera permissions require a secure context, usually localhost or HTTPS.

## What was changed

- Reduced Groq chat/history and topic-analysis token usage to reduce TPM-limit failures.
- Made Groq failures return a clear HTTP error rather than saving an error string as if it were a tutor answer.
- Reduced AI drawing-plan output tokens and the explanation sent to the drawing endpoint.
- Added guards for unavailable camera APIs, camera readiness, and invalid canvas frames.
- Enabled the existing backend `/tts` route and changed the chat Listen button to request MP3 audio from it, with pause/resume controls.
- Matched the SVG drawing canvas to the 1000×420 planner coordinate system and made labels fade in when revealed.
- Removed duplicate drawing-library imports and an embedded test widget from the main page; loaded the drawing planner before the application script.

## Limits

The code changes cannot guarantee Groq or ElevenLabs service availability, account quota, API-key validity, browser camera permissions, or database connectivity. If a service still fails, check the backend terminal and browser Console for the actual HTTP error.
