# Voice intelligence (preserved V3)
```mermaid
flowchart LR
 M["Microphone / typed fallback"] --> ASR["Configured Sherpa / Whisper / browser ASR"]
 ASR --> G{"Exact authorized action command?"}
 G -->|yes| P["Prepared encrypted CRM/appointment/handoff action"]
 P --> MFA["Explicit confirmation and recent MFA"]
 MFA --> V3["Existing booking/CRM engine"]
 G -->|no| L["V3 local Ollama NDJSON dialogue"]
 L --> T["Kokoro loopback sentence WAV / installed voice"]
 T --> S["Audio playback / barge-in cancellation"]
 ASR --> LAT["Observed browser speech onset-to-final timing"]
 L --> LAT
 T --> LAT
```

Existing Batch 9 implementation supports bounded encrypted dialogue, actual microphone activity where available, first-token/first-audio/turn timing displays, abortable response/playback, voice action preview, manager/role and revision checks. Voice operations include create lead, handoff, assign, ETA, reschedule and cancel. See docs/V3_HANDOFF.md for exact configuration and command syntax. English/French/Spanish Kokoro mappings; Haitian Creole TTS is not supported/verified. Local ASR language and installed asset quality depend on actual models. Telephony routes are existing provider integrations; browser voice is not a telephone call, and sentence/turn streaming is not full-duplex. No new phone, model downloads or speech assets were provisioned. The command-level prior appointment smoke verifies database behavior, not acoustic recognition quality. Physical microphone, Apple Silicon performance, mobile autoplay and telephone credential validation remain production blockers.

Batch 10 reconciliation retains the existing voice paths. Streaming voice selects configured zero-rate Ollama with NEXUS_VOICE_MODEL (default local startup qwen2.5:3b, general AI qwen3:4b), reserves budget before sending, records actual routed model and starts latency measurement before the HTTP request. Natural Kokoro playback, Sherpa/Whisper and existing explicit appointment/CRM approval paths remain unchanged; local Python packages/model assets and microphones/speakers are not available here. PyTorch 2.6 compatibility is an operator prerequisite, not a validated hardware result.
