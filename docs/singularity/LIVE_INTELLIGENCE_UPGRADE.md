# Live Intelligence — recognition and grounded conversation increment

Baseline: dialog contrast correction applied (275 tests reported by the owner: 274 passed, 1 skipped); migration 031. No schema change, credentials, new paid dependencies, or production deployment.

## Runtime changes

- English streaming Zipformer previously won even when local Whisper was configured; cross-checking was disabled by default. Hybrid is now the default. The microphone recording is sent to the existing bounded local transcription API for a second independent transcript where available. Any normalized disagreement, empty verification result, verification failure or unavailable verification on a long captured turn requires explicit transcript review; it is never a vote that automatically confirms predicted speech. A single changed negation or number may be consequential.
- Accuracy-first mode selects Whisper alone when configured; Fast selects the streaming recognizer where available. Accuracy-first produces final-only transcripts, not streaming partials. The selected mode, actual engine and missing-engine notice are displayed. Browser recognition still requires the existing explicit consent. These are engine routing choices, not measured gains in word error rate.
- Confirmed voice turns now optionally retrieve bounded tenant-scoped current documents using lexical matching and indexed documented graph mentions even if speculative preparation is off. Retrieval runs only with a valid session and active membership, limits search to 24 recent bounded documents, and supplies at most three 4,000-character excerpts as untrusted reference data. No graph creation, external actions, new permissions, or unbounded model calls. Existing session memory, deterministic computation, approval gates, token reservation, audit, cancellation, encryption, and RLS remain in place. Document mentions are not factual verification.
- The existing local model receives a conversational instruction contract that encourages recognition of casual speech, greetings, contractions, code-switching, and contextual clarification rather than requiring formal questions. Brief spoken replies are the default; normal/detailed remain selectable. No scripted greeting responses or automatic correction of names, quantities, negations, or external actions.
- The voice stage recognizes qualified speaking/listening phase labels such as "Speaking (local Kokoro)" for styling. It still shows actual measured microphone energy, not fabricated meter activity. This is not a change to acoustic echo cancellation or a full-duplex guarantee.

## Local acceptance checklist

1. Stop the old server with Ctrl-C in its own terminal; verify port 3000 and 9876 are free before restarting with the existing `nexus-start`. Never delete an active embedded database lock.
2. Open the manager Live Voice Center. Under Conversation settings select Hybrid, language English, patient turn-taking, brief responses. Start once and consent to local audio.
3. Say "Hello, how are you doing?", "Yo, what's good?", "I'm gonna need you to check something for me", and a multi-turn follow-up referring to the first utterance. Compare the actual final transcript with your spoken words, review differences before Send, and compare Accuracy-first if Zipformer is inaccurate. Try with and without headset. Keep the microphone away from speakers.
4. On selected supported languages, repeat short greetings, code-switches, names, numbers, and negated/corrected requests. Confirm that unclear transcripts do not silently initiate actions. Verify approval still gates consequential external operations.
5. With a previously authorized source, enable workspace knowledge and ask a question that references the document. Verify the actual citation and compare with retrieval disabled, then verify a different workspace has no access.
6. Record recognition time, first token, first audio, end-to-end playback, observed interruptions, premature endpoints, and transcript error rate from actual audio trials. Do not use the local protocol fixture as a speech quality benchmark.
7. Check Pause, Resume, Continue speaking, Finish turn, Interrupt, and End Conversation, including temporary failure recovery. Test minute-long multi-turn sessions; a single local Whisper capture is still bounded to 28 seconds and streaming capture to 60 seconds, with forced caps requiring review.

## Validation scope and limitations

- Tests use deterministic browser/audio fixtures, authorized in-memory PGlite and an actual loopback Ollama-protocol fixture. They do not execute the real models on the owner's Mac.
- Local Ollama and whisper-cli are not available in the engineering environment. Word error rate across accents/slang, naturalness, Haitian Creole recognition/TTS, real full-duplex/barge-in, achieved latency, and large real-world concurrent call capacity are not independently verified.
- No WebRTC/Silero replacement, new acoustic model training, new long-term cross-session memory, or production-scale deployment. Existing patient VAD, streaming recognition, speculative local inference, hierarchical bounded session memory, Kokoro, Whisper and authorization architecture remain. The owner's reported transcript failure is the motivating regression case; the test verifies the disagreement, not recognition of the original recording.

### Recorded regression validation

- `npm run check`: passed (TypeScript).
- `npm run infra:verify`: passed (static checks).
- Focused voice, predictive voice, experience and reasoning suites: 31 passed, zero failures/skips.
- `npm test`: 277 total, 275 passed, zero failed, 2 skipped, 101.28 seconds. The existing real-PostgreSQL worker concurrency and Chromium virtual-authenticator integration tests were skipped on this runner; no assertions were removed or weakened.
- Independent clean baseline worktree: `git apply --check` passed.
- Additional explicit Chromium run (`CHROME_BIN=/usr/bin/chromium node --import tsx --test tests/passkey-virtual.test.ts`): 0 passed, 1 failed during browser launch. The installed launcher refers to a missing `/usr/lib/chromium/chromium` binary (exit 127); browser authentication assertions could not run. Real PostgreSQL tooling is unavailable here.
