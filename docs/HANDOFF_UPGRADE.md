# NEXUS AI COMPANY V2 — source handoff

This archive is an incremental upgrade of the supplied source, not a new project or a production certification. No existing owner accounts, MFA, data store, secrets or remote repositories were accessed or changed.

## Changes

- Public landing page with a new intelligence-platform hero and clear personal/business entry points.
- Personal dashboard with authorized personal work metrics and existing assistant/service actions.
- Employee dashboard with an operations overview, role-specific actions and responsive styling.
- Manager command center retained and tested with a disposable manager workspace.
- Cache revision v5 and versioned application assets to reduce stale UI after an upgrade.
- Current knowledge document graph membership indexed during writes; stale membership removed on version changes or deletion. Legacy indexing remains supported.
- Optional local dense embedding retrieval through Ollama, bounded to 160 candidate chunks, combined with lexical rankings and graph hints. No external credential required for local Ollama; a locally installed model is required. The default path remains sparse retrieval; failures fall back safely. The embedding integration was verified using a fixture, not real inference.
- Fix for duplicate booking-triggered workflows when multiple active managers share a company.
- Reproducible Chromium browser checks using `scripts/verify-workspaces.mjs`, with optional `QA_SCREENSHOTS` and `CHROME_BIN` environment variables.

## Upgrade locally

1. Stop the existing application process using Ctrl+C in its terminal. Preserve the current project and its private `.nexus` data. Back up source files before overwriting.
2. Extract this archive over the existing project root (do not delete the existing directory). It contains no live data, keys, environment files or dependencies.
3. From the project root run `npm ci`, `npm run check`, and `npm test`.
4. Run `npm start` once and open http://127.0.0.1:3000. Refresh the browser. Sign in normally with existing credentials/MFA.
5. Optional: configure `NEXUS_EMBEDDING_MODEL` to an already installed Ollama embedding model, accessible at localhost port 11434; never put secrets in source.
6. For repeatable UI verification, install a supported Playwright Chromium browser and run `node --import tsx scripts/verify-workspaces.mjs`. The script uses disposable in-memory data and separate port 31958.

## Important limitations

- The redesign was smoke-tested at 1440×900, 768×1024 and 390×844 in Chromium. It is not exhaustive accessibility, OS, or cross-browser verification.
- The underlying project already includes provider adapters, agent orchestration, industry templates, automation, document extraction, passkeys, telemetry and infrastructure files. This handoff does not claim that every originally requested capability is complete.
- Full durable vector indexing, deeper knowledge graph semantics, complete agent-profile routing and automation coverage, advanced evaluation and evidence visualization, real multimodal model inference, live voice/calls and hosted deployment remain incomplete or require operator setup. Physical biometrics have not been tested; virtual WebAuthn is not a physical-device test.
- **Existing maintenance limitation:** the key rotation CLI does not yet cover all encrypted V2 tables. Do not run key rotation against a populated V2 database until the remaining tables and regression tests are implemented. Preserve the current key and secure backups.
- No GitHub publication, external service activation, paid provisioning or production readiness claim.

## Verification completed in the handoff environment

- `npm run check`: passed.
- `CHROME_BIN=/tmp/chromium npm test`: 62 passed, 0 failed, 0 skipped, including virtual WebAuthn and new retrieval/workflow regressions.
- `npm run infra:verify`: passed static infrastructure checks (not a cluster deployment).
- `CHROME_BIN=/tmp/chromium node --import tsx scripts/verify-workspaces.mjs`: five views passed at all three viewport sizes, with temporary in-memory accounts and no horizontal page overflow.
