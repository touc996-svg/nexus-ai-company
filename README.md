# NEXUS AI COMPANY

## Engineering Impact & Verified Results

### Problem
Fragmented business operations introduce scheduling conflicts, unauthorized access, inconsistent communication and uncontrolled AI costs.

### Solution
Engineered a secure multi-tenant enterprise platform with hybrid RAG, workflow automation, specialized AI agents and human approval gates.

### Verified Results

| Metric | Result |
|---|---|
| Automated tests | 71 passed, 0 failed |
| Test execution | 21.79 seconds |
| Dependency audit | 0 reported vulnerabilities |
| Historical load test | 1,200 authenticated reads |
| Historical concurrency | 30 requests |
| Historical PostgreSQL p95 | 783 ms |
| Historical load test errors | 0 |
| Industry profiles | 42 |

### Engineering Evidence
- Tenant isolation and unauthorized access prevention verified.
- Concurrent booking conflicts prevented.
- Invented AI citations rejected by validation tests.
- Tenant budget enforcement verified before provider dispatch.
- Human approval gates and notification safety tested.

### Live Demo & Source Code
- [Live application](https://nexus-ai-company-demo-yr5s.onrender.com)
- [Readiness endpoint](https://nexus-ai-company-demo-yr5s.onrender.com/health/ready)
- [Server implementation](server.ts)
- [Backend modules](backend/)
- [Automated tests](tests/)

Verification: December 23, 2026. Historical benchmarks are local measurements. Live external providers require separate validation.

---
**One Platform. Infinite Intelligence.**  
**Connect. Automate. Understand. Evolve.**

NEXUS combines existing customer, appointment, and workforce operations with an authenticated enterprise intelligence command center. It includes a 42-industry configuration registry, organization-scoped knowledge and memory foundations, bounded mission records, and a configurable specialized-agent marketplace. Agent profiles are configuration only: they do not independently execute tasks, enforce cost limits, or bypass human approval.

**Use fictional data only.** The React portal and Node API run locally or against PostgreSQL and Redis. The repository has no live hospital, insurance, telephony or AWS/Azure connections.

WebAuthn passkeys are supported for device-based verification and sensitive-action reauthentication. Biometric checks occur on the user's device; NEXUS stores public-key credential metadata only. Discoverable passkey login and administrative verification are covered by a signed software fixture; physical authenticator and Touch ID validation requires a supported browser/device.

## Run locally

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run check
npm test
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) using that exact host. Choose **Sign in ↗**, then **Create your account**. Use a fictional name, a username such as `shop.lead` and a unique password of 15–160 characters. Each account starts with a personal workspace. There are no default staff credentials.

The default single-process setup stores embedded PostgreSQL (PGlite) in `.nexus/pg` and a local encryption key in `.nexus/key`. Set `NEXUS_DATA` to change the directory for both the server and CLI. Keep the key private and back it up separately. A missing or mismatched key prevents access. The older shared `demo.sqlite` is left untouched. This version starts with empty accounts and does not import the shared data.

## Demonstrate a new company

For a fresh, isolated demo after installing dependencies, run the following in a new shell with no provider or database variables set.

```sh
export NEXUS_DATA="$(mktemp -d)"
npm start
```

Browse the directory before signing in. Choose **For businesses**, register and complete administrative verification. Enter a fictional company, select an industry, company size, objectives, preferred language, services and New York booking hours. The creator becomes its manager. The authenticated Intelligence Command Center includes Mission Control, Business Solutions, and the Agent Marketplace. Marketplace profiles can be configured for future authorized use; they do not execute autonomously. Use **Account & access** to invite registered customers and employees by username. Redeem each invitation in its own browser profile. Follow the booking exercise below with your new organization, or use the CLI for a bundled provider.

## Activate a manager for a bundled provider

1. Register `shop.lead`. Open **Account & access** and choose **Verify password for manager access** (when no independent factor is registered), or verify using the registered contact and password or passkey. Generate one-use recovery codes in **Recovery & phone** and store them separately. Link a verified email or passkey to strengthen your account.
2. Stop the local server with Ctrl+C so only one process opens the embedded database. From the same directory, run the following commands.

   ```sh
   npm run invite -- tire manager shop.lead
   npm start
   ```

3. Copy the single-use invitation from the terminal privately. It expires in 24 hours and only works for that account. Sign in again if needed. Under **Account & access**, select **Use invitation code** and enter it. Choose the Brooklyn Tire Co. workspace.
4. Register a separate employee account in a different browser profile. As manager, invite the existing username to the team. The employee must verify administrative access before redeeming the code. Managers can also invite customers. Only the operator CLI can issue manager invitations.

The provider ID in the command can be `tire`, `clip`, `garage`, `fix`, `house`, `salon`, `hospital`, `haven` or `clinic`. The last three require an invitation for customer access. All providers are fictional.

## Follow one booking across three accounts

1. As a customer, connect to Brooklyn Tire Co. and reserve a slot.
2. As its manager, open **Work queue** and assign that booking to the employee.
3. As the employee, update the estimated finish time. In the customer workspace, check the notification and ask “Ki lè machin mwen an ap pare?” in **Ask Nexus**.
4. As the manager, revoke that employee's membership. The server unassigns their work and rejects further access to that organization. A second customer cannot see the first customer's booking.

English, Haitian Creole, French and Spanish are bundled. Other translations, speech and on-device model support depend on the browser. Local intent rules handle common questions. The portal takes dates and status from the booking record. Reminders use a background worker. Provider delivery is disabled by default.

## How access works

| Component | Responsibility |
| --- | --- |
| [Account service](backend/accounts.ts) | Registers users, checks passwords, rotates server-side sessions, verifies password reauthentication, verified contact codes and passkeys and checks invitations. Sessions expire after 30 minutes without a qualifying write or eight hours total. |
| [HTTP server](server.ts) | Checks origin and host, validates commands and sets HTTP-only cookies. Rate limits use Redis when configured and process memory otherwise. |
| [Workspace API](backend/hub.ts) | Derives the role from an active membership on each request. Customers see their bookings, employees see assigned work and managers see their organization. Stale writes return HTTP 409. |
| [PostgreSQL schema](schema.sql) | Applies row-level policies to bookings, activity, connections, calendars and reminders. A unique provider and time pair prevents double booking. Activity and security events are recorded separately. |
| [Data protection](backend/security.ts) | Uses scrypt for passwords and AES-256-GCM for display names, historical encrypted retired factor records, booking details, reminder content and activity payloads. Identifiers, membership, time slots and event metadata remain queryable. |
| [Enterprise services](backend/enterprise.ts) | Scopes memory, knowledge sources, missions, telemetry and agent profile settings to the authenticated organization. Manager profile updates require recent MFA/passkey verification. |
| [Agent registry](lib/agent-marketplace.ts) | Defines 22 role-specific profiles, capabilities, suggested permissions, industry compatibility and safety boundaries. Configuration does not imply an active execution runtime. |
| [Passkeys](backend/passkeys.ts) | Validates WebAuthn registration/authentication ceremonies, updates the session step-up timestamp, and supports credential revocation without storing biometric data. |

## Configure a hosted environment

Provision infrastructure separately. Use a secret manager for credentials and keys.

1. Start with a dedicated empty PostgreSQL database. Set `DATABASE_URL` for a migration owner that can create and assume the `nexus_client` role. Run `npm run migrate`.
2. Grant `nexus_client` to a separate runtime login that can assume it. Use a non-owner login without superuser, bypass-RLS or schema creation privileges. Switch `DATABASE_URL` to that login with `sslmode=verify-full`.
3. Set `NODE_ENV=production`, `REDIS_URL` using `rediss://`, and `NEXUS_KEY` to 32 random bytes encoded as 64 hexadecimal characters. Keep the same key across replicas and restores.
4. Set `NEXUS_ORIGIN` to the exact public HTTPS origin without a trailing slash. Terminate TLS at a trusted proxy, preserve the original Host header and forward to `127.0.0.1:PORT` (default 3000). The application sees the proxy socket address for IP limits. Review those limits and configure per-client throttling at the edge.
5. To enable OpenID Connect, set `OIDC_ISSUER` to the HTTPS issuer and supply `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. Register the exact callback at `NEXUS_ORIGIN/auth/callback`. SSO accounts are separate identities. Email addresses do not link accounts. Staff enroll a passkey from their fresh SSO session or use an existing independent factor.
6. Run `npm start`. For external PostgreSQL the operator CLI can issue the first manager invitation while the server is running.

## Verification and limits

Run `npm run check` and `npm test`. For integration tests set `TEST_POSTGRES` and `TEST_REDIS` to **disposable, isolated test services** with an empty database and schema bootstrap privileges. Never point these variables at a live deployment.

The [tests](tests) cover cross-account access, enrollment, expired sessions, staff revocation, booking conflicts, persistence, the served React bundle in jsdom and a simulated OIDC issuer. Run `npm run load` with LOAD_POSTGRES unset for an in-memory capacity exercise. Run `bash scripts/verify-services.sh` with Docker for disposable PostgreSQL and Redis tests, a restore drill and a separate capacity database. The generated report covers authenticated assigned-work reads only. Run `node --import tsx scripts/browser-smoke.mjs` for the mobile and offline check. Set CHROME_BIN to the Chrome executable outside the default macOS installation. The script uses a temporary profile and an in-memory database.

## Architecture

```mermaid
flowchart LR
  Client[Public directory and authenticated React PWA] -->|HTTPS| Edge[ALB or Azure ingress]
  Edge -->|HTTP 8080| Caddy
  Caddy -->|loopback 3000| API[Node API and worker]
  API -->|scoped transactions| PG[(PostgreSQL)]
  API --> Redis[(Redis rate limits)]
  API -->|optional scoped context| Model[OpenAI or Ollama]
  API -->|mapped reads| External[FHIR and claims]
  API -->|outbox| Delivery[Twilio / Resend / Web Push]
  Delivery -->|signed Twilio and Resend callbacks| Edge
```

Local development connects directly to Node and defaults to PGlite and process-local limits. See [operations and interfaces](docs/operations.md), [verification status](docs/completion-status.md) and [portfolio entry](docs/resume-entry.md). No clinical use or regulatory compliance is claimed.

The enterprise API keeps manager-only agent configuration inside the same organization-scoped transaction and row-level security boundary as the existing workspace. The registry supplies static profile metadata; configured usage/cost targets are not enforced until an authorized runtime is implemented. Passkey private-key proofs are verified server-side, while biometric unlock remains device-local.

## OMEGA intelligence workbench (migration 026)

The existing V3 Manager Command Center includes an OMEGA Intelligence workspace for versioned tenant snapshots, deterministic forecasting and simulations, capacity planning, code-free Genesis/agent/workflow drafts, local model cards and benchmark gates, research records and scoped policies. It uses the existing persistent V3 runtime and security controls; drafts are not automatically enabled. No separate service, paid API or model weights are required. Start with the [OMEGA handoff](docs/OMEGA_HANDOFF.md) and [114-objective matrix](docs/OMEGA_FEATURE_MATRIX.md). The increment does not claim completion of V3–V13.


### Authentication retirement and public recruiter demo (migration 029)
The final authentication system supports email or username/password, verified contact codes, passkeys, 30-day remembered sessions and independent recovery credentials. The previous time-based factor is retired; old encrypted records are retained for data preservation and key rotation only. Previously protected accounts must verify an existing linked contact, passkey, or independent recovery credential before access. See [authentication and migration instructions](docs/OMEGA_AUTHENTICATION.md).

**Explore Platform** describes the features. **Try Live Demo** opens an isolated browser-only Command Center with fictional sample data, interactive drafts, deterministic workflow/connector/voice previews and measured local preview counts. It never authenticates as a manager, calls private APIs, executes external tools or reports live AI results. The production dashboard remains available after authorized sign-in.

Render remains the existing deployment blueprint. No paid authentication provider, AI API or extra infrastructure is mandatory for this restricted demonstration.

### Local cognitive computation (V0.10 integration)

Use the existing Command Center → ΩMEGA → Computation & verification → Cognitive
computation, or run a supported calculation through an authorized custom agent,
precision mission, or confirmed voice turn. The existing exact-decimal financial
calculator remains authoritative; the shared native kernel adds bounded expression,
scientific and circuit computation with no additional service or paid API.
Run `node --import tsx scripts/cognitive-benchmark.ts` to reproduce the supplied
V0.10 challenge/generalization cases. See
[architecture, security limits and verification](docs/COGNITIVE_V010_INTEGRATION.md).

### ΩMEGA Singularity intelligence and evidence

The existing ΩMEGA command center includes a manager-scoped workbench for the
180-objective inventory and 37 executable bounded analysis tools. It stores
versioned results in the existing encrypted OMEGA artifact store (migration
030). Tool availability is partial scope, not a claim that all objectives are
complete. See [actual implementation and acceptance evidence](docs/singularity/IMPLEMENTATION_REPORT.md).
Reproduce the local example benchmark with
`node --import tsx scripts/singularity-benchmark.ts`.

The post-030 integration adds a directory showing scoped activity for all 25
centers, actual versioned Digital Twin entity comparisons, and 18 new local
tools including bounded multi-step analysis pipelines (55 tools in total).
See [post-030 implementation and limitations](docs/singularity/COMPLETION_INCREMENT.md).

**SINGULARITY 180 unified increment:** [installation, architecture, verification and known limits](docs/singularity/UNIFIED_INCREMENT.md). Existing deployments retain their records and private configuration; migration 031 extends the reviewed encrypted workspace appearance artifact.
