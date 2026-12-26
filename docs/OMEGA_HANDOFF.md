# Final OMEGA handoff
1. Use the exact attached Batch 10 `nexus-current-final.tar.gz` source with existing migration 025_sessions. Do not apply the older OMEGA patch first.
2. On clean Git tree, `git apply --check nexus-omega-final.patch`, then `git apply nexus-omega-final.patch`.
3. Stop workers/writes. Back up database and encryption key together and verify restore. Install unchanged dependencies via npm ci; run npm run check, npm run infra:verify, npm test.
4. Apply migrations 026_omega, 027_contact_auth and 028_passkey_login with npm run migrate (embedded development starts migrate automatically). Never reset existing data. Confirm health and access in isolated staging. Configure Resend and/or optional SMS using OMEGA_AUTHENTICATION.md. Render remains existing hosting; no deployment performed.
5. Configure local Ollama Qwen3:4b and NEXUS_VOICE_MODEL=qwen2.5:3b (installed local assets required); keep Sherpa/Whisper and Kokoro service configuration. See OMEGA_VOICE_ARCHITECTURE.md. Do not claim telephone connectivity or language accuracy without hardware/provider checks.
6. Run actual PostgreSQL and browser/device verification before production, with isolated backing services. Roll back by stopping writes and restoring verified pre-upgrade DB + matching key and 025 source; do not undo migrations blindly.
7. Review OMEGA_FEATURE_MATRIX.md, OMEGA_TEST_REPORT.md and OMEGA_LIMITATIONS.md. This is a tested engineering increment, not a complete V13/114-objective launch.

### Enterprise Live Intelligence & Operations Center (migration 032)
See [the implementation, API, security, verification and requirement traceability report](OMEGA_ENTERPRISE_LIVE_CENTER.md). The existing voice navigation now provides a manager operations workspace with ten tabs and scoped persisted records; voice remains a dedicated conversation tab. Workspace memory is encrypted with the existing vault, including legacy conversion and rotation. This is an incremental functional batch, not certification of every enterprise Live Center requirement.

### Optional Google Gemini Live conversation mode
See [Gemini Live protocol, security, opt-in and acceptance](OMEGA_GEMINI_LIVE.md). Local voice remains default, Google native audio is a bounded explicitly consented local pilot with the deterministic calculation tool; no new migration or mandatory paid service.
