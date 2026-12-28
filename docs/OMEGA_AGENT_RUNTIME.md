# Intelligence orchestration and runtime

```mermaid
flowchart LR
 OBJ["Manager objective"] --> EV["Select recorded/published OMEGA evidence"]
 EV --> AU["Strong session + recent MFA, tenant scope"]
 AU --> RES["One delegation quota reservation"]
 RES --> QUE["Existing idempotent V3 custom run"]
 QUE --> CH["Claim / current enabled version + source verification"]
 CH --> BU["Agent, tenant and plan budgets before provider/tool"]
 BU --> EX["Existing V3 agent execution and authorized read tools"]
 EX --> RE["Recheck source, role, grant, lease"]
 RE --> PR["Encrypted result / approval-gated external action draft"]
 PR --> REVIEW["Existing evaluation / human review"]
 EV --> CANCEL["Revocation cancels linked submitted/working runs"]
```

OMEGA delegates an explicit objective and bounded evidence preview to an enabled published custom agent using the same V3 enqueue and worker. The request ID and objective digest make repeat requests safe; different inputs on the same receipt fail. An internal message ID is namespaced so manual V3 submissions cannot collide. Source revocation is checked before the run row is locked; revocation also updates linked pending/working runs. This does not add a new external A2A call or independently authorize any tool. Existing custom-agent worker budget logic, agent assignment checks, connector approvals, cancellation and uncertain-side-effect behavior remain intact. Cross-department links are still V3 authorized internal workflows; not a new external agent federation.

```mermaid
flowchart TD
 I["Reviewed data-only Genesis / package"] --> P["Publish exact version"]
 P --> A["Separate installation with policy check"]
 A --> D["Atomic disabled agent drafts + inactive workflows"]
 D --> R["Existing V3 manager review / publish / enable"]
 R --> T["Existing manual workflow or approved event trigger"]
 T --> W["Review task or read-only snapshot"]
 W --> H["Human review"]
```

Scheduling heuristic is a separate hypothetical capacity planner. It validates the DAG, orders ready tasks by priority, chooses earliest feasible eligible worker and checks capacity, dependencies, duration and no overlap. Unassignable work is reported instead of fabricated. No live employee schedule is changed.

PostgreSQL investigation: the historical assertion verifies three distinct claims, peak concurrent executions >=2, one attempt per task, terminal completed status. A 300 ms sleep after each claim is scheduler-sensitive if parallel test files impose CPU/connection pressure; the worker locks the mission/grant for short claim/commit transactions, releases before executor runs. The exact prior root cause is not verified. The test now uses a bounded three-worker rendezvous (10 seconds); original assertions retained, all three must reach actual executor before any can complete. This makes overlap independent of an arbitrary short sleep and fails if workers serialize or fail to claim. The required PostgreSQL server is unavailable in this environment, therefore this fixture change is not real-PG verified.
