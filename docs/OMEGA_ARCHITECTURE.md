# NEXUS ΩMEGA — Architecture and engineering evidence

> **Release candidate documentation — December 26, 2026.** These diagrams describe the locally tested migration-037 development baseline and its audited patches, not the older source currently on the deployment branch. Provider-dependent and unfinished paths are explicitly marked. Sync and validate the matching source before merging this documentation or deploying.

## 1. Platform architecture

```mermaid
flowchart TB
    Customer["Customer / public portal"] --> UI["React enterprise workspace"]
    Employee["Employee portal"] --> UI
    Manager["Manager / Mission Control"] --> UI
    UI --> API["Node.js / TypeScript API"]
    API --> Auth["Sessions · MFA · passkeys · role checks"]
    Auth --> Scope["Tenant-scoped service boundary"]
    Scope --> Business["Business operations"]
    Scope --> Cortex["Cognitive computation"]
    Scope --> Agents["Persistent agent runtime"]
    Scope --> Synapse["Knowledge retrieval & GraphRAG"]
    Scope --> Creative["Documents & local media"]
    Scope --> Live["Live conversation gateway"]
    Business --> DB[("PostgreSQL / local PGlite")]
    Agents --> DB
    Synapse --> DB
    Creative --> DB
    Cortex --> Gateway["Configurable model routing"]
    Agents --> Gateway
    Live -. "configured provider" .-> Gemini["Google Gemini Live"]
    Gateway -. "configured providers" .-> Models["Gemini / Ollama / other adapters"]
    API --> Redis[("Redis when configured")]
    DB --> RLS["Row-level policies and encrypted payloads"]
```

## 2. Mission lifecycle and human approval

```mermaid
flowchart LR
    A["Authorized objective"] --> B["Retrieve scoped evidence"]
    B --> C{"Matching knowledge?"}
    C -->|No| D["Queue and request knowledge"]
    D --> B
    C -->|Yes| E["Analyst"]
    E --> F["Critic"]
    F --> G["Writer"]
    G --> H["Supervisor"]
    H --> I{"Manager approval"}
    I -->|Reject| J["No approved execution"]
    I -->|Approve| K["Approved result"]
    K --> L["Report export and execution evidence"]
```

**Observed locally:** a fictional 120-room hotel mission generated a correct USD 785,000 monthly revenue estimate, USD 306,000 listed expenses and USD 479,000 surplus before unlisted expenses. Analyst, Critic, Writer and Supervisor events were observed; the report cited the authorized source and awaited approval. This does not establish separate execution by every business department.

## 3. Grounded retrieval and source integrity

```mermaid
flowchart TB
    Q["User query"] --> A["Authenticate and determine role"]
    A --> Docs["Authorized, current-version knowledge"]
    Docs --> Sparse["Lexical / phrase retrieval"]
    Docs --> Graph["Graph relationship expansion"]
    Docs -. "optional local embedding runtime" .-> Dense["Encrypted vector cache"]
    Sparse --> Rank["Hybrid retrieval"]
    Graph --> Rank
    Dense --> Rank
    Rank --> Excerpt["Bounded excerpts and source version"]
    Excerpt --> Answer["Grounded response"]
    Excerpt --> Verify["Verify authorized excerpt and receipt"]
```

Receipt verification establishes source/version integrity, not factual truth. The candidate does not claim a complete cross-module universal search or production vector database.

## 4. Three synthetic enterprises

```mermaid
flowchart TB
    Template["Reusable industry template engine"]
    Template --> Gym["VANTERRA FITNESS & SPA"]
    Template --> Dental["AURELIS DENTAL GROUP"]
    Template --> Hotel["VELMONT GRAND HOTEL"]
    Gym --> GData["500 member records · 35 staff records · 12 agent configurations"]
    Dental --> DData["350 patient records · 25 staff records · 10 agent configurations"]
    Hotel --> HData["600 guest records · 65 staff records · 15 agent configurations · 120 modeled rooms"]
    GData --> Shared["Shared quotation, capacity, synthetic journal and recruitment services"]
    DData --> Shared
    HData --> Shared
    Shared --> Boundary["Separate tenant scope and RLS"]
```

These are template-defined fictional records and agent configurations. Provision each company before demonstration. The counts do not mean that all staff have active accounts or that all agents are running.

## 5. Live business quotation and confirmation

```mermaid
sequenceDiagram
    actor User
    participant Live as Live conversation UI
    participant Gemini as Gemini Live
    participant API as Scoped business API
    participant DB as Tenant database
    User->>Live: Ask about an offering
    Live->>Gemini: Authorized conversation
    Gemini->>API: Read-only catalog or quote request
    API->>DB: Read price and availability
    DB-->>API: Catalog and capacity
    API-->>Gemini: Preview
    Gemini-->>Live: Quote explanation
    Live-->>User: Local quote review
    User->>Live: Select synthetic profile and confirm
    Live->>API: Authorized quote and explicit confirmation
    API->>DB: Revalidate price, capacity and scope
    DB-->>API: Synthetic operation and invoice
    API-->>Live: Recorded result
```

The candidate includes the local review/confirmation flow; live Google sessions and the full hosted transaction path require separate acceptance testing. No real funds are transferred in these fictional demonstrations.

## 6. Identity and tenant security

```mermaid
flowchart TB
    Request["Browser or authorized API request"] --> Origin["Origin / session checks"]
    Origin --> Identity["Authentication"]
    Identity --> Role["Active membership and role"]
    Role --> Step{"Sensitive action?"}
    Step -->|Yes| Proof["Recent MFA / passkey where required"]
    Step -->|No| Authz["Service-level authorization"]
    Proof --> Authz
    Authz --> Scoped["Organization-scoped transaction"]
    Scoped --> RLS["PostgreSQL row-level security"]
    RLS --> Enc["Purpose-bound encrypted payloads where applicable"]
    Scoped --> Audit["Audit and operational metadata"]
```

## 7. Document and media pipeline

```mermaid
flowchart LR
    A["Authorized source / mission report"] --> B["Report formatter"]
    B --> C["PDF · DOCX · XLSX · PPTX"]
    D["Local media job"] --> E["Bounded FFmpeg execution"]
    E --> F["PNG / MP4 asset"]
    F --> G["Encrypted asset persistence"]
    C --> H["Authorized export"]
    G --> H
    I["External generative media adapters"] -. "not yet completed" .-> D
```

## 8. Deployment and release verification

```mermaid
flowchart TB
    Mac["Local development and regression suite"] --> Gate["Review source, secret safety and migration"]
    Gate --> Git["GitHub matching release branch"]
    Git --> Build["Docker build"]
    Build --> Render["Render web service"]
    Render --> PG[("Hosted PostgreSQL")]
    Render -. "when configured" .-> Redis[("Redis")]
    Render -. "authorized provider only" .-> AI["AI provider"]
    Render --> Health["Health checks and live acceptance"]
    Health --> Demo["Verified demo recording"]
```

The diagram is a release topology, not a claim that the migration-037 candidate is currently deployed. The published demo branch predates this candidate. FFmpeg/container dependencies, real PostgreSQL and provider availability must be verified before release.

## Release evidence and limitations

See [release candidate status](OMEGA_RELEASE_STATUS.md) for test results, known blockers and the verification boundary.
