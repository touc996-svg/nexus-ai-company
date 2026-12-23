# Historical verification — 2026-12-22

## Latest V2 extension verification

- `npm run check`: passed.
- `npm test`: 49 passed, 0 failed after the 42-industry, passkey revocation, and Agent Marketplace additions.
- `npm audit --omit=dev`: 0 vulnerabilities.
- Authenticated manager browser walkthrough: all 17 modules opened at desktop 1440×900; Agent Marketplace showed 22 profiles. At mobile 390×844, the editor remained usable and document width matched the viewport.
- `/health/ready` returned `{"ok":true}` after the server restart and temporary QA account cleanup.
- Only the explicit temporary `visual.qa.manager` account was disabled after screenshots; existing business records were preserved.
- External-provider calls and passkey ceremonies on a physical or virtual authenticator were not tested.

## Implemented and exercised

- Assistant with OpenAI and Ollama mocks, organization and audience filters, citation checks, multilingual fallback, bounded session-specific follow-ups and team requests. The assistant cannot change bookings. Users confirm changes in the portal.
- Twilio pairing, language selection, transfer requests and call history. Verified enrollment, opt-out, reminders, worker claims and callback processing. Tests cover invalid signatures, duplicate email callbacks, early voice callbacks and uncertain sends.
- Public browsing, registration, MFA, company creation, manager dashboard, invitations, assignments, booking conflicts, customer ETA updates, logout, recovery, role revocation and rate limiting.
- Calendar export, scoped FHIR appointments and member-filtered claims with mock responses. PWA manifest, public offline page, install prompt handling and optional push.
- Docker, AWS and Azure configuration, CI workflow, demonstration, architecture diagram, operations guide and portfolio entry.

## Earlier checks run

- `npm run check` and `npm test` passed, 40 tests including the React bundle in jsdom, key rotation rollback and a restored PGlite login.
- `bash scripts/verify-services.sh` passed with 11 server tests on PostgreSQL 17 and Redis 7. A separate pg_restore target matched account count and maximum ID and allowed an application-role read.
- `npm run load` exercised 1,200 assigned-work reads at concurrency 30 on each database. PostgreSQL recorded zero errors and 783 ms p95. PGlite recorded zero errors and 1,309 ms p95. These local measurements exclude provider traffic.
- Headless Chrome passed a 375 × 812 viewport check, visible business navigation, service worker cache inspection and offline reload after the origin stopped. The initial browser-only offline simulation timed out. Safari, Firefox, Edge, physical phones, OS installation and live push remain untested.
- Docker build and Caddy validation passed. Caddy emitted a formatting warning. Terraform formatting and both provider validations passed after refreshing platform checksums and retrying startup. Actions YAML parsed locally.

## Limits and activation

No remote CI run was observed. The workspace had no Git metadata. No publication, paid provisioning or live messaging took place. See [operations](operations.md) for supported contracts and settings.

Activation requires external model access or a running Ollama instance, a Twilio number and transfer destination, verified email sender and webhook signing secret, push keys, optional OIDC registration, authorized FHIR and claims endpoints and reviewed mappings. Hosted operation requires a registry, networking, HTTPS, managed secrets, PostgreSQL, Redis and monitoring. Validate live provider behavior separately. The local restore tests did not exercise an encrypted restic repository. Model citation validation does not prove every generated statement. Conversation continuity is short-lived. Voice history records events rather than recordings.
