# Deployment profiles

```mermaid
flowchart LR
 DEV["Local: Node + PGlite + optional loopback Ollama"] --> STG["Staging: dedicated PostgreSQL/Redis, separate keys"]
 STG --> CHECK["TypeScript/tests, restore drill, secret scan, real provider credentials"]
 CHECK --> PROD["Existing Docker/Kubernetes/Terraform/Render profiles"]
 PROD --> MET["Health, readiness, Prometheus, HTTPS"]
 PROD --> DB["Private PostgreSQL / Redis / backup storage"]
```

Use Node 24+ and npm ci from the existing lockfile. No new runtime dependencies or paid service is required. Local MacBook Air profile: existing embedded PGlite, AI_PROVIDER=none initially, optional appropriately licensed small quantized model in Ollama on loopback, zero configured rates, bounded 12-case benchmark (set 1–3 via policy for low memory). Voice assets optional; Kokoro and Sherpa/Whisper separately managed as described in V3_HANDOFF. Do not configure an unverified model endpoint. Existing containers and Render demo remain valid static config; a loopback Ollama benchmark requires the model on the same network namespace or a controlled same-host proxy, not arbitrary remote model services.

For staging/production, stop workers; back up and verify restore; run npm run migrate with a migration owner. Runtime login remains non-superuser nexus_client scope. Use external secret injection, Redis and TLS per existing config. Never use the Render demo free blueprint as an enterprise SLA. Kubernetes readiness/liveness, autoscaling, aggregate metrics, AWS/Azure Terraform and GitOps remain unchanged. Static validation is not a real Docker build or Terraform plan. No deployments, accounts, cloud costs or external services were provisioned.

Render stays the existing demo blueprint. Set RESEND_API_KEY and EMAIL_FROM as secret/config variables and NEXUS_DELIVERY=live explicitly if enabling email OTP; use existing TLS PostgreSQL/Redis settings. No external provider, domain, or infrastructure was provisioned.
