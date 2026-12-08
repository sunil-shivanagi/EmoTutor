
import os
import sys
import tempfile
import threading

from huggingface_hub import snapshot_download

MODEL_ID = "sulabhkatiyar/indic-tiny-tts-english"

_tts_model = None
_model_lock = threading.Lock()
_inference_lock = threading.Lock()


def get_tts_model():
    global _tts_model

    if _tts_model is None:
        with _model_lock:
            if _tts_model is None:
                model_dir = snapshot_download(
                    repo_id=MODEL_ID,
                    ignore_patterns=["onnx/*"]
                )

                if model_dir not in sys.path:
                    sys.path.insert(0, model_dir)

                from indic_tiny_tts import TinyTTS

                _tts_model = TinyTTS.from_pretrained(
                    MODEL_ID,
                    device="cpu"
                )

    return _tts_model


def text_to_speech(text: str, voice: str = "female") -> bytes:
    if voice not in ("male", "female"):
        raise ValueError("Voice must be 'male' or 'female'")

    if not text or not text.strip():
        raise ValueError("Text cannot be empty")

    model = get_tts_model()

    with _inference_lock:
        audio = model.synthesize(
            text,
            voice=voice
        )

        with tempfile.TemporaryDirectory() as temp_dir:
            audio_path = os.path.join(temp_dir, "speech.wav")
            model.save_wav(audio, audio_path)

            with open(audio_path, "rb") as audio_file:
                return audio_file.read()
