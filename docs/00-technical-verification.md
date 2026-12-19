# Co-pilot technical verification

Part 8 · Step 2 · Checked 19 December 2026 · Documentation research

## Package pins for approval

| Package | Current stable observed | Existing lock | Proposed |
| --- | ---: | ---: | --- |
| [`@langchain/core`](https://www.npmjs.com/package/@langchain/core?activeTab=versions) | 1.5.6 | 1.5.4 | 1.5.6 |
| [`@langchain/groq`](https://www.npmjs.com/package/@langchain/groq?activeTab=code) | 1.3.4 | 1.3.3 | 1.3.4 |
| [`@langchain/langgraph`](https://www.npmjs.com/package/@langchain/langgraph?activeTab=readme) | 1.8.1 | 1.8.0 | 1.8.1 |
| [`@langchain/langgraph-checkpoint-postgres`](https://www.npmjs.com/package/@langchain/langgraph-checkpoint-postgres?activeTab=versions) | 1.2.0 | Absent | 1.2.0 |
| [`langchain-groq`](https://pypi.org/project/langchain-groq/1.2.1/) · [`langchain`](https://pypi.org/project/langchain/) · [`langgraph`](https://pypi.org/project/langgraph/) · [`langgraph-checkpoint-postgres`](https://pypi.org/project/langgraph-checkpoint-postgres/) for Python | 1.2.1 · 1.7.0 · 1.3.5 · 3.3.0 | Absent | Reference for the Python option |

Use existing LangChain.js primitives and Zod for the Pydantic-equivalent validation role, subject to approval. The app already uses Zod 4.6.7 on the backend. The higher-level `langchain` JS package is unnecessary for an explicit `StateGraph`. Resolve peer requirements, pin direct AI packages and the lock together, and run existing setup-analysis regressions in the first approved slice. [Existing backend manifest](../snyper%20backend/package.json) · [Existing lockfile](../snyper%20backend/package-lock.json)

Phase 1 preflight confirmed all four exact versions in the public npm registry. The Groq adapter and checkpointer accept Core 1.5.6, and LangGraph 1.8.1 accepts Core 1.5.6 and the backend's Zod 4.6.7. Node 24 satisfies each manifest engine range. Runtime compatibility and the lockfile update will be verified together after the Groq probe.

## Groq catalogue and model selection

The Phase 1 probe passed on 19 December 2026 using the dedicated non-production `GROQ_COPILOT_API_KEY` in the ignored backend `.env`. `GET /openai/v1/models` returned both selected models with a 131,072-token context and 65,536 maximum completion tokens. Each accepted a synthetic strict JSON request, returned text and final usage over SSE, and emitted an allowlisted local function call. Successful requests reported `x-ratelimit-limit-requests: 100` and `x-ratelimit-limit-tokens: 8000`. These are the staging headers, with live launch quota and data controls still to verify before sending user content. [Groq models](https://console.groq.com/docs/models) · [List models API](https://console.groq.com/docs/api-reference) · [Model permissions](https://console.groq.com/docs/model-permissions)

| Role | Production ID | Context / max completion | Published output rate | Standard USD per million input / output tokens | Local tools / parallel / JSON mode / strict schema |
| --- | --- | --- | ---: | --- | --- |
| Main | `openai/gpt-oss-120b` | 131,072 / 65,536 | ~500 tokens/s | $0.33 / $0.71 | Yes / no / yes / yes |
| Fast and evaluated main fallback | `openai/gpt-oss-20b` | 131,072 / 65,536 | ~1,000 tokens/s | $0.17 / $0.36 | Yes / no / yes / yes |

The speeds are provider model throughput. Measure end-to-end time separately. Llama 8B/70B are shown as enterprise with sales pricing. Qwen 3.8, GPT-OSS-Safeguard and Prompt Guard are preview catalogue entries and excluded from the v1 critical path. Use Chat Completions. The Responses API is labelled beta. Disable built-in browser, code execution and external tool access. [Catalogue](https://console.groq.com/docs/models) · [Capability matrix](https://console.groq.com/docs/tool-use/overview) · [API reference](https://console.groq.com/docs/api-reference) · [Structured Outputs](https://console.groq.com/docs/structured-outputs)

- **Structured output.** Groq documents strict schemas on both candidates. Streaming and tool use cannot be combined with Structured Outputs. Use independent non-streaming classifier, tool-argument and post-check calls. Zod validates every parsed result. Confirm the adapter sends the intended `response_format` and exposes final usage. Explicitly test schema rejection, provider retries, reasoning exclusion and cancellation. [ChatGroq integration](https://docs.langchain.com/oss/javascript/integrations/chat/groq) · [Groq structured output](https://console.groq.com/docs/structured-outputs)
- **Checkpointing and streaming.** Compile with `PostgresSaver`, apply its setup through a controlled migration job, use a server-generated `thread_id`, and test restart recovery and `deleteThread`. Use `messages` for model text inside the worker and `custom` for typed statuses. Project only approved client events onto SSE. Evaluate tool calling with local allowlisted tools and application validation. [Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence) · [Streaming](https://docs.langchain.com/oss/javascript/langgraph/streaming) · [Local tools](https://console.groq.com/docs/tool-use/local-tool-calling)
- **Rate limits.** Public Developer baseline for each candidate is 1,000 RPM and 250,000 TPM. Public Free figures are 10 RPM, 100 RPD, 8,000 TPM and 200,000 TPD each. Limit dimensions are organization-level and may have separate input/output buckets. Read real headers, including `Retry-After` on a 429, and configure concurrency and capacity for actual organization limits and shared setup traffic. [Rate limits](https://console.groq.com/docs/rate-limits)
- **Prompt caching.** Automatic exact-prefix matching on both candidates. Groq documents a 50% cached-input discount and expiration after two hours without use. Cache hits are uncertain. Use provider reported cached-token usage when available. Confirm privacy and caching behavior with the project owner. Use full input price in planning and admission budgets. [Prompt caching](https://console.groq.com/docs/prompt-caching)
- **Data controls.** Groq documents inference ZDR eligibility and US storage for retained customer data. Review processor terms, cross-border handling, volatile caching and usage metadata. Require configured ZDR and verified project controls before user content is sent. [Groq data controls](https://console.groq.com/docs/your-data) · [Services agreement](https://console.groq.com/docs/legal/services-agreement)
- **Retrieval.** Groq’s published API catalogue does not document a text-embedding endpoint. Propose a locally run, pinned English embedding model and pgvector, with lexical fallback over reviewed notes. Approve model license, package, memory budget, extension availability and offline artifact provenance before implementation. [Groq API reference](https://console.groq.com/docs/api-reference) · [pgvector](https://github.com/pgvector/pgvector)
