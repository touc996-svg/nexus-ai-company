# OMEGA predictive conversational intelligence — engineering report

## Baseline and root cause

The reference baseline is the available nexus-latest-source.tar.gz archive (028) with the Dec 25 voice/reasoning patch already applied (029; 161-test suite). This incremental patch includes only new predictive voice changes. Apply to that patched source, not to the unpatched archive. Preserve the existing matching database and encryption key. No migration beyond 029 is needed. No dependencies or paid APIs were added.

Inspection showed the previous local capture used a fixed RMS threshold of 0.018, 450 ms quiet cutoff, 12-second total capture cap, 5-second initial silence timeout, and Sherpa server limit of 480,000 PCM bytes/25 seconds. Voice model generation was limited to 192 tokens; partial ASR text was displayed but never used for preparation. Headset interruption was triggered from final text, with exact substring echo suppression, not actual acoustic speaker identity. These behaviors can split a thought, stop a long utterance, or truncate a response; they do not establish real-world causes for every device or accent.

## Runtime data flow

    Local microphone (echo cancellation / noise suppression / gain control)
       -> RMS/noise-floor/onset and cadence tracking
       -> Sherpa streaming partial (English) or Whisper final / browser ASR
       -> incremental revision + competing intent hypotheses
       -> adaptive semantic endpoint / final review gate
       -> confirmed transcript only -> existing action preview or chat
                                          -> local model or deterministic calculator
                                          -> ordered speech queue

    Opt-in interim transcript -> debounced speculative preparation
       -> authenticated /api/voice/preview -> bounded lexical retrieval
       -> budgeted loopback Ollama JSON semantic inference (provisional only)
       -> optional deterministic computation -> opaque one-use ticket
       -> final text exact-match + reauthorization + current source version
       -> read-only evidence for confirmed generation (or exact calculation)
       -> stale/changed/expired ticket discarded; no speech or action from preview

The shared semantic module uses deterministic multilingual lexical/structural features, revision-aware alternatives, keywords, number/name-like entities, negation/constraint hints and correction cues. The hypotheses are uncalibrated scores, not confirmed intent or user facts; completion hints describe likely additional clause/operand/object, not generated verbatim sentence completions. It does not infer emotion, accent identity, nationality, ability, or sensitive traits. Language hints are token cues, not acoustic language identification. Lexical hints are now only fallback acoustic endpoint features. The opt-in local model supplies validated, provisional alternatives, constraints, correction and completeness estimates from partial text and authorized session context. Results are discarded on supersession; matching model advice may extend silence or force review, never shorten the acoustic wait.

The adaptive endpoint uses a noise floor, sustained onset (>120 ms), measured pause cadence, and partial-text completeness/cue hints. Default quiet window is 1.45 s, 1.8 s where no partial text is supplied, 3 s for likely incomplete/corrected text, adjusted by recent pause cadence up to 4.8 s; an explicit ending cue reduces it to 850 ms. Quiet during renewed speech does not immediately end the turn. Browser speech API retains browser-controlled endpoint behavior; there is no acoustic control over that fallback. A forced capture cap or an incomplete/low-confidence final transcript is **held for review**, rather than automatically sent. A user can edit and Send or Listen again; this is not seamless automatic concatenation across arbitrarily long pauses.

Streaming capture remains bounded at 60 seconds (Sherpa PCM server allowance 1,936,384 bytes including final frame; connection 85 seconds). Whisper full-buffer fallback is bounded at 28 seconds to respect existing media/API constraints. Initial no-speech capture stops at 12 seconds and recovery can restart. Audio is sent only to the workspace endpoint for local ASR; browser fallback has the existing separate consent warning. Whisper and browser paths do not guarantee incremental recognition. No silence decision is infallible; a user who pauses longer than the adaptive window may need to review the transcript. No speculative audio is generated. Default half-duplex prevents intentional capture during output; optional headset barge-in remains experimental and uses advancing interim and final ASR text/echo matching, not a tested acoustic interruption classifier.

## Speculative permissions, resource limits and privacy

Opt-in is off by default and selectable before Start. Each changed partial cancels obsolete client work, debounces 650 ms, max four requests per turn; exact confirmed text can consume one valid ticket. No response playback, confirmed assistant call, action draft, MCP, A2A or external business writes occur from a preview. Only the bounded semantic inference call is allowed. The server validates request schema, existing origin/CSRF conventions, cookie, user, active membership, tenant and connected voice session; enforces rate limit 16/minute/user, max four concurrent previews per server, 24 documents of bounded payload, 3 returned candidates, three-second best-effort retrieval deadline, plus bounded model inference and 64 cache entries. No speculative transcript or inference is persisted by NEXUS; provider usage and budget reservations are retained by existing billing controls. In-flight database statements are bounded by existing DB controls; cancellation is cooperative between reads, not a guarantee of hard query interruption.

The 15-second transient ticket binds a digest of the exact text, login cookie, tenant, uid and session ID. Cached candidate IDs/version and any pure calculation are not sent to the browser. A timer removes each entry on expiry. A confirmed request reauthenticates, reloads current authorized unchanged source versions under RLS, and treats document content as untrusted data. A changed transcript, revoked session, changed source version, expiry or reused ticket cannot authorize use of the speculative result. An abandoned ticket expires; it cannot be used by another identity. When enabled, semantic inference uses only a zero-priced loopback Ollama configuration; model calls are reserved/metered under existing plan and tenant limits. It cannot dispatch tools. Existing voice metering and local inference budget remain on confirmed turns; deterministic math can execute locally with no configured model. If the final transcript has an action or correction cue, the voice calculator does not guess the corrected operands. Existing business actions still require final transcript, explicit approval and existing MFA/permissions. Current app rejects an obsolete action-prepare response after cancellation.

The cache is in-process, not a shared distributed cache. On a multi-instance deployment another worker may miss the ticket and proceed with the normal confirmed generation route. The existing encrypted 0–8-turn, 5–60-minute working memory remains; Optional hierarchical mode derives recent turn text (user up to 2,000 and assistant up to 1,800 characters per turn) plus up to six source-linked older excerpts selected from at most 32 completed turns in the same retention window. No new historical preference tracking, summary store, or deletion policy is introduced. Confirmation after a change does not automatically reuse a prediction. No private model reasoning is exposed.

## Voice UI and operational settings

The existing Live Voice Center provides opt-in preparation state, unconfirmed competing hypotheses, token-based language cues, optional recognition confidence only when supplied by the actual recognizer, unfinished-speech review, microphone threshold selection, brief/normal/detailed response lengths (192/384/600 max streamed tokens), and 0.8/1/1.2 playback speed. Existing pause/resume/end/interrupt, measured ASR/first-token/first-audio latency, VAD meter, memory and action approval remain. No model calibration or emotion claim is displayed. Kokoro uses local audio playback rate; browser local TTS uses utterance rate. Language remains operator-selected for model/TTS compatibility.

Local install (macOS; from the already patched December 25 migration-029 baseline):

    git apply --check nexus-omega-predictive-incremental.patch
    git apply nexus-omega-predictive-incremental.patch
    npm ci
    npm run check
    npm run infra:verify
    npm test
    bash scripts/start-local-ai.sh

Create or preserve owner-only .env.local (chmod 600), existing database path and encryption key. Use the existing launcher, not inline secrets. See OMEGA_VOICE_REASONING_UPGRADE.md for model/speech configuration, lock recovery and local Python limitations. Ollama Qwen3:4b, Qwen2.5:3b, Whisper, Sherpa-ONNX, Kokoro and FFmpeg integrations are preserved. Start the configured services separately as documented. Do not regenerate keys or reset records. No deployment or paid usage was performed.

## Test and benchmark methodology

Run:

    node --import tsx --test tests/predictive-voice.test.ts
    node --import tsx scripts/predictive-benchmark.ts
    node --import tsx scripts/voice-evaluate.ts /path/to/private-consented-transcripts.json

The last command accepts a bounded JSON array of {id, group, reference, hypothesis, latencyMs?}, collected by the operator from actual permitted recordings/transcriptions: group labels must be supplied, never inferred from pronunciation. It computes edit-distance word/character error rates and optional mean measured latency; it does not record speech or automatically run a recognizer. Aggregate metrics use total error counts over total reference length. Use real consented clips, normalize reference/hypothesis consistently, and separately record engine/model/hardware/language/clip duration, actual time to first audio and interruptions. Avoid logging private transcript text beyond the secure evaluation workspace.

Historical lexical-only curated fixture metrics (not the model inference benchmark):
- 12/12 top-ranked intent and 12/12 expected intent among alternatives on a small, implementation-selected multilingual lexical fixture set. Not out-of-sample/general accuracy.
- 6/6 synthetic endpoint decisions, zero premature decisions among four incomplete-phrase samples.
- >40 seconds of synthetic frame processing without an old 12-second cutoff in the detector.
- Cancellation tests: superseded preparation aborted and ignored, exact final matched, revised final not reused.
- 1,000 semantic-only calls: measured p50 0.010655 ms, p95 0.042989 ms in the fixture run. Not audio-to-response latency.
- Database fixture: authorized scoped retrieval, other tenant rejected, exact ticket one-use, stale document version omitted, preview creates zero voice turns, confirmed deterministic math returned 125.0000.
- Real audio WER/CER, accent accuracy, missed/false acoustic interruption frequency, real semantic endpoint accuracy, first-audible latency, hardware utilization and extended session stability remain unmeasured. FFmpeg exists; Ollama/whisper-cli and Python sherpa_onnx/whisper/kokoro imports were not available here. No legally usable accent recordings supplied. Synthetic tests cannot establish real-world acoustic quality.

## Manual acceptance checklist

1. Use real local services and an authorized test tenant. Start voice with opt-in off; verify no preview network traffic. Stop, opt in, start; observe interim revisions and preparatory status, not audible responses.
2. Say a multi-clause question; pause 1–2 seconds after “because”, continue and confirm no reply precedes actual completion. Test corrections, late numerical/negative constraints, and explicit ending cue. Test pauses beyond adaptive bounds; verify review rather than auto-dispatch incomplete text.
3. Speak for 40–55 seconds using Sherpa, test hard capture limit. Confirm capped transcript is reviewable, not automatically executed. Test Whisper local fallback (28 seconds) and browser fallback separately.
4. Say “cancel appointment … actually do not cancel.” Verify provisional hypotheses change, no action is dispatched on partial speech, and confirmed draft only appears if existing exact action grammar matches. Change a partial after preparation; check no old result is spoken or replayed.
5. Test background noise, cough, pause and speaker playback in default half-duplex and optional headphone mode, including manual Interrupt. Verify no microphone reactivation after Pause/End, no overlap from stale events, and playback works at selected rate.
6. Test English, French, Spanish, Haitian Creole and code-switching with consented participants and supported models. Record actual WER/CER separately; never infer accent/identity from language hints. Assess unsupported language fallbacks.
7. Measure real end-to-end latency, memory retrieval, CPU/RAM and 30-minute session stability on Apple Silicon. Test disconnected services, expired session, revoked membership and two independent tenants; verify no source leakage.
8. Run secure local server startup and restart. Check database and existing workspace records preserved; no second embedded server can acquire lock.

## Incremental Dec 25 rebase
The reference Git tree is be24ba9052c830b5d5653dca131d0e3a6bc54578, reconstructed from the available migration-028 archive plus the saved Dec 25 voice/reasoning patch. Migration 029, authentication, computation and previous regression files are unchanged. The user's current local checkout was not accessible; verify applicability there before applying.

The application integrates real Ollama streaming /api/chat structured JSON semantic inference (384 token cap, 6.5-second timeout, existing model entitlement and usage accounting). Only loopback URLs and configured zero-priced Ollama are allowed for speculative speech; remote provider settings do not receive partial speech. Malformed, unavailable, cancelled or budget-denied inference falls back to lexical endpoint hints. It is not a response draft, tool selection authorization, or claimed prediction accuracy. Model advice can delay but never advance endpoint detection; matching revised partials are required. No extra migration or new persistent memory records are required. History is extracted from existing encrypted completed turns, with an opt-in older-episode layer and explicit per-session time and turn controls. Older snippets are marked historical data, not present instructions. Physical audio and LLM inference quality are not established by protocol fixtures.

Optional recognition cross-check retains a bounded audio buffer (28 seconds max) from the Sherpa stream for a second local Whisper decode, if configured. Any word-level disagreement is shown as an alternate transcript and held for explicit review, including changed numbers/negations. A missing streaming final can fall back to Whisper if a usable recording remains. No text correction model invents words. The conservative headset gate rejects overlapping playback text, short non-command noise, and repeated unchanged partials, accepting two advancing non-echo partials or a final distinct utterance. It is still lexical evidence, not acoustic speaker identification, and may miss real interruptions. Default half-duplex and manual Interrupt remain. No accent accuracy, real full-duplex, or natural conversation quality is claimed.
