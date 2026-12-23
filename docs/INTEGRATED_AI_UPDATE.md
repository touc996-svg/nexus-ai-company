# Integrated AI update

This archive includes the original V2 handoff, memory update, and these incremental changes together. There are no new package dependencies, database migrations, secrets, existing account changes or remote publication in this release.

## Start local
Stop the existing Nexus process first (Ctrl+C in its terminal), then extract the full archive over the current source directory while retaining .nexus. Run `npm run check` and `bash scripts/start-local-ai.sh`. This script verifies port availability and local Ollama service reachability. It sets qwen3:4b, nomic-embed-text:latest, and zero local API billing rates. It never kills another process. Models must already be installed. Set AI_MODEL=qwen3:1.7b before the script to use a smaller model; this is a manual choice, not automatic routing.

## Changes
- Local Ollama calls have an extended, bounded 180-second timeout and explicit no-thinking request for Qwen3 (other providers retain 20 seconds). Structured output failures and timeouts now have sanitized error codes. No reasoning traces or secrets are logged.
- Mission Control displays persisted executive reports, actual citation titles/IDs, critic uncertainty and limitations. The evidence is not a calibrated probability of correctness; no invented confidence score.
- Browser conversation has four language choices, typed fallback, bounded transcript, the existing encrypted short-lived question history, utterance interruption, and suppression of speaker feedback. Browser speech recognition/synthesis availability and language support depend on the browser/OS; microphone may use the browser's speech service. This is turn-based speech, not a verified full-duplex streaming voice provider.
- Authorized managers can explicitly analyze an uploaded PNG/JPEG using a locally configured Ollama vision model. Set NEXUS_VISION_MODEL to an installed vision-capable model. Loopback-only request, image signature and size checks, owner/tenant checks before and after inference, encrypted retained model description. Results are labeled unverified and are never automatically promoted to knowledge. Audio and video uploads remain encrypted storage; no transcription or video inference is implemented by this change.
- Booking workflow rules may restrict approval task creation to appointments within 1–720 hours. No automatic external side effects.
- Existing evaluation/prompt improvement, human gate, cost budgets, tenant scoping, hybrid retrieval, graph, and operational files remain intact.

## External dependencies and unfinished work
- Existing Twilio webhook and consented call paths are present; actual telephony requires real credentials, HTTPS webhooks, a number, provider setup and live authorized testing. No live call or 24/7 staffed operation is claimed.
- Full duplex voice, audio/video model inference, persistent vector indexing, broader agent-profile mapping, richer workflows, memory encryption, comprehensive learning/model optimization, and production rollout remain outstanding. No physical biometric verification or cloud production deployment.
- Existing V2 maintenance warning: do not rotate populated database encryption keys until all newer encrypted tables are covered by the rotation routine. Preserve .nexus and keys.
- This is a source release and not a production readiness/compliance attestation.

Verification: 63 tests passed; zero failed; one virtual-WebAuthn test skipped (browser unavailable in this run). Includes fixture vision and workflow tests. TypeScript, static infrastructure checks and shell syntax pass. New browser audio interactions and real vision inference were not tested on user hardware.
