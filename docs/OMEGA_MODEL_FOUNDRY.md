# Model Foundry and controlled research

```mermaid
flowchart LR
 CARD["Versioned model card / actual configured Ollama tag"] --> REV["Review"]
 DATA["Strict bounded dataset + provenance"] --> PUB["Review / publish dataset"]
 REV --> RUN["One-shot benchmark receipt"]
 PUB --> RUN
 RUN --> AUTH["Recheck source, scope, policy"]
 AUTH --> BUD["Existing model/tenant plan reservation"]
 BUD --> LLM["Loopback local inference"]
 LLM --> SCORE["Measured per-case elapsed time and assertions"]
 SCORE --> P{"All checks pass?"}
 P -->|yes| PROM["Manager may publish exact card"]
 P -->|no| HOLD["No promotion"]
 PROM --> V["New version requires separate evidence"]
```

Configure the existing server with AI_PROVIDER=ollama, AI_MODEL equal to an installed model tag, OLLAMA_URL pointing to loopback, AI_INPUT_PRICE_PER_MILLION=0 and AI_OUTPUT_PRICE_PER_MILLION=0. No weights or new packages bundled. OMEGA refuses remote model URLs, paid/unpriced configurations and arbitrary model tags. Model card fields identify one of seven requested family labels, actual configured model tag, origin, self-declared license and training relation. Optional artifact digest is metadata, not a verified hash of weights. License and training claims must be verified separately. NEXUS did not train these models. The registry does not swap global provider configuration or deploy a model automatically.

Benchmarks require explicit reviewed model version and published dataset, at most 12 cases (policy may be tighter), 400 output tokens per case, maximum 120 seconds, 20-second local send limit and 256 KiB response. Measure actual request elapsed time, string checks, hallucinated citation absence and optional human-handoff requirement; not a calibrated or general reasoning benchmark. It uses real configured inference, but automated validation used a local HTTP fixture, not installed weights. An expired, canceled or failed benchmark is never replayed automatically. A repeated receipt retrieves prior state. Model publication needs a completed 100% passing exact-card benchmark with dataset still published. Version rollback is manual: preserve old cards, configure an earlier approved actual tag in existing V3 settings after review; there is no automatic serving switch. Training/LoRA/QLoRA/quantization, signed weight manifests and model-specific audio/vision/embedding evaluation are not implemented.
