# TypeScript Agent Stack (`ts-agent-stack`)

A complete, production-ready **TypeScript Agent Stack** reference starter kit demonstrating all **5 layers** required to take an AI agent from prototype to production—built around an e-commerce **Customer Support & Refund Agent (`support-bot`)**.

## The 5-Layer Architecture

| Layer | Implementation in this Repo |
| --- | --- |
| **1. Agent Frameworks & Protocols** | **Vercel AI SDK 7** (`ToolLoopAgent`, `Output.object()`, `isStepCount`), real **MCP** server/client (`@modelcontextprotocol/sdk`), **A2A** (`/.well-known/agent.json` + `POST /a2a`), and **AG-UI** (`POST /api/ag-ui` SSE stream) |
| **2. Validation & Types** | **Zod 4** Standard Schema definitions for tool inputs, runtime context, API payloads, and structured outputs (`SupportResolutionSchema`) |
| **3. Runtime & UX** | **Hono 5** API + **SQLite (`better-sqlite3`)** durable checkpointing & idempotent refund ledger, **Human-in-the-Loop (HITL)** approval pause/resume for refunds ≥ \$50, and a **React + Vite + Tailwind CSS v4** Dual Dark/Light UI |
| **4. Testing & Evals** | **Vitest 5** unit, trajectory (`MockLanguageModelV4`), HITL, and protocol tests + typed **Eval Suite** (`pnpm eval`) with 4 scorers and ≥ 90% CI threshold gating |
| **5. Observability** | **OpenTelemetry JS** instrumented with `gen_ai.*` semantic conventions (`invoke_agent`, `chat`, `execute_tool`), dual-exported to **OTLP** (Langfuse / Jaeger / LangSmith ready) and local SQLite for the built-in **Trace Waterfall Viewer** |

## Quick Start (Zero API Keys Required)

By default, `AI_PROVIDER=mock` runs a deterministic AI SDK 7 `LanguageModelV4` so you can test the entire stack—including multi-step tool loops, HITL approvals, Generative UI cards, OTel waterfall traces, tests, and evals—immediately with zero API keys.

```bash
pnpm install
pnpm eval      # Run 6 eval scenarios & generate eval report
pnpm test      # Run Vitest unit, trajectory & protocol tests
pnpm dev       # Start API (http://localhost:3001) + Web UI (http://localhost:5173)
```

### Switching to a Live LLM Provider

Copy `.env.example` to `.env`, set `AI_PROVIDER` to `openai`, `anthropic`, or `google`, and provide the corresponding API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GOOGLE_GENERATIVE_AI_API_KEY`).

### External OTLP / Langfuse Export

Set `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS` in `.env` to stream `gen_ai.*` traces to Langfuse, Jaeger, Honeycomb, or any OTLP collector alongside the built-in local waterfall viewer.

## Workspace Layout

```text
ts-agent-stack/
├── apps/
│   ├── api/                 # Hono 5 server (Chat, HITL, A2A, AG-UI, OTel, MCP)
│   └── web/                 # React 19 + Vite + Tailwind CSS v4 Studio UI
├── packages/
│   ├── core/                # AI SDK 7 ToolLoopAgent, Zod 4 schemas, SQLite checkpointer
│   ├── mcp-server/          # @modelcontextprotocol/sdk server (stdio & in-memory)
│   ├── observability/       # OpenTelemetry JS gen_ai.* tracer + SQLite & OTLP exporters
│   └── evals/               # Vitest unit/trajectory/protocol tests + typed eval runner
└── .github/workflows/ci.yml # CI pipeline (typecheck, test, eval >= 90%, build)
```

## Scripts

- `pnpm dev` — Run Hono API (`:3001`) and Vite Web UI (`:5173`) concurrently
- `pnpm test` — Run all Vitest unit, trajectory, HITL, and protocol tests
- `pnpm eval` — Run the 6-scenario typed eval suite and enforce the 90% CI gate
- `pnpm typecheck` — Strict TypeScript check across all workspace packages
- `pnpm build` — Build all packages and production Vite bundle
- `pnpm mcp:stdio` — Run the MCP tool server over stdio for external MCP clients
