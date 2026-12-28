# Security model

```mermaid
flowchart TD
 R["HTTP request"] --> C["Origin / custom header / bounded JSON"]
 C --> S["Session and claimed account match"]
 S --> A["Office membership: strong manager"]
 A --> M{"Mutation?"}
 M -->|"Yes"| MFA["Recent step-up"]
 M -->|"No"| DB["Scoped transaction / forced RLS"]
 MFA --> DB
 DB --> G["Version, publication, policy, source and grant checks"]
 G --> W["Disabled drafts, read-only analysis, or existing authorized run"]
 W --> L["Audit metadata and encrypted results"]
```

The API uses the existing host, origin, cookie, account, request-limit and MFA checks. Every operation scopes the transaction and checks active manager membership; mutations require recent MFA. New tables use forced tenant RLS and composite reference constraints. Artifact body and digest cannot be updated by the application role. Versions are append-only; state transitions follow draft → reviewed → published or revoke. Analytical results have recorded status; no automatic authority follows from them. Policy publication serializes tenant writes; only newer explicit reviews change the active OMEGA restrictions. Policy restrictions cannot override existing V3 controls. Revocation of non-policy source versions bars new use and cancels linked pending/working runs. V3 execution rechecks actual source and existing version/agent/principal/deadline/peer/department grants. An independently activated installed V3 draft must be revoked through the existing V3 builder.

Model dispatch is limited to configured zero-price Ollama loopback HTTP(S) URL, not user URLs. Each benchmark has a tenant-specific unique receipt, one running job per tenant, bounded cases/time/output, one actual send per case despite the shared model helper's retry loop, and authorization recheck before dispatch and result persistence. The model gets dataset text as untrusted user evidence, no tool definitions or credentials. V3 routeModelAndReserve reserves plan units and configured tenant cost before calls. Unknown outcomes are not retried. Training is not triggered. Local inference still consumes device resources.

Install accepts strict data-only configuration, creates disabled agents and inactive workflows, and cannot introduce external tools, knowledge ACL, shell, arbitrary plugin code or endpoints. No auto-activation or live payments. Scenario/decision numbers are user input and clearly marked hypothetical; no customer identifiers in twin aggregate outputs. All new payloads use existing authenticated encryption and AAD purpose bound to tenant/record. Key rotation includes artifact body, installation targets and benchmark result; use stopped workers, verified backup, original key, maintenance role.

Residual risks: no independent penetration test, no cycle of online key rotation, no automated artifact erasure/retention scheduler or formal privacy certification. A tenant record quota (1,000 artifacts, 100 revisions per lineage) bounds growth but is not deletion. Records intentionally retain version/revocation evidence; deletion and regulated retention require operator-designed policy and verified maintenance procedure. Local user text may contain confidential data; data minimization remains required. Existing external provider credential rotation and configuration need staging review.
