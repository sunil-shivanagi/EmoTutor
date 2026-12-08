
import io
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.services.tts_service import text_to_speech

router = APIRouter()


class TTSRequest(BaseModel):
    text: str
    voice: Literal["male", "female"] = "female"


@router.post("/tts")
def tts(request: TTSRequest):
    try:
        audio_bytes = text_to_speech(
            request.text,
            request.voice
        )

    except Exception as exc:
        print("TTS route error:", type(exc).__name__)
        raise HTTPException(
            status_code=502,
            detail="Text-to-speech generation failed."
        ) from exc

    return StreamingResponse(
        io.BytesIO(audio_bytes),
        media_type="audio/wav",
        headers={
            "Content-Disposition": "inline; filename=tts.wav"
        }
    )
