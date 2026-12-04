import io
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from app.services.tts_service import text_to_speech, TTSUnavailable

router = APIRouter()

class TTSRequest(BaseModel):
    text: str

@router.post("/tts")
def tts(request: TTSRequest):
    try:
        audio_bytes = text_to_speech(request.text)
    except TTSUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        print("TTS route error:", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Text-to-speech provider failed.") from exc
    return StreamingResponse(io.BytesIO(audio_bytes), media_type="audio/mpeg", headers={"Content-Disposition": "inline; filename=tts.mp3"})
