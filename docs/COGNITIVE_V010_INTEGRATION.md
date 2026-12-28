# Cognitive V0.10 integration — ΩMEGA

## Provenance and comparison

Authoritative application archive: `NEXUS-INTEGRATION-SOURCE.tar.gz`, SHA-256
`2caeb8bf7a5885dace72fc81b0d0b4f443086ed3f0f75261d3db8fffe6f852ef`, Git
tree `d33a991a0a18a14f46065bdb300760e6d15b54e1`. The baseline ends at migration 029.
The provided V0.10 complete archive (SHA-256
`82176d283427aab0400f53d7db3ea2663ba0b5d0942764dcede41224d3a0f73b`) contains
the final router, expression and circuit engines, and benchmark/test suites.
Compared with the earlier source archive, the final engine, its tests and benchmark
driver are the changed/new components. The nested historical laboratory archive,
backup files and Python caches are not production dependencies.

| Area | Decision |
| --- | --- |
| Precision, financial forecasting, decimal arithmetic | Preserve existing BigInt fraction, structured calculator, executive answers, independent floating-point cross-check, multi-step plans and assertion verifier. Export the shared fraction; extend the existing unit table with mm and share exact conversion. |
| Existing OMEGA structured analytics | Preserve `omega-analysis.ts` rolling-holdout forecasts, seeded scenarios, capacity-constrained scheduling, weighted decisions, randomized-study permutation tests and entropy-based review selection. Preserve `omega.ts` scoped digital twin, workflow compiler and versioned approval paths. V0.10 word problems are not replacements for those more specialized services. |
| Local composition | Merge allowlisted expression grammar, algebra, arithmetic, list functions, bitwise operators, bounded scientific and operational word-problem formulas, and multilingual templates into the existing Node runtime. No arbitrary Python or eval. |
| Quantum computation | Merge bounded classical state-vector simulation (H/X/Z/S/CX), norm check and measurement probabilities, not a quantum hardware interface. |
| Hypothetical memory | Merge isolated per-request state exercises. Preserve encrypted persistent voice turns, mission dependencies and custom-run results; do not introduce a process-wide text/result cache or silently write real memory. |
| Fallback | Do not copy the Python direct model router, legacy multi-call planner, or unmetered model invocation. Unsupported agent/voice requests follow the existing authorized provider route, with its existing budgets and cancellation; invalid recognized computations fail closed. API computation never dispatches a model. |
| Verification | Keep `numerically_validated` for the established precision engine. New deterministic results are `computed_from_supplied_inputs`, not a claim of semantic/factual truth; circuit norm and algebra substitution checks are internal consistency checks. |
| Deployment | No second server, no V0.11 lab, no dependency changes, no migration, no external provider credentials or paid API required. |

The supplied application did not contain a separately named Cognitive Kernel
service to replace. The new shared `backend/cognitive.ts` module is the kernel
extension at the existing computation boundary, not a separate application.

## Runtime architecture

```mermaid
flowchart LR
  A[Computation Center / API] --> B[Existing auth, scope, rate limits]
  C[Custom agent runs / authorized mission worker] --> D[Grant, lease, agent and department budget]
  E[Confirmed voice turn] --> F[Session scope and voice meter]
  B --> G[Shared local computation selection]
  D --> G
  F --> G
  G --> H[Existing precision engine]
  G --> I[Bounded cognitive grammar and circuit simulation]
  G --> J[Existing metered model route for unsupported agent / voice input only]
  H --> K[Result and verification trace]
  I --> K
  K --> L[Existing encrypted run / task / voice history]
```

- Manager Computation Center: choose **Cognitive computation**, enter a supported
  request, select Execute. The UI uses the real existing `/api/compute` endpoint,
  displays result, status and measured execution time, and supports cancellation.
- API: POST `/api/compute` with normal session/organization context and
  `{"op":"cognitive","input":"Calculate sum(sorted([42,7,-42]))"}`.
  Existing manager authorization, audit, request rate limit and abort signal apply.
  Unsupported requests return an explicit unsupported result; no LLM is called.
- Custom agent worker: local selection only when no explicit MCP/connector grant
  must be executed and no existing precision/plan/dataset selection takes precedence.
  Reserve agent and department budgets before execution, then recheck enabled state
  and execution authorization. Store the actual result inside the already-encrypted
  run result. Existing MCP/A2A/department logic remains in place.
- Authorized mission worker: a `precision` task can now carry a supported prompt
  string as well as the original structured calculator payload. The same leased
  task, grant, profile authorization, usage reservation and encrypted result path
  is used. No generic mission executor or provider is invoked for the precision task.
- Live Voice Intelligence: confirmed, non-action/non-negated/non-corrected turns
  can compute without Ollama. Voice session authorization, metering, cancellation,
  existing encrypted memory and completed-turn retention still apply. A confirmed
  computation yields a deterministic completion event; the dashboard renders a
  verification summary distinct from the model response. Existing optional
  speculative semantic preparation is unchanged; it is separately metered and
  can call a configured local model before confirmation, but the added computation
  path only runs for a confirmed utterance. No external actions are inferred.
- Existing provider routing is unchanged; the new kernel itself contains no LLM
  client. Operators can continue using local Ollama, Kokoro, Whisper and Sherpa.
  No additional secret or service is required for the native computation.

## Resource and security controls

The parser recognizes only bounded expressions and anchored templates. It cannot
import, access files, spawn a process, contact the network, read secrets, call MCP
or take other effects. Expressions: maximum 512 characters, 256 tokens, 512 parse
steps, depth 32, lists and ranges at most 100 values, integer/fraction component
magnitude bounded to 10^40, powers limited to 0–12. User-supplied prompt maximum
2,000 characters. Circuits: at most 10 qubits, 64 gates, checked operands and
state-vector norm; q0 is the least-significant measurement bit. The synchronous
kernel cooperatively checks cancellation between parser steps/gates and before
and after computation. It is not a preemptible worker-process sandbox; JS event
loop cancellation cannot interrupt a synchronous instruction in progress.
The existing isolated Python dataset tool remains separate and unchanged.

No new tables, sensitive records, credential storage, RLS policies, secrets or
key rotation format are introduced. The existing session, role, tenant and
step-up policy is not bypassed. No benchmark answers are loaded at runtime; test
fixtures are imported only by tests and the explicit benchmark command.

## Examples

| Request | Expected |
| --- | --- |
| Calculate (45+7)**2-45**2 | 679 |
| Calculate mean([4,8,12])*sqrt(81) | 72 |
| Find x if 7x + 45 = 94. | 7 |
| Convert 2 km to cm | 200000 |
| On 2 qubits initialized to zero, apply H 0; CX 0,1. Probability of 11? | 0.5 |
| Kalkile (8+4)*3 | 36 |

The existing supplied revenue regression (45,000 / 57,000 / 68,000) still uses
the stronger financial calculator and yields 26.6667%, 19.2982%, 51.1111%,
22.9825%, and conditional next-period forecast 83,628.07. Exact scalars include
numerator/denominator when appropriate; decimal display rounds to 12 places.
Square roots and circuit probabilities are approximations, not exact rationals.

## Reproduction and verification

The fixture JSON was generated directly from the supplied original
`challenge09.cases(2029)`, `challenge09.cases(2030)` and
`generalization.cases(2027)` generators. Expected answers were not loaded by
the runtime; the benchmark compares numeric values with 1e-9 tolerance or
case-insensitive whitespace-normalized text. The original Python router was
independently executed with a fail-on-model-call adapter. Original suite:
63/63 unit tests and 500/500 fixture cases. Integrated native benchmark:
200/200 + 200/200 + 100/100, zero errors, zero model calls. These are authored,
repeated problem families, not blinded tests of general intelligence.

```bash
git apply --check nexus-singularity-180-cognitive-integration.patch
git apply nexus-singularity-180-cognitive-integration.patch
npm ci
npm run check
npm run infra:verify
node --import tsx scripts/cognitive-benchmark.ts
npm test
npm run start:local
```

The patch has no database migration; preserve the existing 029 database and
encryption key. Use your existing private local configuration and start command.
No database reset or secret regeneration is needed. On a machine with an isolated
PostgreSQL test instance, use the existing PostgreSQL test configuration and
`NEXUS_PG_TEST=1 node --import tsx --test --test-concurrency=1 tests/*.test.ts`.
Do not point tests at production data.

Manual authenticated browser check: open Command Center → ΩMEGA → Computation &
verification, run the examples, inspect result/status, then run an invalid
expression and verify the reported error. In the Live Voice Center select a
configured language, start a session, type/say a confirmed arithmetic prompt,
check deterministic result and memory status; pause or interrupt, then try
again. In Custom Agent Builder publish an authorized test agent with a limited
usage budget; run an arithmetic prompt and inspect persisted result, then
exhaust the budget and confirm the next run is denied. No live provider
credentials are needed for deterministic computation.

## Limits

Natural-language selection is deliberately narrow and template-based, not general
semantic inference. Arbitrary theorem proving, arbitrary Python, unrestricted
ranges, arbitrary quantum hardware, general autonomous planning, factual
verification and general intelligence are not claimed. The earlier laboratory's
model-mediated plan parser, shared cache, unrestricted legacy variants and
direct fallback are not imported; unsupported requests use existing application
fallback. Existing semantic voice inference and memory are maintained; no claim
of improved accent recognition, full-duplex audio, or measured microphone to
speaker latency is made. The benchmark timing is kernel-only, not DB, API, voice,
model or browser latency and is not directly comparable across machines.

## Actual acceptance results (2026-12-25)

Measured in the supplied execution environment (Node v24.24.0; not the user's
Mac). Timings include native selection, computation and result formatting only.
One pass, no warmup requirement, nearest-rank P95; performance varies with host
load. The Python reference used its supplied score function and fail-on-model
adapter. The native command independently scored against the supplied expected
values; fresh arithmetic invariants and circuit tests were additionally run.

| Dataset | Original Python passes | Python median / P95 (ms) | Native passes | Native median / P95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Challenge 2029 | 200/200 | 0.0228 / 0.1678 | 200/200 | 0.0225 / 0.3759 |
| Challenge 2030 | 200/200 | 0.0191 / 0.1153 | 200/200 | 0.0150 / 0.1240 |
| Generalization 2027 | 100/100 | 0.0141 / 0.1148 | 100/100 | 0.0158 / 0.2798 |
| Total | 500/500 | — | 500/500 | — |

Zero model calls and zero errors for these cases on both paths. The user-reported
Mac median 0.1 ms and P95 0.3 ms are not independently reproduced on that hardware;
the native first-seed P95 here is approximately 0.376 ms. No speedup claim is made.

- `python -m unittest discover -v` against the supplied complete Python source:
  63 passed, zero failed.
- `npm run check`: exit 0. `npm run infra:verify`: exit 0 (static infrastructure
  verification, not cloud deployment).
- Final `npm test`: **179 tests, 177 passed, 0 failed, 2 skipped**, 212.120 s.
  All 171 original tests are unchanged; 8 new regression tests include 500
  transferred cases, independent arithmetic and circuit invariants, malformed
  and adversarial inputs, pre-aborted cancellation, API authorization and tenant
  scope, persistent custom-agent and mission budgets, disabled-agent rejection,
  no model dispatch, encrypted voice history and cross-tenant session rejection.
  Existing migration, encryption rotation, MCP/A2A, agent budget, React and
  memory regressions passed on the final run.
- The initial integrated run had 177 cases (before the two supplemental mission
  tests were included), 174 passed, 1 failed, 2 skipped. The existing feedback
  dataset regression failed with a loopback HTTP `ECONNRESET`; it passed on an
  isolated rerun and the final full suite. No existing assertions or production
  timeout were changed. The attempted pre-edit baseline run was invalidated by
  lazy imports during source edits; it is not claimed as a clean baseline run.
  The archive tree and unchanged original test inventory were independently
  verified; the final integrated run includes all originals.
- SSR smoke: all four Computation Center options rendered, including the new
  cognitive tool. The existing served React test passed; an interactive browser
  journey for the new tool, real microphones/speakers and live Ollama/Kokoro
  recognition/synthesis have not been exercised.
- The two existing environment-gated skips are real PostgreSQL concurrent
  workers and Chromium virtual WebAuthn. No PostgreSQL executable/service or
  Docker was available in this execution environment; no production database
  was used. PGlite tests use disposable databases and the existing RLS controls.
- Patch: checked and applied to a separate clean extraction of the authoritative
  archive; applied tree compared against the staged integration tree. No
  deployment, GitHub push, paid resource, credential change or live data access.
