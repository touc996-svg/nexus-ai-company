# Voice latency and turn control update

Apply on top of the integrated V2 archive. The patch replaces earlier manual edits to backend/ai.ts and app/command-center.tsx. No database migration or dependency change.

- Browser speech recognition now captures a single utterance with interim transcription. An automatic send toggle can be disabled for manual correction/confirmation. The listening state is visibly reported.
- The microphone stops during request processing and speech playback, then resumes afterwards. A synchronous in-flight gate prevents overlapping model calls. Explicit interruption stops speech, not an already dispatched request. A failed request now appears in the transcript.
- Voice requests select the configured small Ollama model (NEXUS_VOICE_MODEL defaults to qwen3:1.7b in the startup script); mission calls retain qwen3:4b. Voice output is limited to 384 generated tokens and the model is asked for concise spoken sentences. Matching lexical/graph evidence avoids the extra embedding call; otherwise hybrid retrieval remains available.
- This is utterance-based speech, not full duplex or streaming speech. The response remains structured and citation-validated before playback. Live token streaming before validation is intentionally not enabled. Browser/OS recognition and voices may vary; real latency and microphone behavior require operator verification.

Stop the running server, apply the ZIP over the project root, and run bash scripts/start-local-ai.sh. Existing accounts, keys and database are not part of the ZIP.

Verification: TypeScript passes; 64 tests passed, zero failed, one browser passkey test skipped. The new voice-model routing test uses a simulated Ollama response. Real microphone/TTS and end-to-end local latency are not verified in this environment.
