# Authentication and public demo — migration 029

The previous time-based authentication factor is permanently retired. Its enrollment and verification API operations, QR UI, password challenges, and application dependencies are removed. Migration 029 preserves account IDs, password hashes, memberships, permissions, encrypted business data and historical factor ciphertext (renamed retired columns, rotated only for maintenance). Stale pending challenges are not usable. Formerly protected accounts retain a protection flag; weak sessions for those accounts are invalidated. Existing strong sessions retain their original expiration and can securely link a contact while their administrative proof is recent.

## Sign-in and administrative identity verification

Register a username/password, or select **Register with verified email or phone** for contact verification. Sign in with email or username and password, or use a registered discoverable passkey. An account that never had an independent factor can reenter its password to authorize administration. This is single-factor password reauthentication, not two-factor MFA; link a verified contact or passkey for independent assurance. If a contact or passkey is enrolled, password alone cannot satisfy administrative verification. Password + verified email/SMS code or user-verified passkey satisfies the existing recent step-up gates. New SSO-only accounts may register their first passkey in a fresh verified OIDC session and then verify it before obtaining administrative access.

A previously protected username/password login creates only a restricted ten-minute challenge session (no private APIs). Complete it with verified contact/password or a pre-enrolled passkey. Password-only sign-in never downgrades this protection. A saved high-entropy recovery code may recover an unlinked account; linked accounts retain their independent factor. If neither a verified contact, passkey nor saved code is available, the authorized operator must independently verify identity before issuing a one-use, 15-minute migration recovery credential. Do not use notification email addresses or self-asserted contacts as proof.

After verified out-of-band identification, stop the embedded server (PostgreSQL installations can use the authorized operator CLI with the appropriate DB role), then run:

```sh
NEXUS_CONFIRM_MIGRATION_RECOVERY='existing-username' \
  node --import tsx backend/admin.ts migration-recovery existing-username
```

The CLI generates a high-entropy private recovery credential (not a six-digit OTP), stores only its digest, and audits issuance. Deliver it privately to the independently verified owner; they use **Recover account** with username, credential and new password. Do not publish the credential or record it in logs. Do not issue one solely because a requester knows a password or mutable email. If identity cannot be established, fail closed rather than grant access. No old factor code or replacement account is needed.

## Email configuration and recovery

Authentication delivery now recognizes `RESEND_API_KEY` with a nonempty configurable `EMAIL_FROM` even when `NEXUS_DELIVERY=live` is absent. Previously the session capability response, challenge endpoint and sender all required the global live flag. Authentication email capability is separate from business notification/telephony sending, and the exact same check is used by the session response and challenge adapter. Explicit `NEXUS_DELIVERY=off` or `disabled` disables automatic auth email activation. Restart the server after environment changes; exporting variables into another terminal does not change an already-running process. Set secrets via Render's environment UI. Without a configured sender, the existing restricted Resend sandbox sender `onboarding@resend.dev` is used; it only delivers to the authorized recipient permitted by Resend. For public registration, configure an authorized/verified sender domain. No paid domain is required for the public no-registration demonstration.

```sh
# Export the real key securely in your own terminal or secret manager; do not commit it.
export EMAIL_FROM='onboarding@resend.dev'
# Optional: NEXUS_DELIVERY=live also enables configured business delivery channels.
npm start
```

Delivery uses real Resend HTTP requests to the fixed API, bounded timeout, no redirects, unique idempotency key and no OTP exposure. Test fixtures capture codes only inside tests. OTPs are six random digits, HMAC-protected, intent/contact bound, single-use and expire in five minutes; maximum five attempts and five sends/hour with a 60-second resend cooldown. Unknown addresses and delivery errors return generic responses. A request acceptance is not proof of delivery. SMS is optional and requires its existing configured provider. Authentication contact records are immutable and encrypted; notification contacts are never promoted automatically.

Email/SMS recovery resets the password, revokes old sessions and consumes the code. For protected, passkey-enrolled or active team accounts, it additionally requires an independently issued recovery code, preventing email-only compromise from creating both factors. An existing passkey permits signing in and generating recovery codes. Recovery never creates a strong session.

## API, session and security

- `POST /api/account`: register, login (email or username), logout, stepUp (password only for an account with no independent factor), recover, devices, revokeDevice, invitations and membership operations. Old setup and verify operations are rejected by schema.
- `POST /api/contact-auth`: start/finish with channel, address and purpose register/login/recover/bind/stepup. Bind/stepup start requires current password and session/account identity. Finish requires id and six-digit delivered code; register requires name/password and recovery requires new password plus independent recovery credential where applicable.
- `POST /api/passkey-login`: loginOptions, loginVerify (user verification, origin, RP ID, signature, counter and single-use flow challenge). Existing signed-in passkey endpoints support registration, verification, list and revocation.
- Strong proof rotates cookies and preserves original issued time during step-up. Remembered sessions: 30 days absolute, seven days idle; administrative verification expires after ten minutes. Device revocation is owner-scoped and requires recent reauthentication to revoke other devices. No role, tenant, agent budget, credential, connector or approval policy is weakened.
- The Command Center reacts to explicit same-origin reauth/mfa_required denials, displays eligible verification methods, and never replays uncertain operations. Review and resubmit manually.

## Public demonstration and database safety

The public landing buttons reveal information and an interactive browser-local demo. No demo identity, tenancy, session, token, production data, server mutation, external tool execution or model call is created. Fictional CRM/knowledge records and deterministic mission, connector and receptionist previews are labeled; analytics count only local preview changes. The private dashboard/voice infrastructure is unchanged.

The embedded store acquires an atomic directory lock at the canonical `NEXUS_DATA/.embedded-open` before opening PGlite. A competing process fails closed. Normal close releases the lock. After a hard crash, inspect the `owner` PID and independently verify **all** processes using that database are stopped (including admin/maintenance processes). Only then remove the stale lock directory, not any database or key files. Do not remove a live lock. PostgreSQL uses its existing database concurrency mechanisms and is unaffected.

## Install from the exact latest 028 source

Stop the server, securely back up the database and encryption key, then:

```sh
git apply --check nexus-auth-demo-final.patch
git apply nexus-auth-demo-final.patch
npm ci
npm run check
npm run infra:verify
npm test
npm run migrate
npm start
```

The migration runner applies 029 incrementally; it never resets the database. For production PostgreSQL use the existing migration role before switching to the runtime role. Deploy only after external environment acceptance. No live infrastructure changes were performed.
