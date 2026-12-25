# NEXUS OMEGA architecture — migration 026 increment

OMEGA extends the V3 application rather than replacing it. The shared PostgreSQL/PGlite store, V3 identity/session scope, encryption vault, agent queues, model routing, permissioned MCP/A2A/connectors, billing and workflow engines remain authoritative. OMEGA is a manager workbench with four domains. The [114-objective matrix](OMEGA_FEATURE_MATRIX.md) distinguishes bounded implementation from outstanding objectives. There is no claim of a complete V13 system.

```mermaid
flowchart LR
 UI["Existing React Command Center / OMEGA"] --> API["Existing Node HTTP server"]
 API --> AUTH["Session, MFA, RBAC, CSRF, tenant scope"]
 AUTH --> O["OMEGA workbench"]
 AUTH --> V3["V3 business, CRM, voice, billing"]
 O --> DB["PostgreSQL or embedded PGlite / RLS"]
 O --> A["Deterministic analysis"]
 O --> Q["V3 persistent custom queue"]
 Q --> R["Existing model + agent budgets"]
 R --> M["Configured local model / approved providers"]
 Q --> T["Existing permissioned MCP / connectors"]
 V3 --> DB
 V3 --> T
 DB --> K["Encrypted records / offline key rotation"]
 API --> OBS["Existing health and aggregate telemetry"]
```

The OMEGA schema has four tenant-scoped tables. The artifact table contains a versioned sealed immutable document plus digest; only lifecycle metadata can be updated by the client role. An installation receipt links a published version to disabled real custom-agent versions and inactive real automation workflows. A benchmark records its input artifact IDs, state and encrypted result; a delegation record connects an immutable artifact with a V3 custom run. Composite tenant foreign keys prevent cross-office linkage. All new tables have forced RLS. The existing database is not reset.

## Data and knowledge
```mermaid
flowchart TD
 B["Bookings, CRM, workers, missions, workflow and cost records"] --> S["Tenant aggregate twin capture"]
 S --> V["Sealed version + digest"]
 U["Manager-supplied assumptions / numerical series / code-free workflow"] --> A["Strict input validation"]
 A --> D["Bounded deterministic analysis"]
 D --> V
 K["V3 knowledge, graph, memory, document extraction"] --> Q["V3 scoped retrieval"]
 V --> E["Explicit evidence delegation"]
 E --> R["Published enabled V3 agent"]
 Q --> R
 R --> OUT["Persisted result and human review"]
```

Each twin uses a single SQL statement for aggregate values followed by scoped department reads. Differences are descriptive, not causal. Scenario branches and schedules are isolated computations, not database clones. The workbench does not add a new storage engine, vector index or event stream. It does not execute generated source code.

```mermaid
flowchart TD
  UI[Contact login or enrollment] --> API[Same-origin account API]
  API --> LIMIT[IP and contact throttles]
  LIMIT --> AUTH[Intent-bound single-use challenge]
  AUTH --> RESEND[Resend or configured SMS sender]
  AUTH --> SESSION[Weak verified contact session]
  SESSION --> MFA[Password reauthentication where eligible, verified contact or passkey]
  MFA --> TEAM[Scoped strong session and recent step-up]
  TEAM --> OMEGA[OMEGA versioned artifacts and existing authorized runtime]
```
