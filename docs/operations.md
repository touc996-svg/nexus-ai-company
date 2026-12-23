# Operation and interfaces

## Kubernetes and local verification

The minimal Kubernetes manifest is [deploy/kubernetes/nexus.yaml](../deploy/kubernetes/nexus.yaml).
It creates a two-replica Deployment, ClusterIP Service and PodDisruptionBudget. Replace
`nexus:change-me` with an immutable image digest, set `NEXUS_ORIGIN` to the exact HTTPS
origin, and create the `nexus-runtime` Secret in the `nexus` namespace before deployment:

```sh
kubectl create secret generic nexus-runtime -n nexus \
  --from-literal=database-url='postgresql://...' \
  --from-literal=redis-url='rediss://...' \
  --from-literal=nexus-key='<64 hexadecimal characters>'
kubectl apply --dry-run=client -f deploy/kubernetes/nexus.yaml
kubectl apply -f deploy/kubernetes/nexus.yaml
```

Do not commit credentials or use the example origin as production configuration. Validate
the manifest and health wiring locally without starting or modifying a cluster:

```sh
npm run infra:verify
npm test
```

Load verification is a bounded capacity test against an explicitly provided empty disposable
database. It writes synthetic rows only to that database and never to application data:

```sh
export LOAD_POSTGRES='postgresql://127.0.0.1/nexus_capacity'
export LOAD_USERS=1200
export LOAD_CONCURRENCY=30
npm run load
```

Backup verification remains an operator-controlled restore check. CI creates disposable
PostgreSQL and Redis services, dumps to a fresh database, restores with `pg_restore`, and
checks scoped row counts. To repeat locally, use an isolated disposable PostgreSQL container
and follow the restore commands in this document; never point the restore at a running tenant
database. The Restic backup command is `npm run backup`; its `check` action only validates
the repository and does not change application data.

## Deployment

Use one deployment target per environment. AWS ECS Fargate uses supplied private subnets, an existing HTTPS load balancer and an IP target group. Only its load balancer security group can reach task port 8080. The task security group permits outbound traffic. Provide private routes and endpoints or NAT for required dependencies. Azure Container Apps uses the supplied infrastructure subnet, managed identity, registry and HTTPS ingress. Configure certificates, DNS and trusted origin at the edge. Caddy forwards HTTP from 8080 to Node on loopback port 3000. Keep this hop inside the trusted network. Enforce per-client limits at ingress because the Node socket sees the proxy.

Neither module creates shared databases, private cross-cloud networking or replication. Replicas need the same externally managed PostgreSQL, Redis, origin and key. Use verified TLS and private DNS. Running both targets against the same data requires operator-managed routing and database connectivity. Never run independent writable copies of a tenant.

Follow README for migration and runtime roles. Supply secret references through AWS Secrets Manager ARNs or Azure Key Vault URLs. Keep credentials out of ordinary environment maps, Terraform plans, logs and images. Protect Terraform state and restrict access. Deploy an immutable image digest. Use GET /health/live for process checks and GET /health/ready for the database query. Monitor Redis and delivery separately. NEXUS_LOG_EVENTS=1 logs HTTP status and elapsed time to stdout. Use CloudWatch or Log Analytics and alert on readiness failures, errors and aging pending or uncertain rows.

Before release, build the image and run the CI validation commands. Migrate once using an operator checkout with the previous release backed up. Verify sign-in, scoped reads and worker health before moving traffic. For compatible schemas roll back to the last known image digest and corresponding configuration. Otherwise stop writes, restore to a separate database with its matching key and verify before switching endpoints. Reconcile delivery receipts before enabling workers to avoid replaying old sends.

## Backup and key rotation

For local PGlite stop the process before copying the data directory. Protect the key separately. Restore into a fresh NEXUS_DATA directory with the matching key. Verify a fictional login before use.

For PostgreSQL install a matching pg_dump and pg_restore plus restic. Use a database role able to read all protected rows. Set RESTIC_REPOSITORY and RESTIC_PASSWORD_FILE to an initialized encrypted repository and restricted password file. Run `npm run backup` and `npm run backup -- check`. Record the successful snapshot ID and key version together. A failed dump can leave a partial snapshot. Never select a snapshot solely by recency.

Create a fresh empty restore database in an isolated cluster with the nexus_client role and required grant recipients. With pipefail enabled, use the verified snapshot and a maintenance account.

```sh
set -o pipefail
restic dump "$SNAPSHOT_ID" /nexus.dump | pg_restore --exit-on-error --single-transaction --no-owner --dbname="$EMPTY_RESTORE_DB"
```

Verify schema version, counts, grants and a scoped read using the matching key with delivery and workers disabled. Restore missing grants from schema.sql and migrations for older dumps that omitted ACLs. Keep the original database intact.

For PostgreSQL rotation stop every server and worker, verify the backup and supply the maintenance DATABASE_URL, current NEXUS_KEY and distinct random 32-byte hexadecimal NEXUS_NEXT_KEY via secret injection. The maintenance login requires BYPASSRLS or superuser. Run `npm run rotate-key -- --maintenance-window` once. Failure before commit rolls back. On commit update every replica's secret before restarting. Test decryption, login and readiness. Preserve older keys for the backup retention period. Never point an old key at newly rotated data. Recover with a matched snapshot and key if needed.

## Optional interfaces

- AI_PROVIDER defaults to none. Set AI_MODEL with openai and OPENAI_API_KEY or ollama and OLLAMA_URL. OpenAI uses Responses with structured JSON and storage disabled. Ollama uses nonstreaming /api/chat. Only loopback permits HTTP. A selected organization limits retrieval and excludes personal reminders. Review data sharing before enabling models. The browser holds recent turns in memory. A session-bound encrypted token carries up to three abbreviated prior questions for 15 minutes. Each turn checks permissions again. Citation IDs are checked against retrieved documents. Semantic correctness still requires review.
- Mission execution uses the configured AI provider sequentially for planning, research, analysis, critique, bounded replanning, and writing. It searches only relevant authorized workspace knowledge and leaves a citation-backed artifact for manager approval. With `AI_PROVIDER=none`, or no matching authorized knowledge, the mission stays queued and the manager UI explains the blocker; add configuration/knowledge and launch a new mission. No model call is made in these blocked cases. This is not a parallel agent scheduler and does not run tools.
- Cost-aware routing can be configured with `AI_ROUTING_CANDIDATES` as a JSON array of unique `{ "provider", "model", "inputPricePerMillion", "outputPricePerMillion" }` candidates. Prices must be supplied for every candidate. If a tenant has no budget, the lowest-priced known candidate is selected; once a monthly tenant budget is set in the Learning Lab, calls are rejected before dispatch if price data is missing, prior usage is unknown, or the conservative reservation would exceed the limit. Missing provider token usage is recorded as unknown and keeps the reservation held. Configure price estimates carefully; this is not invoice reconciliation.
- The Learning Lab stores encrypted feedback, datasets, and versioned prompt candidates. Evaluation checks expected/forbidden phrases and citation IDs; promotion and rollback require recent step-up and a perfect passing run. Version promotion is audited, but active prompt selection is not yet connected to normal assistant or mission inference. Do not treat this as automatic production learning.
- Manager telemetry is available as authenticated SSE at `/api/telemetry/stream?office=<organization>` with sequence-based `Last-Event-ID` reconnection. Set `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` (or `OTEL_EXPORTER_OTLP_ENDPOINT`) and optionally `OTEL_EXPORTER_OTLP_HEADERS` to enable OTLP/HTTP export; the background worker sends sanitized persisted mission telemetry and stores a per-tenant export cursor only after success. Keep the worker enabled with `NEXUS_WORKERS` and use HTTPS except for loopback testing. This exporter is not comprehensive OpenTelemetry SDK instrumentation.
- Workflow definitions support manual, booking-created/cancelled, and due-time triggers that create approval tasks. Due-time checks run during authenticated manager dashboard refreshes, so they are not a durable scheduler and may be delayed while no manager is active. Task approval does not imply that an arbitrary external action has run.
- Delivery requires NEXUS_DELIVERY=live and provider credentials. NEXUS_WORKERS=off suspends background processing. Pending means queued. Accepted indicates provider submission. Delivered indicates a terminal provider event, including call completion, which cannot establish who answered. Definite rejections may fail immediately. Unknown results and expired sending leases become uncertain. Inspect provider records by task or receipt ID before manual reconciliation. Never automatically resend uncertain rows.
- Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE and VOICE_OFFICE for one incoming number. Use POST /hooks/twilio/voice and /hooks/twilio/sms. Outbound traffic requests /hooks/twilio/status. Preserve the exact public URL and query for signature checks. VOICE_LANGUAGE accepts en-US, es-US or fr-FR. VOICE_TRANSFER optionally specifies a fixed E.164 destination. After five-minute pairing say “agent” or “agente” for transfer. Outbound calls are notification calls requested by a verified, consenting user. SMS STOP revokes both permissions.
- Set RESEND_API_KEY, EMAIL_FROM and RESEND_WEBHOOK_SECRET. Subscribe /hooks/resend/status to email.delivered, email.failed, email.bounced and email.suppressed. Use portal notification settings to opt out. Push requires VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT and browser permission. Push acceptance does not establish device delivery.
- Calendar export downloads a UTC iCalendar file for open bookings with one-hour events. INTEGRATIONS_JSON maps organization IDs to optional fhir and insurance objects, each with HTTPS url and bearer token. A manager maps a connected customer ID per organization and adapter. FHIR reads Appointment?patient=Patient%2Fidentifier and filters Bundle entries by exact participant reference. Insurance reads claims?member=identifier and requires a claims array containing string id, member, status and updated. Both return at most 50 matching entries from one response. No writes, adjudication or vendor certification are implied.

## V2 feature boundaries

- Database migration 007 adds organization- and manager-scoped agent profile configuration. The marketplace's usage and cost values are planning targets only; no autonomous runtime currently enforces them. Profiles are not enabled for execution by being configured.
- Managers must complete MFA or passkey step-up within ten minutes before saving agent configurations. Selected knowledge sources are checked against the active organization before persistence. Profiles include explicit restrictions for healthcare, legal, financial, employment, and other consequential decisions.
- Passkeys use WebAuthn/FIDO2 with required user verification, origin/RP checks, expiring session-bound challenges, and revocation. The browser requests biometric verification from the device; raw biometrics never reach NEXUS. Passwordless login and physical-device ceremonies require separate implementation/validation.
- The 42 industry entries are reusable configuration templates. Suggested workflows, agent names, integration needs, and compliance cautions are not live automation, vendor integrations, or regulatory certifications.
- Live model inference, telephone operation, email/SMS delivery, and real-time voice depend on separately configured providers and credentials. A configured adapter or stored upload does not establish successful external execution.
