# V2 continuation checklist

Single-source status: `V2_IMPLEMENTATION_REPORT.md` requirement matrix. Update it whenever a checkbox changes.

## Completed this continuation

- [x] Apply approved, evaluated organization prompt versions to authorized assistant and mission inference; retain non-overridable safety instructions.
- [x] Execute the approved `workspace_search` tool through a fixed, tenant-scoped implementation; reject unapproved, unsupported, or unsafe schemas.
- [x] Move Workflow Automation into its own module route and verify create/run/approve/complete in the authenticated UI.
- [x] Verify manager modules at desktop/mobile sizes; temporary UI-test account/data used only in PGlite `:memory:`.
- [x] Persist encrypted knowledge snapshots and chunks; add manager version history, optimistic updates, tenant checks, and deletion cascade tests.
- [x] Use current-version persisted knowledge chunks in assistant, mission, and approved workspace-search retrieval; preserve legacy document fallback and audience filtering.
- [x] Add bounded local PDF, DOCX, text, CSV, and JSON extraction; encrypt uploaded source/transcript and ingest extracted staff text through the manager Knowledge Graph interface.

## Remaining locally implementable

- [x] Redesign personal/customer and employee dashboard overview and public landing; browser smoke-test selected role-specific navigation/actions. See HANDOFF_UPGRADE.md.
- [ ] Add local image/audio/video processing where a safe supported model/runtime is available; current media uploads remain encrypted and report provider requirement.
- [ ] Connect configured agent profiles to supported execution roles and enforce runtime per-agent limits.
- [ ] Expand safe workflow conditions/actions, durable scheduling, retries, notifications, and versions.
- [ ] Complete confidence/evaluation evidence views, error monitoring, and end-to-end traces without fabricated metrics.
- [x] Browser smoke checks for public, authentication, personal, employee and manager views at desktop, tablet and mobile widths.
- [ ] Complete broader accessibility and exhaustive route/action coverage.
- [ ] Update architecture/API/security/deployment documentation and requirement matrix from verified evidence.

## Credential/device/deployment blockers

- [ ] Live AI, multimodal, telephony, and external API calls need operator configuration and authorization. Optional loopback Ollama dense retrieval has fixture tests but needs a real installed embedding model to validate. Persistent vector indexing remains outstanding.
- [ ] Physical passkey/biometric and live voice/barge-in behavior need compatible devices/provider credentials.
- [ ] Production deployment, hosted-service load testing, and recovery exercise need explicit operator authorization.

- [ ] Extend key rotation to cover all newer encrypted V2 tables (missions, knowledge versions/chunks, uploads, feedback, datasets and evaluation results). **Do not run the key rotation CLI on V2 data until that migration and regression coverage are complete.**

Do not reset `.nexus`, owner accounts/MFA, tenant data, or encryption keys. Do not push without approval.

## AI memory continuation
- [x] Explicit user-saved workspace memory creation UI and optional assistant recall with relevance, importance, expiry and time decay.
- [ ] Encrypted memory storage, physical expiry deletion, semantic memory search and broader memory consolidation.
- [ ] Live local model inference and provider quality benchmarks.

## Integrated AI continuation
- [x] Local Qwen3 runtime timeout and thinking control; model failure codes.
- [x] Report evidence/uncertainty panel, optional local image analysis, browser conversation controls, conditional booking workflows.
- [ ] Live real-model and physical microphone checks on operator hardware; actual telephony and audio/video inference; see INTEGRATED_AI_UPDATE.md.
