#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
export PORT
if command -v lsof >/dev/null && lsof -tiTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT already has a listener. Stop the existing Nexus server first (Ctrl+C), then retry. No process was killed."
  exit 1
fi
if ! curl --silent --fail --max-time 5 http://127.0.0.1:11434/api/tags >/dev/null; then
  echo "Local Ollama is not responding. Start Ollama first."
  exit 1
fi
export AI_PROVIDER=ollama
export AI_MODEL="${AI_MODEL:-qwen3:4b}"
export NEXUS_EMBEDDING_MODEL="${NEXUS_EMBEDDING_MODEL:-nomic-embed-text:latest}"
export NEXUS_VOICE_MODEL="${NEXUS_VOICE_MODEL:-qwen3:1.7b}"
export AI_INPUT_PRICE_PER_MILLION=0
export AI_OUTPUT_PRICE_PER_MILLION=0
echo "Nexus local model: $AI_MODEL; embeddings: $NEXUS_EMBEDDING_MODEL"
echo "Voice model: $NEXUS_VOICE_MODEL"
if [[ -z "${NEXUS_VISION_MODEL:-}" ]] && command -v ollama >/dev/null && ollama list | grep -q '^moondream:latest[[:space:]]'; then
  export NEXUS_VISION_MODEL=moondream:latest
fi
if [[ -z "${NEXUS_WHISPER_MODEL:-}" ]] && [[ -f "$HOME/.nexus-models/ggml-base.bin" ]]; then
  export NEXUS_WHISPER_MODEL="$HOME/.nexus-models/ggml-base.bin"
fi
echo "Whisper model: ${NEXUS_WHISPER_MODEL:-not configured}"
echo "Vision model: ${NEXUS_VISION_MODEL:-not configured}"
exec npm start
