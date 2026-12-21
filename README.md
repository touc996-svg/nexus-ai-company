# nexus-ai-company
NEXUS AI Company is a multilingual, AI-powered enterprise platform designed to unify customer service, intelligent automation, appointment scheduling, real-time tracking, and secure communication across industries, with role-based access and hybrid AWS–Azure architecture.

**Use fictional data only.** The React portal and Node API run locally or against PostgreSQL and Redis. The repository has no live hospital, insurance, telephony or AWS/Azure connections.

## Run locally

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run check
npm test
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) using that exact host. Choose **Create account**. Use a fictional name, a username such as `shop.lead` and a unique password of 15–160 characters. Each account starts with a personal workspace. There are no default staff credentials.

The default single-process setup stores embedded PostgreSQL (PGlite) in `.nexus/pg` and a local encryption key in `.nexus/key`. Set `NEXUS_DATA` to change the directory for both the server and CLI. Keep the key private and back it up separately. A missing or mismatched key prevents access. The older shared `demo.sqlite` is left untouched. This version starts with empty accounts and does not import the shared data.

## Activate the first manager

1. Register `shop.lead`. Within ten minutes of signing in, open **Account & access** and choose **Enable two-step verification**. Scan the QR code in an authenticator app and enter the six-digit code. Keep the authenticator available. There is no self-service MFA recovery yet.
2. Stop the local server with Ctrl+C so only one process opens the embedded database. From the same directory, run the following commands.

   ```sh
   npm run invite -- tire manager shop.lead
   npm start
   ```

3. Copy the single-use invitation from the terminal privately. It expires in 24 hours and only works for that account. Sign in again if needed. Under **Account & access**, select **Use invitation code** and enter it. Choose the Brooklyn Tire Co. workspace.
4. Register a separate employee account in a different browser profile. As manager, invite the existing username to the team. The employee must enable two-step verification before redeeming the code. Managers can also invite customers. Only the operator CLI can issue manager invitations.

The provider ID in the command can be `tire`, `clip`, `garage`, `fix`, `house`, `salon`, `hospital`, `haven` or `clinic`. The last three require an invitation for customer access. All providers are fictional.

## Follow one booking across three accounts

1. As a customer, connect to Brooklyn Tire Co. and reserve a slot.
2. As its manager, open **Work queue** and assign that booking to the employee.
3. As the employee, update the estimated finish time. In the customer workspace, check the notification and ask “Ki lè machin mwen an ap pare?” in **Ask Nexus**.
4. As the manager, revoke that employee's membership. The server unassigns their work and rejects further access to that organization. A second customer cannot see the first customer's booking.

English, Haitian Creole, French and Spanish are bundled. Other translations, speech and on-device model support depend on the browser. Local intent rules handle common questions. The portal takes dates and status from the booking record. Reminders run during sync. Email and SMS delivery are simulated.

## How access works

| Component | Responsibility |
| --- | --- |
| [Account service](backend/accounts.ts) | Registers users, checks passwords, rotates server-side sessions, verifies authenticator codes and checks invitations. Sessions expire after 30 minutes without a qualifying write or eight hours total. |
| [HTTP server](server.ts) | Checks origin and host, validates commands and sets HTTP-only cookies. Rate limits use Redis when configured and process memory otherwise. |
| [Workspace API](backend/hub.ts) | Derives the role from an active membership on each request. Customers see their bookings, employees see assigned work and managers see their organization. Stale writes return HTTP 409. |
| [PostgreSQL schema](schema.sql) | Applies row-level policies to bookings, activity, connections, calendars and reminders. A unique provider and time pair prevents double booking. Activity and security events are recorded separately. |
| [Data protection](backend/security.ts) | Uses scrypt for passwords and AES-256-GCM for display names, authenticator secrets, booking details, reminder content and activity payloads. Identifiers, membership, time slots and event metadata remain queryable. |

## Configure a hosted environment

Provision infrastructure separately. Use a secret manager for credentials and keys.

1. Start with a dedicated empty PostgreSQL database. Set `DATABASE_URL` for a migration owner that can create and assume the `nexus_client` role. Run `npm run migrate`.
2. Grant `nexus_client` to a separate runtime login that can assume it. Use a non-owner login without superuser, bypass-RLS or schema creation privileges. Switch `DATABASE_URL` to that login with `sslmode=verify-full`.
3. Set `NODE_ENV=production`, `REDIS_URL` using `rediss://`, and `NEXUS_KEY` to 32 random bytes encoded as 64 hexadecimal characters. Keep the same key across replicas and restores.
4. Set `NEXUS_ORIGIN` to the exact public HTTPS origin without a trailing slash. Terminate TLS at a trusted proxy, preserve the original Host header and forward to `127.0.0.1:PORT` (default 3000). The application sees the proxy socket address for IP limits. Review those limits and configure per-client throttling at the edge.
5. To enable OpenID Connect, set `OIDC_ISSUER` to the HTTPS issuer and supply `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. Register the exact callback at `NEXUS_ORIGIN/auth/callback`. SSO accounts are separate identities. Email addresses do not link accounts. Staff still complete local two-step verification.
6. Run `npm start`. For external PostgreSQL the operator CLI can issue the first manager invitation while the server is running.

## Verification and limits

Run `npm run check` and `npm test`. For integration tests set `TEST_POSTGRES` and `TEST_REDIS` to **disposable, isolated test services** with an empty database and schema bootstrap privileges. Never point these variables at a live deployment.

The [tests](tests) cover cross-account access, enrollment, expired sessions, staff revocation, booking conflicts, persistence, the served React bundle in jsdom and a simulated OIDC issuer. The 1,200-person fixture checks visibility sequentially. Concurrent load at that scale remains untested.

Before onboarding real organizations, validate an actual identity provider, build account recovery and key rotation procedures, test backup restoration and load, integrate monitoring and notification workers, and complete an independent security and privacy review. No clinical use or regulatory compliance is claimed.
