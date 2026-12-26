# NEXUS AI COMPANY — Enterprise V3

## Primary objective
Complete the existing enterprise agentic AI business
operating system. Extend the current implementation.
Do not rebuild the project from scratch.

## Current checkpoint
Branch: enterprise-v3
Database schema: version 17
Last reported platform tests: 30/30 passing.
TypeScript compilation: passing.

Implemented foundations:
- Persistent agent task queue and DAG scheduler.
- Encrypted agent payloads, dependencies and results.
- Parallel multi-agent execution.
- Mission-scoped task recovery.
- Authorization grants and revocation.
- Mission and grant transaction locking.
- Execution timeout and cooperative cancellation.
- Tenant isolation and row-level security.

Timeout implementation passed regression tests,
but dedicated timeout testing remains outstanding.

## Remaining implementation batches

### Batch 1 — Autonomous Agent Engine
- Immutable authorization revocation.
- Dedicated timeout and cancellation tests.
- Authorization race protection.
- Explicit autonomous execution approval with MFA.
- Mission lifecycle and failure propagation.
- Autonomous planning, delegation and orchestration.
- PostgreSQL concurrency validation.

### Batch 2 — Conversational Intelligence
- Live LLM providers and intelligent model routing.
- Provider fallback and cost enforcement.
- Real-time bidirectional voice.
- Inbound and outbound AI calls.
- Multilingual conversation and interruption.
- Human handoff and multimodal intelligence.

### Batch 3 — Marketing and Sales
- Marketing command center.
- Campaign and content generation.
- CRM and sales automation.
- Competitor intelligence.
- SEO, email and social media workflows.
- Lead scoring and predictive analytics.

### Batch 4 — Advanced Agentic Intelligence
- GraphRAG and advanced hybrid retrieval.
- Long-term and episodic memory.
- MCP and A2A protocols.
- Computer-use agents with sandboxing.
- No-code agent and workflow builder.

### Batch 5 — Enterprise Operations
- Executive, marketing, sales and support.
- Finance, HR, operations and data.
- Cybersecurity, IT, research and compliance.
- Salesforce, HubSpot, Slack and Teams.
- Google Calendar, Outlook and Stripe.

### Batch 6 — Production Engineering
- AWS and Azure multi-cloud.
- Kubernetes, Terraform and GitOps.
- Kafka, Prometheus, Grafana and OpenTelemetry.
- LLMOps, MLOps and continuous evaluation.
- Autoscaling, disaster recovery and FinOps.
- Security, performance and scalability testing.

### Batch 7 — Commercial SaaS and Launch
- Subscriptions, billing and usage metering.
- Customer analytics and agent marketplace.
- Dashboard and mobile optimization.
- Final integration and acceptance testing.
- Production deployment.
- GitHub documentation and professional demo.

## Mandatory engineering rules
1. Inspect existing code before modifying it.
2. Preserve working features and existing architecture.
3. Implement related changes in batches.
4. Never delete existing tests to obtain passing results.
5. Preserve tenant isolation, RBAC, MFA and encryption.
6. Use incremental database migrations.
7. Never expose secrets or production credentials.
8. Never reset existing databases or rotate encryption keys.
9. Require approval for external actions and deployments.
10. Never push to GitHub without owner approval.
11. Do not simulate functionality and claim it is live.
12. Distinguish implemented, tested and production-verified.
13. Do not activate autonomous external actions without
    explicit authorization and tool permission enforcement.
14. Avoid automatic retries of uncertain external actions.
15. Run npm run check and npm test after each batch.
16. Update docs/V3_HANDOFF.md with actual changes,
    test results, limitations and remaining tasks.
17. Inspect any existing V3 roadmap before implementation.
    Preserve requirements not repeated in this file.

## Execution instructions
Start with Batch 1.
Audit the repository and implement the remaining work.
Use existing modules instead of creating duplicates.
Proceed efficiently without unnecessary confirmations.
Stop for destructive operations, paid services,
production changes or missing authorization.

### Batch 2 local microphone patch (candidate)
- Adds bounded microphone WAV capture with silence detection and an authenticated, tenant-scoped voiceTranscribe operation using existing local media processing. Audio is temporary, not uploaded to persistent workspace files.
- Reuses existing assistant history token and provider configuration; browser speech synthesis remains the output, with voice availability dependent on device/browser. Manual interruption remains available. Not full-duplex or PSTN.
- Requires local Mac validation (`npm run check`, `npm test`, microphone smoke test). No deployment or paid provider calls performed.

### Local voice interruption increment
- Local microphone capture may run during browser speech playback; three consecutive loud frames trigger playback cancellation. Automatic mode resumes after silence. Existing scoped transcription API is unchanged.
- Experimental amplitude-based onset detection can mistake speaker echo for speech; headphones recommended. Not streaming STT or full duplex. Browser and regression tests pending on target Mac.

### Experimental English streaming ASR patch
Opt-in via NEXUS_SHERPA_PYTHON and NEXUS_SHERPA_MODEL. Authenticated same-origin WebSocket, bounded PCM frames, per-utterance Sherpa subprocess, partial/final transcripts, periodic authorization, existing Whisper path for other languages. No audio persistence added. Existing capture still uses ScriptProcessor and turn-based assistant/TTS; no full duplex or persistent model process. Runtime, browser and regression tests must be run on the target Mac; this patch has only had Python syntax and diff checks in the preparation environment.

### Voice console polish
- Displays configured recognition mode and measured assistant request duration (not end-to-end audio latency).
- Prefers installed local enhanced voices when available; browser fallback remains device-dependent.
- Waveform is decorative, not a measured audio signal.
- Structured assistant output remains validated before playback. Token streaming and Kokoro are not implemented by this increment. Live browser and regression validation required.

### Batch 6 infrastructure increment
- Opt-in process-local aggregate HTTP metrics (`NEXUS_METRICS=1`), direct loopback only; Caddy blocks internal paths. Do not expose port 3000 publicly. No tenant labels or request content.
- Local Prometheus scrape and alert definitions; run Prometheus directly on the same host, not in a separate container. Grafana can query this Prometheus instance (request rate, error ratio and histogram_quantile); no dashboard or alert delivery configured.
- Argo CD manual-sync example, not deployed. Replace revision and deployment placeholders, review credentials and origin before applying.
- CI enables real PostgreSQL concurrency test using disposable TEST_POSTGRES. Never point tests at production.
- Existing AWS/Azure Terraform, Kubernetes HPA, backup/restore, tenant budget and offline model evaluation retained. No Kafka integration, new MLOps pipeline, cloud deployment or live load validation in this increment.
- Run npm run check, npm test, npm run infra:verify and target environment security/metrics smoke checks before deployment.

### Batch 7 commercial planning increment
- SaaS & Billing workspace panel summarizes existing authorized recent provider records (up to 200) and loaded missions. Missing measurements remain unknown; no revenue inferred from costs.
- Four proposed tiers are display-only, without pricing, subscriptions, entitlements, checkout, invoices or Stripe credentials. Existing marketplace, budget controls and operations remain accessible.
- Existing PWA, onboarding and deployment configuration unchanged. No external service activated or deployment performed.
- Two dedicated unit tests cover measurement semantics and tier catalog. Full TypeScript and regression validation required on target Mac. Actual billing, signed payment webhooks, persistent subscriptions, entitlement enforcement and production acceptance remain outstanding.

### Batch 8.1 — External Model Context Protocol

Implemented additive schema migration 022 (servers, tools and one-shot approvals), forced tenant RLS, composite tenant foreign keys, immutable server/tool revocation for the application role, and the existing manager/recent-MFA controls. MCP credentials and pending approval arguments are encrypted with the existing vault and included in maintenance rotation. The Command Center Advanced Intelligence panel now includes registration, connection tests, discovery, permission assignment/revocation, manager execution and pending action approval. The existing internal tool catalog remains separate.

Transport: real JSON-RPC initialization (2025-11-25, negotiation down to 2025-06-18 and 2025-03-26), initialized notification, paginated discovery and call with session headers, JSON/SSE responses, bounded input/output, timeouts and cancellation. HTTPS is restricted to exact deployment-approved host names, port 443 and public addresses; the checked address is pinned into the actual connection while TLS verifies the hostname. Redirects are not followed. Non-production loopback HTTP is allowed only with explicit host approval for development/tests. Stdio launches a fixed absolute executable/argument vector without a shell or inherited secrets. Do not allowlist arbitrary interpreters or untrusted scripts; isolate server processes at deployment level.

Configuration:
- NEXUS_MCP_ALLOWED_HOSTS: comma-separated exact hosts (no wildcard); leave unset to deny HTTP connections.
- NEXUS_MCP_STDIO_ALLOWLIST: JSON object keyed by command ID; value is an absolute executable path for no arguments, or an object such as {"fixture":{"command":"/usr/bin/node","args":["/opt/nexus/mcp/server.mjs"]}}. Registration must match the fixed argument vector exactly.
- NEXUS_MCP_TIMEOUT_MS: per-request timeout, default 15000, clamped to 100–60000.
- Run the standard migration procedure with the existing encryption key and backup. Do not reset the database.

Authorized workers receive an MCP discovery/execution capability; calls require a valid mission grant, enabled profile, explicitly named agent, approved read-only tool and a budget reservation against the same monthly usage ledger. The existing model-call reservation implementation is unchanged. Manager write/sensitive calls require an explicit second approval operation; their executing state is committed before dispatch, so uncertain or interrupted actions are not automatically replayed. Tool input is validated, and structured output is checked when the server declares an output schema. Results are labeled untrusted; no automatic ingestion.

Limitations: no OAuth flow, streaming GET subscriptions, automatic background connection probes, external provider billing telemetry, or automated model tool-selection loop. MCP calls consume one existing agent usage unit, with no external monetary fee estimate; configure only no-cost endpoints until a pricing policy is implemented. Schema checks implement a bounded subset of JSON Schema and reject unsupported keywords when encountered; no remote references. Stdio expects an externally sandboxed trusted executable. Connection monitoring reflects explicit test/discovery results. Third-party server compatibility and live PostgreSQL concurrency require deployment-specific validation; the local tests use PGlite and real localhost HTTP/stdio fixtures. No paid service, production database reset, deployment, or GitHub push.

Validation in the available Node v24.24.0 environment:
- npm ci --ignore-scripts: completed using the original lockfile; no new dependencies were necessary.
- npm run check: passed.
- npm run infra:verify: passed.
- npm test: 120 tests, 118 passed, 0 failed, 2 skipped (live PostgreSQL concurrency and Chromium virtual-authenticator tests). All 114 baseline tests retained, six new tests added.
- Targeted MCP/maintenance run: 7 passed, 0 failed.
- git diff --check and git apply --check against the clean Git import of the original archive: passed.

### Batch 8 consolidated implementation — schema 023

This increment preserves migrations 001–022 (021 custom-agent foundation, 022 external MCP), the existing mission engine, grants, tenant budget ledger, CRM, GraphRAG, voice/telephony and MCP APIs. It adds operational manager screens in Advanced Intelligence and Enterprise Departments, plus optional local voice response streaming in the Live Voice Center. No new dependencies or lockfile changes are required. The legacy draft operations remain for compatibility; they are not equivalent to protocol delegation. Apply 023 using the normal migration/backup process; do not reset existing data.

#### Custom agents and department runtime

- Draft versions, explicit publish/approval (including rollback to an earlier version), clone, enable, disable and permanent revocation. Legacy custom profiles must create and publish a new configuration before using this executor; no implicit authorization is inferred from a legacy row.
- Select a provider/model from configured AI routing candidates only; no user-supplied model endpoint. Configure instructions, responsibilities, explicit knowledge and read-only MCP tool IDs, monthly calls/cost, output token ceiling and execution deadline. MCP also requires the explicit permission identity `custom_<agent UUID without hyphens>` in the tool's approved agent list. A manager can supply arguments when submitting a run; no model-driven arbitrary execution. Non-read MCP calls stay in the existing manager approval workflow.
- A durable custom-run queue has a database-atomic claim, idempotent message keys, status, encrypted input/result, cancellation and failure/lease recovery. The separate worker ticks every three seconds when existing workers are enabled. Expired uncertain runs become failed, never implicitly replayed. Authorizing manager membership, current enabled published version, department/peer grants and revocations are rechecked. Existing agent/tenant cost reservations are made before the first provider/tool dispatch; unknown outcomes keep conservative reservations. MCP read calls consume an additional agent/department call unit. No external fee estimate is available for MCP.
- The 12 department catalog keys can each be assigned a published agent, activated/paused/revoked, given an independent monthly quota and cost ceiling, and run immediately or at a bounded 15-minute-or-longer schedule. The manager-selected knowledge sources are the assignment scope; use distinct agents/configurations per department to avoid sharing knowledge. The dashboard reports real run counts, state, and average elapsed time, not invented business KPIs. The worker is distinct from the original marketplace mission-grant scheduler: its explicit grants are versioned agent/department/peer permissions, not a bridge to mission dependency DAGs.
- This implementation is a manager-supervised operational increment, **not a complete autonomous multi-agent planning system**. Automatic cross-department A2A delegation, dependency-aware orchestration of custom versions with the original mission scheduler, permissioned model-selected connector tools and separate department memory stores are not implemented.

#### A2A protocol

- A2A v0.3 JSON-RPC text binding: authenticated `GET /.well-known/agent-card.json` and `POST /a2a` (`message/send`, `message/stream`, `tasks/get`, `tasks/cancel`, `tasks/resubscribe`). Stream sends an initial Task and subsequent status/artifact events via SSE, bounded to 60 seconds; poll or resubscribe after disconnect. Registered inbound peers receive a one-time expiring bearer token scoped to one enabled custom agent and manager. The token secret is hashed rather than retained. A2A messages and task results are persisted, with duplicate message IDs returning the existing task; a conflicting payload is rejected. Revoked/expired inbound grants cannot start or retrieve tasks.
- For outbound, explicitly register an HTTPS RPC URL, bearer token, expiry and local agent assignment. Set `NEXUS_A2A_ALLOWED_HOSTS` to comma-separated exact public hosts (no wildcards). Discovery requests the remote well-known Card. RPC calls are real bounded HTTP requests with DNS pinning, no redirects, peer revocation checks, and encrypted durable one-shot receipts for message submission and cancellation. Unknown outcomes are not retried. Remote credentials are encrypted; no automatic use of card-provided URLs. A non-production localhost HTTP fixture can only be used with explicit host approval.
- Supported subset is text-only task submission and polling/streaming status. Remote continuation with task/context IDs, files/data parts, push notifications, gRPC/REST bindings, OAuth/OIDC discovery, full latest A2A-version interoperability, live external-agent validation and persisted outbound SSE are not implemented. The authenticated card is deliberately not globally enumerable. Outbound requests currently require a human manager; they are not automatically budgeted under a custom worker grant. Protocol reference: https://a2a-protocol.org/v0.3.0/specification/.

#### Enterprise connectors

- Register a provider-specific HTTPS API origin and scoped access token, resource identifier, expiry and an optional write grant. The UI can test/synchronize, inspect the actual bounded encrypted snapshot, request a specific mutation and review the exact draft before separately approving it with recent MFA. Disconnection is permanent revocation. Credential values are never included in list responses.
- Fixed endpoints / operations: Salesforce (instance `*.my.salesforce.com`, Account query / Task create); HubSpot (`https://api.hubapi.com`, contact list / note create); Slack (`https://slack.com`, conversations list / channel message); Teams (`https://graph.microsoft.com`, joined teams / channel message, resource team-id/channel-id); Google Calendar (`https://www.googleapis.com`, calendar events list / event create, resource calendar-id and write draft JSON summary/start.dateTime/end.dateTime); Outlook (Graph messages / sendMail, resource recipient); GitHub (`https://api.github.com`, repository issues list / issue create, resource owner/repo); Jira (`https://<site>.atlassian.net`, JQL search / Task create, resource project key); Stripe (`https://api.stripe.com`, customer list / customer create). These are bounded operation subsets, not entire vendor APIs or Stripe billing.
- Provider-scoped token authentication (OAuth access tokens can be supplied manually); provision least privilege through each provider. No browser OAuth consent, refresh-token exchange, automatic refresh or token-vault import. Expired connections are denied; revoke and register new tokens. Sync uses bounded cursor pagination (max three pages and 1 MiB); 15-second per-request timeout, endpoint pinning and no redirects. Rate limiting occurs at the manager API; provider 429 returns failure, not an automatic write retry.
- Approved mutations commit their executing state before dispatch. Duplicate action keys do not create another intent. Network errors and interruptions are recorded as unknown; reconcile at provider before submitting a new action. Stripe additionally uses the action UUID as provider idempotency key.
- Optional signed webhook receipts for Stripe, Slack and GitHub: configure a distinct webhook signing secret and use the returned path. The receiver checks raw-body signatures and timestamp freshness where supported and deduplicates verified payloads; no automatic business mutations. Slack challenge setup and other provider-specific webhook registration/verification are not provided. All other connectors are explicit synchronization only. No live account operation or paid subscription was made; provider behavior/permissions and webhook delivery need staging validation. Connectors are manager-operated and are not yet exposed as automatic MCP/custom-agent/department tools.

#### Voice

- The existing Sherpa streaming ASR partial recognition, Whisper local fallback, browser recognition and telephony webhook paths are retained. New `/api/voice/chat` streams local Ollama NDJSON through an authenticated active voice session, with bounded encrypted conversation history and completed/failed/interrupted turns, token/time limits and cancellation. Set `AI_PROVIDER=ollama`, `AI_MODEL` to an installed model, `OLLAMA_URL` to the administrator-controlled local service, and explicitly set `AI_INPUT_PRICE_PER_MILLION=0` and `AI_OUTPUT_PRICE_PER_MILLION=0`. If local streaming is unavailable, the existing authorized assistant path remains available; no paid API is required.
- Browser receives partial text, queues sentence-level speech using installed local voices when available, measures first-token, first-audio and elapsed response time, and aborts obsolete generation/playback on local barge-in/interrupt. No synthetic metrics; when no local voice is installed, display text. English Sherpa support depends on the configured model; other languages use existing Whisper or browser recognition. Haitian Creole recognition/synthesis quality is not verified. No cloud speech service, telephone number or subscription was provisioned.
- Streaming voice does not yet execute appointment/CRM tools or create a human handoff automatically; it directs consequential operations to a human, preserving the existing assistant/telephony pathways. Transcription latency and real waveform amplitude are not added (existing waveform is decorative); local browser TTS is not a dedicated Kokoro/Piper model. Live audio hardware, Apple Silicon performance, telephone connectivity, multilingual fidelity and browser rendering require target-device testing.

#### Security and validation

New tables have forced tenant RLS, scoped foreign keys, manager-only mutation, and immutable revocation for agents/departments/peers/connectors. Voice turns use the existing session owner identity. All added encrypted payload types, including the migration-021 legacy custom profile, are included in existing maintenance key rotation. Never run the key rotator with live workers or production without a verified backup and maintenance-role access. API requests and responses use bounded data and sanitized audit event names. External results are untrusted and not treated as system instructions; model/tool actions are intentionally separated. This is not a penetration test, independent security audit, or production-launch sign-off. Existing RLS and tests remain present.

Validation in available Node 24.24.0 / PGlite environment:
- `npm run check`: passed (see final run).
- `npm run infra:verify`: passed.
- Regression suite: `npm test`: 126 tests, 124 passed, 0 failed, 2 skipped; all 120 original tests retained and six new regression tests added. Full run completed in 127.5 s. The only subsequent test edit corrected a TypeScript annotation without changing runtime behavior.
- PostgreSQL concurrency test and Chromium virtual-authenticator test: skipped (environment has no available PostgreSQL server or configured Chromium fixture). A concurrent PGlite queue-claim and restart test is included.
- Clean archive patch validation: `git diff --check` and `git apply --check` against a fresh extraction of the original attachment: passed.

## Batch 9 — production-readiness increment (migration 024)

**Scope and baseline:** This patch targets the migration-023, 126-test source tree reconstructed by applying the previously delivered `nexus-batch8-complete.patch` to `nexus-batch8-current.tar.gz`. A separate, newer archive containing 023 was not available to the implementation environment. Check applicability to your actual clean 023 tree before installation. Nothing has been deployed, pushed, purchased, or charged. This is a production-readiness increment, not a completed production launch or independent security certification.

### Installation and configuration

1. Back up PostgreSQL (or the stopped embedded PGlite database) using the existing backup procedures. Verify restoration in an isolated environment; retain the matching encryption key and migration-023 application artifact. Apply the patch with `git apply --check nexus-batch9-production.patch`, then `git apply nexus-batch9-production.patch`. Install from the unchanged npm lockfile. In maintenance mode, use the existing `npm run migrate` procedure; embedded development stores apply 024 automatically. Do not reset a database. New manager/voice-owner RLS tables, tenant-scoped foreign keys, queue indexes and ciphertext columns are additive.
2. Continue using the existing local Ollama, Sherpa/Whisper, MFA, TLS, worker, secret-store, Redis and PostgreSQL configuration. All new integrations are optional; no paid AI provider is required. Store every secret outside source control. Do not set production OAuth callback URLs to localhost.
3. In an isolated **Stripe test-mode** account, create recurring prices and configure the test customer portal. Supply `NEXUS_STRIPE_TEST_KEY` (test restricted/secret key only), `NEXUS_STRIPE_WEBHOOK_SECRET` (test endpoint signing secret), and any of `NEXUS_STRIPE_PRICE_STARTER`, `NEXUS_STRIPE_PRICE_PROFESSIONAL`, `NEXUS_STRIPE_PRICE_ENTERPRISE`. Configure signed webhook events at `/hooks/stripe/billing`: checkout.session.completed/expired, customer.subscription.created/updated/deleted/paused/resumed, invoice.paid/payment_failed/finalized. Use a Stripe API version compatible with 2025-06-30.basil. The Dashboard's billing panel remains disabled for checkout when unconfigured. It rejects live keys/events, and does not support invoicing overages or live charging. Reference: https://docs.stripe.com/payments/checkout/subscriptions, https://docs.stripe.com/billing/subscriptions/webhooks.
4. Opt in to enforce free-plan entitlements on every unprovisioned organization by setting `NEXUS_BILLING_ENFORCE=1` (default off to preserve legacy behavior). Provisioned billing accounts always have enforceable limits. Plan limits are monthly UTC attempted-operation reservations by model / connector / voice / delegation / MCP. Free: 30/10/30/5/10; Starter: 500/200/500/100/200; Professional: 5000/2000/5000/1000/2000; Enterprise: 25000/10000/25000/5000/10000. These are implementation defaults, not published prices or contractual allowances. They supplement, never replace, tenant/agent/department cost budgets. A committed reservation may count a canceled, failed or uncertain call; actual model token counts are shown separately from reserved operations, unknown token counts are not estimated as observed usage. Subscription access falls back to free when inactive or past its verified term. A missing checkout session after an uncertain dispatch requires operator reconciliation in Stripe before retry; the app refuses to create another automatically. Webhooks use raw-body signatures, freshness, event deduplication, stored checkout correlations and provider refetch for current subscription state. No fabricated invoices.
5. OAuth: register confidential web apps with the exact HTTPS `<origin>/auth/connector/callback` redirect. For Google Calendar set `NEXUS_GOOGLE_CLIENT_ID`, `NEXUS_GOOGLE_CLIENT_SECRET`; for Outlook/Teams set `NEXUS_MS_CLIENT_ID`, `NEXUS_MS_CLIENT_SECRET`, `NEXUS_MS_TENANT` (directory UUID). Grant delegated read-only calendar events, Mail.Read or Team.ReadBasic.All, respectively, plus offline access where applicable. The manager starts consent in the existing collaboration panel, with recent MFA, state, PKCE, expiring single-use flow and encrypted credentials. Sync/authorized reads refresh near expiry without replaying a rotating refresh token after an uncertain exchange; reconnect after failures or a worker crash in refresh. Revoking locally prevents further sends but does not revoke the app's grant in the remote identity provider; revoke there separately. Other connector providers retain manual scoped token configuration and existing fixed API operations. Reference: https://developers.google.com/identity/protocols/oauth2/web-server and https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow.
6. For optional dedicated natural TTS, prepare an isolated Python environment with the supported Kokoro package, Torch, NumPy, espeak-ng/phonemizer dependencies and locally cached `hexgrad/Kokoro-82M` model/voice assets (review their licenses and package versions; no assets or downloads are bundled). The Python service is `python scripts/kokoro-tts.py` on the same host/network namespace as Node. Both processes need the same randomly generated 24–128 character URL-safe `NEXUS_KOKORO_TOKEN`, and `NEXUS_KOKORO_PORT` (e.g. 9876). Bind only loopback; never publish the sidecar port. Runtime model fetching is disabled. The service uses the official KPipeline interface and supplies English, French and Spanish voices; it is not a Haitian Creole TTS model. The existing locally installed speech fallback remains. Test actual model assets and target-device voice quality before opting in. Reference: https://github.com/hexgrad/kokoro.
7. In Advanced Intelligence's Collaboration panel, grant an enabled published custom agent a specific connector and optional department. Automatic reads collect bounded data with the existing fixed provider adapter; the evidence is untrusted. A separate exact manager-authored draft grant can queue an external mutation for review; the model cannot invent endpoints, credentials or mutation parameters. Approve the pending action with recent MFA in the existing connector panel; current grant, connector, source run, assignment/version and revocation are rechecked. In the same panel link enabled departments in a directed acyclic graph. Completed parent work automatically creates durable child work for the explicitly allowed department, at most two successors and three delegation levels. Source/target assignments and current permission are checked again. This is internal persistent workflow delegation, not a claim of new external A2A interoperability; existing A2A v0.3/MCP implementations remain present and external A2A calls are metered. Unlink/revoke prevents new work and cancels applicable queued work; unknown remote operations are not replayed.
8. Voice command support in authenticated staff sessions uses deterministic recognition and a preview/confirm step: `create lead: Jean` (French/Spanish/Haitian Creole aliases), `handoff: Need help` (aliases), `assign appointment: ID to EMPLOYEE_ID`, `appointment eta: ID ISO_TIMESTAMP`, `reschedule appointment: ID ISO_TIMESTAMP`, `cancel appointment: ID`. Use the appointment list to find authorized IDs. Confirm requires recent MFA and current role/session; scheduling mutations use the existing booking authorization and optimistic revision, and CRM/handoff writes have a durable one-shot action receipt. Ordinary dialogue is not an arbitrary tool dispatcher. This does not add customer self-service booking creation, general CRM CRUD, or autonomous telephone operations. Conversation dialogue uses the existing local streaming Ollama path and encrypted history. Browser local recognition and Sherpa/Whisper fallback remain available; the mic meter uses captured RMS and reported latency uses actual browser timings, not synthetic waveforms or estimates. Sentence-sized audio can be fetched while text arrives and playback/generation are canceled on barge-in. A canceled Kokoro fetch does not guarantee cancellation of in-process Python inference already underway. Haitian Creole recognition depends on the ASR model and is not validated.
9. Mobile dashboard navigation, touch sizing and safe-area styles are responsive; the existing manifest and service worker cache only a public offline fallback, not private application routes or API data. No offline mutation replay. Production configuration remains dependent on operator-provisioned secrets; Render remains a demo blueprint, not a free production SLA. Existing liveness/readiness and aggregate HTTP metrics are retained; a sustained p95-latency alert is added to the existing Prometheus rules. Verify secure metrics access and wire alerts to an operational destination.
10. Run the checks below in staging, with PostgreSQL and real target devices. Verify database backups by restore, perform recovery/failover drills, configure alert delivery and privacy/retention policies. Roll back code only after assessing migration compatibility or restore the verified backup with the matching key/old application during a maintenance window. Do not blindly reverse schema changes or replay uncertain side effects.

### Security notes

The new persistent grants and OAuth/billing management paths require authenticated scoped managers and recent step-up for sensitive actions. Voice actions require their own active tenant/user session and confirmation; foreign keys constrain parent runs, links, and voice action sessions to their tenant. OAuth refresh tokens, flow verifiers, connector grant drafts and voice-action inputs/results join the existing authenticated ciphertext rotation procedure. Rotation also includes previously omitted CRM, marketing, mission, knowledge and evaluation payloads. Run rotation only offline with maintenance-role permission and a tested backup; there is no online key migration. Stripe keys and OAuth client secrets are deployment configuration, not stored in database rows; rotate them at the provider. Existing RLS, RBAC, agent usage limits and immutable revocation checks are retained. This is not a complete review of every historical endpoint or a penetration test. Public provider responses are bounded and treated as untrusted. Fixed OAuth, connector, and Stripe hosts use existing external HTTP SSRF pinning; Kokoro is a fixed administrator-owned loopback service, not a user-supplied endpoint.

### Actual validation and release gates

- Load test: `LOAD_USERS=50 LOAD_CONCURRENCY=5 npm run load` — PGlite, 50 authenticated booking read requests, 0 errors, 1,302 ms elapsed, p50 116 ms, p95 192 ms, 38.39 requests/sec. This measured one organization, not external provider/voice latency or production capacity.
- Local deterministic tests cover signed Stripe test checkout, subscription and invoice reconciliation, duplicate webhooks, manager/tenant denial, concurrent unit limits; real local HTTP OAuth code/refresh fixture, one-shot state/rotating token, tenant denial and revocation; persistent cross-department dispatch, exact connector draft and revoked approval; explicit voice action CRM/handoff and mock WAV bounds; incremental migration and all new encrypted record types. Existing protocol fixtures still cover actual MCP/A2A local requests; no real credentialed external service validation.
- Python Kokoro sidecar syntax parsed successfully; no Python model assets installed or audio hardware tested. Static infrastructure checks are not Docker build, Kubernetes server dry-run, Terraform plan, Render deploy or actual PostgreSQL failover.
- Outstanding production prerequisites: real PostgreSQL concurrency, live OAuth consent and provider scope/expiry validation, live Stripe test sandbox, target-device ASR/TTS and mobile/browser PWA installation (including a physical iPhone/Android and Apple Silicon), physical microphone-to-appointment end-to-end smoke test, live MCP/A2A clients, automatic connector reads against credentialed providers, sustained multi-tenant load/chaos tests, security review, backup/restore and deployment rollback drill. Full model-selected tools and automatic external A2A planning are not implemented. Only three OAuth provider types have browser OAuth/refresh; the other six remain token-based. No complete cross-subsystem E2E business onboarding/customer journey or production certification has been claimed.
- Reproducible appointment smoke test: `node --import tsx scripts/voice-appointment-smoke.ts` using a fresh in-memory PGlite fixture. Actual authorized assignment, ETA, reschedule and cancellation via existing booking engine all passed; this is command-level, not microphone/hardware testing.
- Voice plan units cover streamed model dialogue turns, not every ASR or TTS audio chunk. Dedicated TTS is limited by authenticated active sessions, fixed loopback, server rate and response bounds; audio resource quotas require further production sizing. Transcription and first-audio values are currently browser-side timing displays, not durable verified server telemetry; added nullable DB fields do not imply measured records.
- Final `npm test`: **131 tests, 129 passed, 0 failed, 2 skipped**, 109.7 seconds (126 preserved plus five new tests). Skipped: real PostgreSQL concurrent-worker test (no configured PostgreSQL server) and Chromium virtual-authenticator (no browser fixture). The first full run had two failures (cache-version compatibility assertion and a transient React test connection reset); the original compatibility cache version was restored without changing tests, and the complete rerun passed.
- `npm run check`: passed. `npm run infra:verify`: passed (static manifest/configuration checks). `git diff --check` and `git apply --check` on an independently extracted archive plus previous Batch 8 patch: passed. No original test, migration, dependency or lockfile was removed or changed.

## Final OMEGA reconciliation
Authoritative Batch 10 archive (025_sessions; 132 baseline tests) retained. 026_omega integrates the received OMEGA implementation; 027_contact_auth adds new verified contact and session controls. See OMEGA_HANDOFF.md, OMEGA_AUTHENTICATION.md, OMEGA_FEATURE_MATRIX.md and OMEGA_TEST_REPORT.md for configuration, actual tests and honest release limitations. Render configuration preserved. No deployment or paid resources.

## Final authentication overhaul (migration 028)

Baseline: verified OMEGA source after migrations 025, 026 and 027, Git tree `4a98ff43194fe35bd296429b4ea11eb31cfd3db7` (146 existing tests). This patch is incremental against that tree, not the original pre-OMEGA Batch 10 archive. No existing migration or database record is deleted. 028 adds only a short-lived discoverable-WebAuthn challenge table and index. Existing Resend delivery, Render configuration, tenant/RLS, audit, approval, first-call agent budgets, connector and persistent execution logic are preserved.

- Password plus OTP to the immutable previously verified email/SMS contact is accepted for ordinary strong sign-in and administrative step-up even if TOTP or passkeys were already enrolled. TOTP endpoints remain as optional legacy factor compatibility, not a prerequisite for a linked account. Existing unlinked accounts must prove an enrolled factor or previously issued recovery credential before binding a contact; mutable notification addresses are not treated as login identities.
- Recovering a team member or an account with a security factor via email/SMS requires a previously issued independent single-use recovery code as well as the delivered OTP. This avoids recovering a password using the same factor that will later authorize MFA. No reset elevates the user, and all old sessions are revoked. Where no previously verified factor remains, supervised recovery is required rather than automatic insecure privilege restoration.
- Discoverable passkey login requires device user verification, signed origin/RP-bound proof, a single-use five-minute challenge bound to a separate HttpOnly flow cookie, credential ownership, and an active account. New credentials request resident keys. Existing nondiscoverable credentials remain available for signed-in step-up. Step-up rotates session tokens but preserves original absolute expiration, device ID and remember policy.
- Explicit same-origin 403 reauth/mfa_required launches an in-place verification dialog with verified contact and passkey options. Generic 403, 429 and uncertain external outcomes are not auto-retried. The dialog preserves the underlying dashboard and asks the operator to manually review and retry after verification.
- Installation: from the latest OMEGA 027 source, run `git apply --check nexus-auth-final.patch`, `git apply nexus-auth-final.patch`, `npm ci`, `npm run check`, `npm run infra:verify`, `npm test`, then back up the existing database and key and run `npm run migrate`; start with `npm start` using the existing deployment environment. Configure `NEXUS_DELIVERY=live`, secret `RESEND_API_KEY`, and authorized `EMAIL_FROM` in Render. See OMEGA_AUTHENTICATION.md for the protocol and recovery instructions.
- Actual validation: TypeScript, infrastructure static checks, clean-tree `git apply --check`, and full `npm test` passed: **149 total, 147 passed, 0 failed, 2 skipped**, 91.922 seconds. The skips are the environment-gated real PostgreSQL test and Chromium virtual authenticator (browser binary missing). All 146 existing test cases retained; three new cases exercise TOTP-to-contact migration with resumed actual local-provider-backed persistent custom agent execution, genuine signed P-256 discoverable passkey and administrative assertions/replay/revocation, and explicit reauth notification without replay. Existing two test expectations that previously denied verified-contact step-up or permitted TOTP-account email-only reset are deliberately replaced with stronger new policy assertions. The existing rendered React journey was extended to exercise expired Batch 8 administrative access, the actual served modal, verified email OTP and successful manual continuation prompt; it passed in isolation and the full suite. Independent disposable PGlite 027→028 migration smoke check preserved existing account, TOTP ciphertext, session, verified contact and passkey byte-for-byte. No live data was used.
- No live Resend requests, SMS sends, physical Touch ID, browser hardware, production PostgreSQL, or Render deployment were performed. The operator previously verified Resend delivery; this test run used deterministic delivery and signed WebAuthn fixtures. The new code requires no paid AI services or additional hosting; public mail delivery remains subject to Resend authorized sender restrictions. A real production security review and external acceptance test remain necessary.
- Forced sequential command `NEXUS_PG_TEST=1 node --import tsx --test --test-concurrency=1 tests/*.test.ts`: **149 total, 147 passed, 1 failed, 1 skipped**, 234.550 seconds. The only failure is real PostgreSQL concurrent worker integration, `ECONNREFUSED 127.0.0.1:55432`; the PostgreSQL fixture server was not present. The only remaining skip is Chromium virtual authenticator. The React authentication/reauthentication journey passed in the sequential run. No test was disabled, no assertion was weakened to conceal environmental failure, and no live database was reset.

## Authentication retirement and public demo — migration 029 (supersedes the preceding 028 authentication policy)

Authoritative input: `nexus-latest-source.tar.gz`, SHA-256 `85948dafc3f044c8c617f6804133ef4d9c5639dd583cb0c3e22c99003d13142d`, baseline Git tree `5c30237a6cd025efcceb60ece77be9bb3b5eeb2e`, latest existing migration 028 and 149 tests. Retired the old time-based factor's UI, enrollment/verification backend, QR and OTP-generation dependencies; only historical migration definitions and encrypted archival fields remain. No old code is accepted for login or reauthentication. Migration 029 preserves account/password/organization/membership records and key-rotation coverage, invalidates weak sessions for formerly protected accounts, and adds a protection flag plus optional expiry to recovery credentials.

Previously protected accounts use existing verified contact/password, enrolled passkey, or high-entropy independent recovery credential. Never silently downgrade them to password-only access. Unlinked legacy accounts with no verified independent factor require a previously saved recovery code or an independently verified operator-issued one-use recovery credential (15 minutes; see OMEGA_AUTHENTICATION.md). Linked accounts retain their independent factor. Password-only accounts without an enrolled independent factor can reauthenticate with their password; this is not multi-factor authentication. New contact accounts can sign in with email/password and authorize sensitive operations using the existing verified-contact/password flow. Passkeys are supported, and fresh SSO-only sessions can enroll a first passkey. Old TOTP setup/verify API operations no longer exist. Existing administrative gates, RBAC, RLS, tenant isolation and agent budgets remain.

Email configuration root cause: 028 required the global NEXUS_DELIVERY=live flag for UI availability, challenge issue, and actual sender invocation even when RESEND_API_KEY was exported. 029 recognizes auth email credentials independently from notification/voice sending, shares the capability check between the session and authentication API, trims credentials/sender configuration, supports the restricted Resend sandbox sender, and honors explicit delivery disablement. Restart after exporting environment variables; a running process does not receive shell environment changes. Actual Resend transport remains real HTTPS; this run used deterministic fixtures, not live sends.

The two public buttons expose platform information and the isolated demo inside the existing React portal. The demo shows 11 module views, interactive fictional agent drafts, sample department/mission stages, deterministic MCP/A2A and receptionist previews, local CRM entries, sample knowledge relationships, and derived browser-only counts. No demo session/identity, database tenant, private requests, external calls, actual LLM inference, speech/telephony, or real metrics. No production operations are reachable through demo controls. The existing private dashboard and local Ollama/voice infrastructure remain unchanged.

Embedded database startup now atomically acquires a canonical-path lock before opening PGlite; multiple process startup is rejected, normal close releases it, and a crash leaves a fail-closed lock requiring verified manual cleanup. No PostgreSQL lock behavior changed. See OMEGA_AUTHENTICATION.md for migration, recovery, Render/Resend, demo and stale lock procedures.

### Actual verification

- `npm run check`: exit 0 (TypeScript).
- `npm run infra:verify`: exit 0, static validation including migration 029.
- `npm test`: **152 total, 150 passed, 0 failed, 2 skipped**, 86.386 seconds. All 149 prior cases retained; obsolete enrollment, OTP-replay and recovery assertions now test password reauthentication, cookie rotation, independent contact proof, replay prevention and authorization. Added three tests: real PGlite 028→029 preservation and independent recovery without old codes; cross-process embedded lock/reopen; credential-only Resend authentication config, real adapter HTTP contract via fixture and explicit opt-out. Existing served React test additionally exercised signed-out demo access, production API denial, ordinary password registration, manager setup and expired verified-email reauthentication. Existing persistent provider-backed agent, MCP/A2A, budget, RLS, migration and key-rotation regression tests passed. Initial run had one contact fixture failure because replacement email steps exhausted the existing five-per-hour throttle; the fixture advanced the clock to the next window; production limits unchanged.
- `NEXUS_PG_TEST=1 node --import tsx --test --test-name-pattern='real PostgreSQL concurrent workers' tests/agent-engine.test.ts`: attempted the real integration and failed with ECONNREFUSED 127.0.0.1:55432. No PostgreSQL fixture available. Default-suite skips were real PG concurrency and Chromium virtual authenticator (binary unavailable). The software signed P-256 passkey regression passed; physical Touch ID and real device verification not tested.
- Clean archive extraction, Git baseline and `git apply --check nexus-auth-demo-final.patch`: passed; resulting staged tree matches implementation.
- No production database, external credential, live Resend delivery, actual model inference remotely, SMS, voice hardware, Render deployment, or paid resources accessed. The interactive demo deliberately does not execute real providers. Public mail registration requires an authorized sender; public recruiter demo does not require mail or any account.

Installation: stop the server; back up existing database and matching key; from the exact 028 source run `git apply --check nexus-auth-demo-final.patch`, `git apply nexus-auth-demo-final.patch`, `npm ci`, `npm run check`, `npm run infra:verify`, `npm test`, `npm run migrate`, `npm start`. For Render use the existing migration role and existing secret environment. Never delete/reset the database.

## ΩMEGA Cognitive Engine V0.10 integration

Incremental integration against the supplied migration-029 application tree
`d33a991a0a18a14f46065bdb300760e6d15b54e1`. The existing precision calculator
and independent numerical verifier remain authoritative. Native bounded expression,
scientific, operational, multilingual, algebraic and classical circuit capabilities
are shared by Computation API, persistent agents, authorized precision missions
and confirmed voice turns. Existing encrypted memory, runtime authorization,
budgets, MCP/A2A, database migrations and local inference are preserved.
See [COGNITIVE_V010_INTEGRATION.md](COGNITIVE_V010_INTEGRATION.md) for comparison,
architecture, security design, reproducible benchmark, installation and limitations.

Validation: final `npm test` **179 total, 177 passed, zero failed, 2 existing
environment-gated skips** (212.120 s); 171 original tests preserved, eight new.
TypeScript and infrastructure checks passed. The original V0.10 unit suite passed
63/63; original and integrated benchmark each passed 500/500 with zero errors
and no LLM calls. Final integrated challenge-2029 native median/P95 was
0.0225/0.3759 ms, not a Mac or end-to-end voice measurement. Initial transient
loopback reset passed in isolation and final full suite. No migration, new
dependency or database reset required. Real PostgreSQL and Chromium virtual
authenticator unavailable; live microphone/speaker and provider validation remain
unverified. See the linked report for exact commands and limitations.

## SINGULARITY 180 post-Cognitive V0.10 increment

Authoritative reconstructed post-integration baseline Git tree
`5cb6856cce90449061ca4f58696191d5c8620841`, migration 029, all 179 existing
tests kept unchanged. Introduces 37 bounded functional local analysis tools
linked to 70 approved objectives, a searchable 180-objective / 30-division /
25-center evidence workbench in the existing ΩMEGA UI, and authorized versioned
record/create/export/revoke/delegation through existing /api/omega. Migration
030 extends the existing artifact kind constraint only; existing encrypted
storage, rotation, RLS, account and agent permissions remain intact. The tools
are scoped evidence toward requirements, not full completion of 70 or 180
objectives. See [implementation and actual acceptance report](singularity/IMPLEMENTATION_REPORT.md)
and [individual capability evidence snapshot](singularity/implementation-evidence.json).
Existing voice, MCP/A2A, CRM, billing, model routing and Cognitive V0.10
implementations remain in place. No deployment, paid service, live provider
access or arbitrary command execution was introduced.

Validation recorded for this increment: TypeScript and static infrastructure
checks passed; full regression 225 tests (223 passed, 0 failed, 2 skipped,
267.299 s), with all 179 original tests unchanged and 46 additions. Local
Singularity examples 185/185; Cognitive benchmarks 500/500, zero errors.
The existing real PostgreSQL concurrency and Chromium virtual-authenticator tests
were skipped in this environment. This is a tested incremental patch, not
full production acceptance of all 180 objectives.

### Post-030 Singularity functional increment

The next increment preserves migration 030, the local configuration and all
225 original tests, adds 18 executable local analysis tools (55 total),
tenant-scoped center activity, entity-state twin snapshots and a bounded
pipeline in the existing encrypted artifact lifecycle. The user deferred
Live Voice Center changes; no voice runtime or setup changes were made.
See [scope, architecture, installation and validation](singularity/COMPLETION_INCREMENT.md)
and the updated [capability evidence snapshot](singularity/implementation-evidence.json).

Validation: 253 total regression tests, 251 passed, zero failed, two skipped
(real PostgreSQL worker concurrency and Chromium virtual authenticator), 28
new tests and all 225 previous tests unchanged. TypeScript/static infra checks
passed. Singularity benchmark 275/275; Cognitive benchmark 500/500. Full
production acceptance of all 180 objectives is not claimed.

### SINGULARITY 180 unified increment (post-030)
See [UNIFIED_INCREMENT.md](singularity/UNIFIED_INCREMENT.md) for architecture, actual implementation, limitations, verification and startup. Migration 031 adds reviewed tenant OMEGA workspace appearance in the existing encrypted artifact store. The manager intelligence dashboard now supports a searchable directory and center-focused execution; the voice engine has patient endpoint detection and explicit turn control. The original capability inventory is unchanged; bounded evidence is not full commercial or production acceptance.

### OMEGA Experience redesign (post-031)
The manager shell, 25-center OMEGA directory/workbench, Live Voice Center,
customer and employee portals, public landing and isolated demo now use a
restructured shared interface. This increment is presentation-only; no
migration or runtime/authentication changes. See
[EXPERIENCE_REDESIGN.md](singularity/EXPERIENCE_REDESIGN.md) for exact scope,
local installation, verification and limitations.
