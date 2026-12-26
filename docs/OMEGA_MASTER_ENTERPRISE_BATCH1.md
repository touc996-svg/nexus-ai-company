# Master Enterprise Intelligence Upgrade — batch 1 engineering handoff

Scope: operational foundation of the approved master upgrade, not completion of its 26 parts or all 16 additional improvements. This is an incremental patch, not a replacement architecture. Local authoritative implementation baseline reconstructed from the prior verified migration-032 tree, Gemini Live integration and Gemini-only patch. No remote reconciliation or production deployment was performed.

## Integrated behavior

- Existing Business Operations hosts a shared industry template workbench. An existing manager with recent strong verification can provision a separate fictional organization with a published catalog. Provisioning is idempotent per owner/template.
- VANTERRA FITNESS & SPA (500 fictional member profiles, 35 synthetic staff), AURELIS DENTAL GROUP (350 fictional patient profiles, 25 synthetic staff), VELMONT GRAND HOTEL (600 fictional guest profiles, 65 synthetic staff). These are private synthetic rows in each tenant, not identities, employee credentials, HR records, actual patients, or active AI agents. The requested 12/10/15 AI roles are planned metadata only.
- Shared persisted catalogs include named offerings, supplied price points, memberships, room categories, employment vacancies, listed benefits, policies, amenities and business hours. Capacity choices and room counts are synthetic assumptions where not specified. 120 hotel rooms represented by pooled category counts, not individual assigned room records. Fictional contact addresses are non-deliverable.
- One deterministic quote path validates strict input, exact integer cents, inclusive package components, recurring/one-time/nightly/stay rates, availability, operating hours, occupancy, bounded horizons, and explicit confirmation. No LLM pricing or paid dependency. Quotes expire after 15 minutes. Confirmation serializes by site and rechecks capacity. Cancellation releases modeled capacity. Application submit/review/withdraw and membership enroll/freeze/resume/cancel persist state. No financial charge or actual hiring, treatment or employment.
- Three public sites share a catalog-driven component and distinct original themes. Public reads contain only fictional catalog data and revision; no profile, payment, identity, or operational data is returned. Public pages are read-only in this batch. Site publication changes require recent strong verification.
- Existing tenant knowledge/version pipeline stores encrypted catalog/policy/careers documents. Existing Live Intelligence business telemetry reads grouped operation counts. No duplicate LLM, voice engine, or new AI provider. Gemini-only Live Voice and existing provider routing remain untouched.
- Migration 033 is additive. Existing migration files, key rotation logic, provider configuration, registry, test files and model assets are not replaced. An existing installation must stop its server and migrate before restart. Do not remove DB lock while a process owns it.

## Reproducible scenario checks

Use Business Operations as a verified manager. Create the three companies, select each workspace via Account & access, and open its public site. Try:
- VANTERRA: Premium $79.99 + enrollment $49 + 5 training sessions $375 = $503.99. Confirm, freeze, resume, cancel. A second active membership for the same synthetic profile is refused.
- AURELIS: exam $95 + cleaning $120 + bitewing $75 = $290. Check weekday availability; included cleaning cannot be charged again on the $249 new patient package. This is a fictional administrative quote, not clinical advice or a treatment decision.
- VELMONT: Family Suite $349 x 3 nights + breakfast $25 x 4 guests x 3 nights + self-parking $30 x 3 nights = $1,437; separate modeled incidental authorization $300 (not a charge). Two Presidential Suite category confirmations exhaust its configured capacity; cancelling one releases capacity.
- Submit, review and withdraw one fictional application; try repeating request ID, using an unrelated tenant and unpublishing a catalog. Counts and audit history reflect stored operations, not generated analytics.

## Boundaries and not yet implemented

This batch intentionally does not claim all master scope functional. Still unimplemented in the new upgrade: customer-authenticated self-service booking, payment/refund processing, actual membership renewals, paid freezes and reactivation policies, promotions, eligibility verification, facility and class schedules/instructors/wait lists/attendance, individual room inventory and assignment, seasonal pricing, hotel check-in/out and housekeeping, cancellation fee enforcement, insurance estimation/preauthorization, secure record requests, recruitment document ingestion and actual staffing/agent provisioning, public receptionist actions, notifications, real historical activity and the requested 750 evaluations. Dental and fitness appointment durations and capacity are modeled assumptions; no clinical or nutrition decisions. Hotel breakfast assumes one serving per guest per night; only demo zero tax is calculated. Membership states are not a billing or entitlement engine. Time slots use New York wall-clock minutes, not DST-aware UTC instants. Public website identity/contact details are fictional. No real card handling.

The remaining named architecture extensions (Gateway, Creative Studio, advanced document and multimodal intelligence, Synapse/Continuum, Cortex, Operator, Automate, Workforce, Pulse/Oracle/Sentinel, Genesis/Forge, connector expansion, advanced governance, production validation and the remaining enterprise modules) are not newly completed by this patch. Existing functionality in those domains is retained, not certified anew. No provider credentials, external delivery, real Gemini audio, full browser visual validation or production readiness are established by this patch.

## Validation commands

`npm run check`, `npm run infra:verify`, `npm test`, `node --import tsx --test tests/industry-operations.test.ts`. The new tests exercise real embedded PostgreSQL/PGlite and the actual HTTP application, plus upgrade from migration 032. Separate PostgreSQL deployment/concurrency, real browser authentication, and live external provider behavior require independent runtime verification.

An optional browser acceptance script is included: `NEXUS_TEST_CHROMIUM=/path/to/chromium node --import tsx scripts/verify-industry-browser.ts`. It attempts the three public sites at desktop/tablet/mobile widths and checks real catalog search and no horizontal overflow. This environment's Chromium wrapper points to a missing executable, so the browser runtime checks could not be completed.

### Recorded independent validation

- Full suite: 291 tests, 289 passed, 0 failed, 2 skipped; 177.023 seconds. All 287 baseline tests preserved; four added tests passed.
- Existing conditional skips: external PostgreSQL concurrent-worker test and Chromium virtual-authenticator WebAuthn test. No tests removed or weakened.
- TypeScript check and infrastructure static verification passed. The standalone browser script also type-checks; actual browser execution is blocked as described above.
- Actual HTTP test verifies authorized provisioning and access, same-origin POST protection, anonymous denial, unauthorized tenant denial, public catalog and application bundle.
- Clean baseline Git patch applicability verified. No remote push or deployment.
