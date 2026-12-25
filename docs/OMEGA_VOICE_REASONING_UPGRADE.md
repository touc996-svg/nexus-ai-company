# OMEGA voice, computational intelligence and local operations

## Baseline and compatibility

The available authoritative archive is `nexus-latest-source.tar.gz`, schema 028. This consolidated replacement includes the previously delivered authentication/public-demo upgrade (029), rather than assuming the operator has applied it. It applies to a clean extraction of that archive. If the prior patch is already installed, build from a fresh extraction and use the existing backed-up database/key in the new checkout; do not reverse migrations or reset data. No additional schema version beyond 029 is required here: voice turns, agent result envelopes and versioned custom configuration already have tenant-scoped encrypted persistence and rotation. Historical voice rows are not deleted. No new dependency packages or paid services are required.

## Architecture

    Browser microphone -> local capture/VAD or browser ASR
      -> authenticated Sherpa WebSocket / cancellable Whisper HTTP
      -> session-scoped encrypted voice turns -> metered local Ollama
      -> streamed text -> sentence queue -> Kokoro WAV / local browser TTS
      -> completion/recovery gate -> next capture
    Manager / authorized agent task -> strict computation schema
      -> exact rational calculation -> independent numeric cross-check
      -> typed result + trace -> existing encrypted run / mission report
    Authorized published agent or manager step-up -> fixed Python dataset operation
      -> Linux bwrap namespaces + prlimit -> bounded JSON result
      -> unverified computation result (not general reasoning validation)

The voice capture state is bounded by an active session, pause, approval blocks, in-flight request, and playback state. Browser recognition and the default local path stop capture during playback, resume after the queue drains, and retry transient ASR failures with bounded exponential delays. Explicit Interrupt cancels generation and playback, Pause cancels and stops capture, Resume reopens it, End closes the authorized service session. Experimental headset mode permits local ASR during playback, waits for the final transcript and filters text resembling played audio. Acoustic echo cancellation, noise suppression, device hardware and language/model support determine actual quality. No claim of guaranteed acoustic echo elimination or instant full-duplex barge-in. A transient 409 voice_turn_active is retried only before new generation has started; business actions are never replayed. Existing action preparation/confirmation stays in place.

Streaming voice memory controls limit **context reuse** to 0–8 completed turns and 5–60 minutes, within the existing one-hour server session limit. The nonstreaming assistant fallback uses its existing bounded history token with an off switch, rather than the exact streaming turn/window controls. Voice records remain encrypted and stored under existing retention/maintenance policy; selecting zero does not erase historical audit records. Streaming recognition is English-only for the configured Sherpa adapter, Whisper is multilingual where the model supports it, browser recognition may use a remote service with consent, and Kokoro is restricted to configured English/French/Spanish voices. Haitian Creole recognition/voice quality is not independently verified. Local fallback TTS depends on installed browser/system voices.

## Computation and verification

POST `/api/compute` with the usual authenticated workspace headers. Manager-only; Python also requires recent administrative verification. Operations: `calculate`, `plan`, `verify`, `python`, `health`. Inputs are bounded and strictly validated. String decimals avoid binary float rounding prior to calculation. Exact reduced rational arithmetic uses integer fractions and half-away-from-zero rounding, independently checked by a separate IEEE-754 formula evaluation to a tolerance reflecting output rounding and floating-point precision. No arbitrary expression evaluation. Supported operations: add/subtract/multiply/divide, percent, growth, margin (revenue minus cost relative to revenue), ROI (return minus initial investment relative to investment), compound, revenue sequence, mean/variance statistics, compatible metric/time conversions. Use the OMEGA computation panel for editable JSON examples.

Example calculation body: `{"op":"calculate","input":{"operation":"revenue","values":["45000","57000","68000"]}}`. Exact results: period 1 growth 26.6667%, period 2 growth 19.2982%, cumulative 51.1111%, arithmetic mean monthly growth 22.9825%, next-period forecast 83628.07. Forecast uses unrounded growth and is conditional, not a guarantee or verified actual revenue.

Custom agents automatically choose deterministic computation for supported unambiguous arithmetic, recognized October/November/December revenue prompts, and strict calculation JSON. A bounded six-step independent calculation plan uses `{"tool":"calculator","steps":[{"id":"example","input":{"operation":"add","a":"1","b":"2"}}]}`. Each step must pass a usage/authorization gate. For Python, publish a version with `pythonEnabled:true` and send `{"tool":"python","input":{"operation":"summary","values":[1,2,3]}}`. Only the fixed supported dataset programs are available. Explicit MCP/connector grants retain the existing model/tool path; custom-agent workflows do not invoke arbitrary model-selected external tools. Incoming A2A custom runs use the same worker, version, quotas, revocation, and result envelope. The authorized persistent worker exposes `calculate(input)` and directly handles `precision` tasks with enabled configured profiles and active grant/lease. The existing swarm's analyst computes recognized objective inputs after model/agent reservations; report carries the canonical computed result separately from generated prose. Generated prose remains unverified. Existing MCP/A2A/connector security boundaries remain unchanged.

Structured verification identifies contradictory same-key assertions, absent required keys, mismatching canonical calculation results, and unsupported assertions. It does not prove natural-language correctness, validate arbitrary sources, establish external facts, or expose model reasoning. User assumptions are allowed and explicitly labeled. Numeric validation only applies to supported deterministic output values, never all model claims. Unsupported natural-language calculation requests are not silently equated with deterministic computations; general model output is marked unverified. User-visible traces record tool names, duration and status, not hidden thought or secrets.

## Python isolation

Disabled by default. On an explicitly configured Linux host with working unprivileged namespaces, use installed trusted `/usr/bin/bwrap`, `/usr/bin/prlimit`, `/usr/bin/python3`, and set `NEXUS_PYTHON_SANDBOX=1`. No general user code execution is exposed. Fixed Python programs accept strictly validated data (up to 500 finite values), summarize, perform linear forecasting or a simple ±10% scenario. No shell, dependency installation, URLs, or filesystem arguments. The process gets a scrubbed environment, its own namespaces (including network/PID), no inherited app/home/data mounts, readonly system interpreter/libraries, private bounded tmpfs, dropped capabilities, per-call 3s CPU/512 MiB address space/32 FDs/1 MiB file size/core disabled, 5s wall clock, max 32 KiB stdout and two global concurrent processes. Parent death handling and cancellation terminate the sandbox. Namespace failures close the tool rather than executing on the host. Do not store secrets under OS interpreter directories. This is a deliberately narrow data-analysis executor, not a general Python sandbox; arbitrary Python, Mac native isolation, full numerical validation of Python outputs, and hostile-code confinement testing are not provided. On macOS use the calculator directly; Python requires a properly provisioned Linux host/VM and testing there.

## Local installation and persistent configuration

Stop the server; back up existing DB and matching encryption key. Apply this replacement to the archive, then run:

    git apply --check nexus-omega-voice-reasoning.patch
    git apply nexus-omega-voice-reasoning.patch
    npm ci
    npm run check
    npm run infra:verify
    npm test
    npm run migrate
    bash scripts/start-local-ai.sh

Create an owner-only `.env.nexus-local` using an editor, not shell export commands:

    umask 077
    touch .env.nexus-local
    chmod 600 .env.nexus-local

Example non-secret settings to enter in the file:

    AI_PROVIDER=ollama
    AI_MODEL=qwen3:4b
    NEXUS_VOICE_MODEL=qwen2.5:3b
    AI_INPUT_PRICE_PER_MILLION=0
    AI_OUTPUT_PRICE_PER_MILLION=0
    OLLAMA_URL=http://127.0.0.1:11434
    EMAIL_FROM=onboarding@resend.dev

Enter actual existing secrets and existing absolute service/model paths privately (RESEND_API_KEY, NEXUS_DATA if previously configured, database URL/key for PostgreSQL, existing Kokoro and Sherpa settings). Do not copy sample keys, regenerate keys or enable paid services. `.env.nexus-local` is gitignored, never sourced as shell, not loaded in production and explicit process environment wins. Existing Render environment variables are unchanged. The desktop launcher supplies local default models after loading the file, and discovers the prior default Whisper model path and optional installed Moondream model when present. The launcher probes Ollama model inventory and Kokoro loopback reachability, checks executable/model path presence, and reports Resend configuration without sending mail. Existing voice services must be started separately using their existing instructions. The OMEGA diagnostics endpoint checks Ollama response and reports configuration/presence for other components; settings are not proof of a running speech service or successful email delivery.

Embedded database opens are guarded by the prior atomic directory lock, including separate processes. To recover a stale lock, only after verifying all backend/maintenance processes are stopped, run:

    node --import tsx scripts/recover-embedded-lock.ts --confirm-stopped

The utility refuses an alive or reused recorded PID and removes only the lock owner file and directory, never the DB/key. An ambiguous PID, missing owner or shared filesystem requires manual investigation. Start only one embedded instance. Use PostgreSQL for multi-instance hosted deployments. No backups, deployments or external provider actions were performed.

## Manual browser acceptance checklist

- Sign in with an authorized manager; visit Live Voice Center. Pick language and memory window, Start and consent to capture. Speak a question, listen to answer, ask a follow-up without pressing Listen again. Check transcript, measured mic level, first token/audio metrics and context continuity.
- Select Pause during speaking and confirm both capture and playback cease. Resume, then Interrupt during generation. Test consecutive turns, silence, unplug/replug microphone, unavailable Sherpa (Whisper fallback when configured), unavailable Kokoro, temporary network failure and End. Confirm approval drafts do not auto-confirm and no stale response changes active state.
- Default speaker playback should not be captured; test experimental headset mode with real acoustics and false positives. Test English/French/Spanish/Haitian Creole independently; do not infer language quality from a configured model name.
- Open OMEGA Computation & verification. Run the revenue example, inspect five expected outputs and verification status; try zero denominator, inconsistent units, contradictory claims, cancellation and service diagnostics.
- Publish an enabled custom agent, submit the financial prompt, wait for persistent completion, and inspect canonical output and data-part trace. Exhaust its call allowance, disable it, and check new execution fails. Use another tenant and verify no private data appears.
- Only on a supported Linux setup, enable Python and request summary with recent verification; confirm normal result, disabled tool rejection, and namespace/resource limits. Never enable arbitrary code.
- Restart the app from the existing database with private config; verify account, workspace, memory and existing agents remain available. Attempt a second embedded instance while running; it must fail safely.

## Validation

Actual results are recorded in V3_HANDOFF.md after the final validation run. Live microphone/speaker, installed language models, live providers, and production deployment are not proven by deterministic fixtures.

Rebased onto the December 25 archive; existing authentication, schema 029 and existing tests are unchanged. The dedicated local config avoids loading unrelated Neon configuration. Use npm run start:local for diagnostics. Full runtime tests have not been verified in this environment.
