import os
import requests
from dotenv import load_dotenv

load_dotenv()
API_KEY = os.getenv("ELEVENLABS_API_KEY")

class TTSUnavailable(Exception):
    pass

# Reset on backend restart after credits are replenished.
_quota_exhausted = False

def text_to_speech(text: str) -> bytes:
    global _quota_exhausted
    if _quota_exhausted or not API_KEY:
        raise TTSUnavailable("quota_exceeded" if _quota_exhausted else "not_configured")
    response = requests.post(
        "https://api.elevenlabs.io/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL",
        headers={"xi-api-key": API_KEY, "Content-Type": "application/json"},
        json={"text": text, "model_id": "eleven_multilingual_v2", "voice_settings": {"stability": 0.5, "similarity_boost": 0.5}},
        timeout=(5, 15),
    )
    if response.status_code != 200:
        if "quota_exceeded" in response.text:
            _quota_exhausted = True
            raise TTSUnavailable("quota_exceeded")
        raise RuntimeError(f"ElevenLabs HTTP {response.status_code}")
    if not response.content:
        raise RuntimeError("Empty audio response")
    return response.content
