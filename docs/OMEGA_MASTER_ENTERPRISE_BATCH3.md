# Master Enterprise Batch 3 — bounded studio and retrieval increments

Apply after Batch 2 (034). New 035 and 036 migrations are additive. Existing Cognitive V0.10, Gemini Live, capabilities and centers remain intact.

## Functional implementation
- Marketing workspace: Creative Studio creates deterministic local branded PNG posters, storyboards, short MP4 clips, image transformations and video trims, using bounded FFmpeg subprocesses; no generative AI media provider is claimed. Jobs are persisted and encrypted, explicitly started, cancelable, history-visible and exportable. Encrypted source snapshots refer to current knowledge IDs and versions. The document export engine builds genuine PDF/DOCX/XLSX/PPTX files from these excerpts. PDFs and DOCX are text-extracted in validation; XLSX and PPTX validated as ZIP/XML packages, not rendered in Office. The PDF extractor sets an explicit standard font data path. FFmpeg must be installed with drawtext and compatible fonts; unsupported environments fail closed. Jobs interrupted by restart require explicit recovery/retry; no distributed worker or auto-billing.
- Knowledge Graph workspace: Synapse searches current authorized tenant knowledge, combining existing lexical retrieval and graph expansion with optional local vector similarity. Cache persists encrypted versioned vectors and supports incremental indexing; source receipt validates version and excerpt integrity (not factual truth). A labeled evaluation reports retrieval metrics. No plaintext pgvector index; local encrypted vector fallback is deliberate. No arbitrary cross-tenant or cross-module search. Local embeddings require compatible Ollama endpoint and model; lexical fallback remains available.
- External provider media jobs, paid calls and arbitrary browser automation were not introduced. Existing automation, agent runtime, evidence, budget, MCP, A2A, and other enterprise facilities are unchanged. No new claim of full acceptance of those objectives.

## Run
`npm run check`, `npm run infra:verify`, `node --import tsx --test --test-concurrency=3 tests/*.test.ts`.
Focused tests: `tests/creative-studio.test.ts`, `tests/synapse.test.ts`. Test database is isolated. See delivery report for actual regression results. No real PostgreSQL, live Gemini, production model quality, external billable provider, Chromium rendering or commercial production readiness certified.

Remaining Batch 3 scope: Gemini/fal/ComfyUI provider adapters, media upload and multimodal understanding, screen share, expanded document intake and visual validation, pgvector strategy, full universal search, adaptive Cortex orchestration, visual workflow builder, Operator sandbox, proactive Pulse/Sentinel, remaining architectural additions and real deployment acceptance.
