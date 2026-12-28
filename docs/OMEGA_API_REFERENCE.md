# OMEGA API reference

All OMEGA operations are `POST /api/omega` with existing authenticated session cookie, `X-Nexus: hub`, `X-Nexus-Account`, `X-Nexus-Office`, same-origin `Origin`, JSON content type. GET lists artifacts, configured local models, enabled published agents, effective policy and recent benchmarks. Request limit 65,536 characters; API 25 requests/minute per account; recent MFA for create/review/publish/install/delegate/revoke/benchmark. Existing V3 APIs unchanged. Examples assume a signed-in manager, UUIDs from earlier responses.

| op | body fields (in addition to op) | behavior |
|---|---|---|
| list | none | last 100 artifact summaries, 50 benchmark summaries and applicable config |
| get | id | version metadata and verified decrypted input/result |
| create | name, document:{kind,input}, previous? | strict validation; immutable version; previous must be latest same-kind nonrevoked version |
| compare | first,second | actual twin metric differences only |
| review | id | draft → reviewed |
| publish | id, benchmarkId? | reviewed → published; model-card requires exact successful benchmark |
| install | id | published Genesis, workflow, agent-package; idempotent disabled V3 drafts |
| delegate | id, agentId, requestId, objective | recorded/published allowed evidence → existing authorized persistent custom run; receipt |
| revoke | id | permanently revoke version, cancel applicable linked runs |
| benchmark | id,modelId,datasetId | reviewed/published model card and published dataset; bounded local run/receipt |
| benchmarkGet | id | state, measured per-case test results or safe failure |
Kinds: twin, forecast, scenario, schedule, decision, experiment, active-review, workflow, agent-package, genesis, model-card, dataset, research, policy. Input schemas are exported/defined in backend/omega-analysis.ts and backend/omega.ts. The manager UI provides editable examples. Valid request:
```json
{"op":"create","name":"Booking snapshot","document":{"kind":"twin","input":{}}}
```
```json
{"op":"create","name":"Booking review template","document":{"kind":"workflow","input":{"instruction":"WHEN booking.created THEN review \"Review new booking\""}}}
```
Workflow vocabulary: WHEN manual|booking.created|booking.cancelled THEN review|snapshot "title". No arbitrary shell or code. Artifacts designated recorded are analytic observations/simulations, not published business authorizations. Error responses are existing Problem status codes and sanitized error labels; unknown exceptions are generic server errors. No API for live billing activation, third-party package code, model training, external computer use or physical device control.

Contact-authentication and session/device API: see OMEGA_AUTHENTICATION.md.
