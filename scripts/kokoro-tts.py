#!/usr/bin/env python3
"""Optional dedicated local Kokoro 82M TTS service.
Install kokoro, torch, numpy and model assets separately. Offline-only runtime.
"""
import os
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
import hmac
import io
import json
import re
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer
import numpy as np
from kokoro import KPipeline

TOKEN = os.environ.get("NEXUS_KOKORO_TOKEN", "")
PORT = int(os.environ.get("NEXUS_KOKORO_PORT", "9876"))
if not re.fullmatch(r"[A-Za-z0-9_-]{24,128}", TOKEN) or not 1024 <= PORT <= 65535:
    raise SystemExit("Configure local TTS token and port")
LANGUAGES = {"en-US": ("a", "af_heart"), "fr-FR": ("f", "ff_siwis"),
             "es-ES": ("e", "ef_dora"), "es-US": ("e", "ef_dora")}
PIPELINES = {}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # no transcripts, tokens or personal data
    def do_POST(self):
        try:
            if self.path != "/tts" or not hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + TOKEN):
                self.send_error(403)
                return
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 4096:
                self.send_error(413)
                return
            self.connection.settimeout(25)
            obj = json.loads(self.rfile.read(n))
            text, language = obj.get("text"), obj.get("language")
            if not isinstance(text, str) or not 0 < len(text) <= 480 or language not in LANGUAGES:
                self.send_error(400)
                return
            lang, voice = LANGUAGES[language]
            if lang not in PIPELINES:
                PIPELINES[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
            chunks, samples = [], 0
            for _, _, audio in PIPELINES[lang](text, voice=voice):
                data = audio.detach().cpu().numpy() if hasattr(audio, "detach") else np.asarray(audio)
                samples += len(data)
                if samples > 950000:
                    raise ValueError("audio output limit")
                chunks.append((np.clip(data, -1, 1) * 32767).astype("<i2").tobytes())
            if not chunks:
                raise ValueError("empty audio")
            output = io.BytesIO()
            with wave.open(output, "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(24000)
                wav.writeframes(b"".join(chunks))
            payload = output.getvalue()
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            try:
                self.send_error(502, "Local synthesis unavailable")
            except (BrokenPipeError, ConnectionResetError):
                pass

# One bounded engine worker; no arbitrary shell, external URL, or upload.
HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
