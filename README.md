# AgentOS (DevFactory OS)

AgentOS is a Next.js app that presents multi-agent task execution as an operating system. A browser shell accepts commands, a kernel routes work onto a typed agent graph, CPU pipeline stages run in order, GPU workers run after dispatch, and HydraDB stores per-agent memory. Supabase Realtime Broadcast drives the live panels.

The product name in the UI is **DevFactory OS**. The repository and GitHub Pages path use **agentOS**.

Live demo: [https://agent-os-beta-eight.vercel.app](https://agent-os-beta-eight.vercel.app)

Stack: Next.js 15, React 19, xterm.js, Google Gemini, HydraDB, Supabase Realtime Broadcast.

This repository is an orchestration monitor and demo runtime. It records pipeline steps, memory writes, and UI state. It does not ship a separate evaluation harness for agent quality. Checks that do exist are listed under [Testing](#testing).

## What it does

- Serves a landing page at `/` and the OS shell at `/os`.
- Accepts shell commands such as `submit`, `recall`, `status`, and `spawn agent`.
- Runs a six-stage CPU pipeline (`INTAKE` → `PLAN` → `ROUTE` → `DISPATCH` → `VERIFY` → `COMMIT`) for `submit` tasks that are not build demos.
- Treats `submit build …` as a build demo: Gemini (or a local fallback) produces a small web app, the UI streams files, and `/demo` hosts the preview.
- Stores operational memory in HydraDB under graph prefixes (`user.session`, `kernel.orchestrator`, `cpu.*`, `gpu.worker`, `io.bus`, `hydradb.memory`).
- Broadcasts kernel, CPU, GPU, memory, I/O, graph, and build events over Supabase channels so the workspace panels can update live.

Without API keys, the landing page, `/os` UI, `status`, `help`, and agent listing still run. Commands that need Gemini or HydraDB return a fault until those keys are set.

## Architecture

```text
Browser shell / workspace UI
        |
        v
POST /api/os/command  -->  kernel.orchestrator
        |                         |
        |                         +--> CPU pipeline (runCpuPipeline)
        |                         |         |
        |                         |         +--> GPU workers after DISPATCH
        |                         |
        |                         +--> HydraDB recall / write
        |
        +--> Supabase Broadcast (os:kernel, os:cpu, os:gpu, os:memory, os:io, os:graph, os:build)
```

| Layer | Code / route | Role |
|-------|----------------|------|
| Kernel | `/api/os/command`, `/api/agents/kernel` | Parse shell input, route tools, stream output |
| CPU | `/api/agents/cpu`, `lib/ai/run-cpu.ts` | Sequential pipeline via `runCpuPipeline` |
| GPU | `/api/agents/gpu` | Parallel workers after DISPATCH (`gpu_dispatch` → `os:gpu`) |
| Graph | `lib/os/agent-graph.ts` | Typed templates, DAG edges, memory prefixes |
| HydraDB | `/api/hydradb/*`, `lib/hydradb/memory.ts` | Tenant boot, add memory, recall |
| Realtime | `lib/supabase/*` | Broadcast on `os:kernel`, `os:cpu`, `os:memory`, `os:io`, `os:gpu`, `os:graph`, `os:build` |
| Build demo | `lib/os/run-build-demo.ts`, `/demo` | Assemble and host a generated preview app |

Pipeline state lives in process memory (`lib/os/pipeline.ts`). It is per server instance, not a durable job queue.

### VERIFY in this codebase

`cpu.verify` is a pipeline stage on the agent graph. When Gemini is configured, that stage can call the model with tools. When the stage runs tool-only, it emits an I/O event with `ok: true`. The build demo VERIFY stage updates the UI (`running` then `pass`) after files are assembled. `/api/os/verify` reports whether Gemini, HydraDB, and Supabase environment variables are set. `/api/hydradb/verify` checks HydraDB connectivity. These paths are runtime and connectivity checks, not a scored evaluation of agent behavior.

## Quick start

Requires Node.js 20 or newer (see `.nvmrc`).

```bash
git clone https://github.com/SJ2006-stack/agentOS.git
cd agentOS
cp .env.example .env.local
# Optional for a first boot: fill GEMINI_API_KEY, HYDRADB_API_KEY, and Supabase keys

npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the hero landing page, then **Spawn your first agent** to enter the OS at `/os`.

Confirm the process is up:

```bash
curl -sS http://localhost:3000/api/os/heartbeat
# {"ok":true,"uptimeMs":...}

curl -sS http://localhost:3000/api/os/verify
# reports which of Gemini, HydraDB, and Supabase are configured
```

`npm install` also works. `npm ci` matches CI and uses `package-lock.json`.

### What runs without keys

| Surface | Without keys |
|---------|----------------|
| `/`, `/os`, `/demo` | Yes |
| Shell `help`, `status`, `agents` | Yes |
| Shell `submit` | Pipeline runs tool-only when Gemini is unset |
| `recall`, `memory stream`, `show memory`, `create agent`, `spawn agent` | Needs HydraDB; several of these also need Gemini |
| Live memory and graph broadcasts | Needs Supabase keys |

### App routes (`app/`)

| Path | URL | Role |
|------|-----|------|
| `page.tsx` | `/` | Landing |
| `os/page.tsx` | `/os` | DevFactory OS shell |
| `demo/page.tsx` | `/demo` | Hosted build-demo preview |
| `final-demo/page.tsx` | `/final-demo` | Finale demo UI |
| `api/os/*` | `/api/os/...` | Command, verify, heartbeat, search, create-agent, build-app |
| `api/agents/*` | `/api/agents/...` | Kernel, CPU, GPU, registry |
| `api/hydradb/*` | `/api/hydradb/...` | Tenant boot, memories, recall, verify |
| `api/demo/preview` | `/api/demo/preview` | Latest generated preview HTML |

> **GitHub Pages:** builds use `GITHUB_PAGES=true`, which sets `basePath` to `/agentOS` (site URL: `https://<user>.github.io/agentOS/`). Local dev and Vercel deploy serve the app at `/` with no base path. GitHub Pages is a static export, so API routes are not available there.

## Shell commands

| Command | Action |
|---------|--------|
| `help` | Print the command list |
| `submit <task>` | Queue task → CPU pipeline (INTAKE→COMMIT) → GPU workers on DISPATCH |
| `submit build <pitch>` | Run the build demo and publish a preview at `/demo` |
| `recall <query>` | Recall from HydraDB, stream `[memory]` chunks to terminal |
| `memory stream` | Stream recent operational memory |
| `memory stream <query>` | Stream memory for a specific query |
| `show memory` | Show recent system memory |
| `status` | Kernel + HydraDB connectivity |
| `spawn <n>` | Dispatch GPU worker batch (tool-only unless `GPU_SPAWN_LLM=1`) |
| `spawn agent <id>` | Activate graph/custom agent (LLM only when policy allows) |
| `create agent <name> "<role>"` | Register custom agent in HydraDB (no LLM; spawn separately) |
| `agents` / `list agents` | List builtin + custom agent templates |
| `agent status` | Active agents for current task |
| `kill <agentId>` | Acknowledge agent kill (kernel LLM) |
| `config model` | Reports that the model is fixed to Gemini Flash |

## Agent graph & HydraDB memory

DevFactory OS uses a **unified agent graph** (`lib/os/agent-graph.ts`): typed templates with fixed system roles, DAG edges, and a shared HydraDB memory hub.

### Graph structure

```text
user.session → kernel.orchestrator → cpu.intake → … → cpu.dispatch → gpu.worker
                                                      ↘ cpu.verify → cpu.commit
io.bus ───────────────────────────────────────────────→ hydradb.memory (hub)
(all agents write/recall through graph memory helpers)
```

Exports: `AGENT_GRAPH`, `getAgentTemplate(id)`, `getDownstreamAgents(id)`.

### HydraDB helpers (`lib/hydradb/memory.ts`)

| Function | Purpose |
|----------|---------|
| `writeAgentMemory(templateId, text, metadata)` | Writes to the template’s `sub_tenant_id` with `infer: false`, `metadata.agent_template`, optional `user_turn_id`, and **forceful relations** to upstream graph nodes for the same `task_id` |
| `writeUserInteraction(command, responseSummary, taskId?)` | Persists shell input under `user.session` before kernel routing |
| `recallGraphContext(query, taskId?)` | Recalls orchestrator + CPU pipeline + user session (+ I/O); used by kernel `recall_all_context` / `stream_memory_to_user` |

### User interaction flow

1. Shell POST `/api/os/command` → `writeUserInteraction` (HydraDB `user.session`) → `os:graph` `node_active` for user + kernel.
2. Kernel routes (`submit`, `recall`, etc.); CPU/GPU steps call `writeAgentMemory` with graph template IDs.
3. Each agent memory links to prior nodes on the same task via HydraDB `relations.cortex_source_ids`.
4. UI **Agent Graph** panel highlights the active node from `os:cpu` + `os:graph` Realtime.

### Memory prefixes

| Prefix | Role |
|--------|------|
| `user.session` | Shell commands and outcomes |
| `kernel.orchestrator` | Main orchestrator |
| `cpu.intake` … `cpu.commit` | CPU pipeline steps |
| `gpu.worker` / `gpu.worker.{id}` | GPU worker template and instances |
| `io.bus` | Persisted I/O summaries (`emit_io` with `persist: true`) |
| `hydradb.memory` | Graph memory hub (boot slot) |

Metadata on each write: `agent_template`, `agent_id`, `pipeline_step`, `task_id`, optional `user_turn_id`.

- `infer: false`: structured operational facts
- `infer: true`: raw dialogue logs only

## LLM layer

**LLM usage is billed to your Google API key** (`GEMINI_API_KEY`, or `GOOGLE_API_KEY`). Track spend in [Google AI Studio](https://aistudio.google.com/) / Google Cloud console.

Gemini is called only when `agentNeedsLlm(templateId, action)` is true in `lib/ai/agent-llm-policy.ts` (not on every tool-only CPU/GPU step). Model: `gemini-flash-latest`. Tool loops use the Gemini `generateContent` API in `lib/ai/gemini-agent.ts`. After each LLM call, the shell may show `[usage] tokens: prompt=X completion=Y` and broadcast `os:kernel` `usage_tick` for the KernelBar.

The build demo uses `gemini-2.0-flash` in `lib/ai/gemini-build.ts`, with a local file fallback if generation fails.

| Agent / step | spawn | step | recall |
|--------------|-------|------|--------|
| `kernel.orchestrator` | LLM | LLM | LLM |
| `user.session` | n/a | n/a | LLM |
| `cpu.intake`, `cpu.plan`, `cpu.verify` | LLM | LLM | n/a |
| `cpu.route`, `cpu.dispatch`, `cpu.commit` | tool-only | tool-only | n/a |
| `gpu.worker` | tool-only* | n/a | n/a |
| `io.bus`, `hydradb.memory` | tool-only | tool-only | n/a |
| `custom.*` | LLM | LLM | LLM |

\* Set `GPU_SPAWN_LLM=1` for optional short GPU worker completions on spawn.

## HydraDB API routes

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/hydradb/verify` | GET | Connectivity check (no key → `configured: false`) |
| `/api/hydradb/tenants/create` | POST | Ensure tenant exists (`HYDRADB_TENANT_ID`) |
| `/api/hydradb/boot` | POST | Seed boot slots for all memory prefixes |
| `/api/hydradb/memories` | POST | `{ sub_tenant_id, text, infer?, metadata? }`: write then `os:memory` broadcast |
| `/api/hydradb/recall` | POST | `{ query, sub_tenant_id?, aggregate? }`: recall then broadcast chunks |

Live-only: HydraDB write/recall/boot routes return **503** when `HYDRADB_API_KEY` is unset. `/api/hydradb/verify` still returns JSON with `configured: false`.

Default tenant id in code is `devfactory-os` when `HYDRADB_TENANT_ID` is unset.

## Testing

| Check | Command | What it covers |
|-------|---------|----------------|
| Lint | `npm run lint` | ESLint (`eslint-config-next`) |
| Production build | `npm run build` | Next.js compile and typecheck |
| HTTP smoke | `npm run test:smoke` | Landing, `/os`, `/demo`, verify, heartbeat, HydraDB verify, shell `status`. Needs a running server |
| Playwright e2e | `npm run test:e2e` | Landing CTA, `/os` shell, DOOM fixture modal, create-agent overlay, non-fatal `status` command |

Install Playwright Chromium once before e2e: `npx playwright install chromium`.

CI (`.github/workflows/ci.yml`) runs `npm ci`, lint, build, then starts the production server and runs the HTTP smoke script. Playwright e2e stays local; see `docs/testing.md`.

`/api/os/verify` is the env probe used by the shell banner. It is not an agent-behavior score.

## Deploy (Vercel)

1. Push to GitHub and import the repo in [Vercel](https://vercel.com/new), or run:

```bash
npx vercel
```

2. In **Project → Settings → Environment Variables**, add (placeholders only in repo; use real values in Vercel):

| Variable | Required | Notes |
|----------|----------|-------|
| `GEMINI_API_KEY` | Yes | Google Gemini API key. Powers LLM routes (kernel/CPU model: `gemini-flash-latest`). `GOOGLE_API_KEY` is accepted as an alias. |
| `HYDRADB_API_KEY` | Yes | Live HydraDB; no mock fallback |
| `HYDRADB_TENANT_ID` | No | Defaults to `devfactory-os` (see `.env.example`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Realtime panels |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Client subscribe |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server broadcast only |
| `DEMO_DEPLOY_URL` | Recommended | Stable production origin (server). Do not use `*-projects.vercel.app`. `/demo` is appended if no path |
| `DEMO_DEPLOY_PATH` | No | Demo path when `DEMO_DEPLOY_URL` has no path (default `/demo`) |
| `NEXT_PUBLIC_DEMO_DEPLOY_URL` | Recommended | Full demo URL for client modal/Open link (e.g. `https://…/demo`; baked in at build) |
| `NEXT_PUBLIC_SITE_URL` | No | Alias for deploy modal if `DEMO_DEPLOY_URL` unset |
| `NEXT_PUBLIC_APP_URL` | Recommended | Production origin for callbacks; do not use `localhost` on Vercel |
| `DEMO_DEPLOY_LEGACY_HOST` | No | Exact old hostname to 308-redirect to stable demo URL (`…/demo`) |
| `DEMO_DEPLOY_LEGACY_HOSTS` | No | Comma-separated legacy hosts (optional; `*-projects.vercel.app` auto-redirects when `DEMO_DEPLOY_URL` is set) |
| `GITHUB_PAGES` | No | Must be **unset** or `false` on Vercel (static export is GitHub Pages only) |
| `TAVILY_API_KEY` | No | Web search for Researcher create-agent flow (preferred) |
| `SERPER_API_KEY` | No | Web search fallback if Tavily unset |
| `NEXT_PUBLIC_ENABLE_DOOM_DEMO` | No | `1` / `0`. DOOM hero demo; on in dev when unset |
| `GPU_SPAWN_LLM` | No | Set to `1` to allow short GPU worker completions on spawn |

**Recommended production env** (replace with your Vercel production domain):

```bash
# Stable origin. Do not use the per-deployment *-projects.vercel.app URL
DEMO_DEPLOY_URL=https://<your-production-domain>.vercel.app
DEMO_DEPLOY_PATH=/demo
# Full URL for Deploy complete modal Open / Copy (include /demo)
NEXT_PUBLIC_DEMO_DEPLOY_URL=https://<your-production-domain>.vercel.app/demo
NEXT_PUBLIC_APP_URL=https://<your-production-domain>.vercel.app
# Optional: old preview hostname (middleware redirects to …/demo)
DEMO_DEPLOY_LEGACY_HOST=agent-<hash>-<user>-projects.vercel.app
```

If unset, the app falls back to `VERCEL_PROJECT_PRODUCTION_URL` then branch/deployment hosts, but **skips** unstable `*-projects.vercel.app` URLs and appends `DEMO_DEPLOY_PATH` (`/demo` by default). Set the vars above in Vercel **Production** and redeploy so the deploy modal and Open link use `https://<domain>/demo`.

3. Redeploy after env changes. `vercel.json` sets `GITHUB_PAGES=false` and longer `maxDuration` for agent/HydraDB routes. `/demo` is served by `app/demo/page.tsx`. `/final-demo` is a separate finale page.

**Gemini on Vercel:** Use the exact name `GEMINI_API_KEY` (or `GOOGLE_API_KEY`). Do **not** prefix with `NEXT_PUBLIC_`. The key must stay server-only. After saving env vars, redeploy Production. Confirm with:

```bash
curl -sS https://<your-production-domain>/api/os/verify
# → {"geminiConfigured":true,...}
```

In the OS shell, `status` prints the verify URL when Gemini is missing.

Never commit real API keys. Copy from `.env.example` into `.env.local` or Vercel only.

### Change to a new Vercel project URL

1. Create or select the new Vercel project and note its **production** URL.
2. In **Project → Settings → Environment Variables** (Production), set `DEMO_DEPLOY_URL`, `DEMO_DEPLOY_PATH=/demo`, `NEXT_PUBLIC_DEMO_DEPLOY_URL` (with `/demo`), and `NEXT_PUBLIC_APP_URL`.
3. **Redeploy.** `NEXT_PUBLIC_*` values are baked in at build time.
4. Optional: on the **old** project, set `DEMO_DEPLOY_LEGACY_HOST` (old hostname) and `DEMO_DEPLOY_URL` (new URL); `middleware.ts` redirects visitors.
5. Do **not** set `GITHUB_PAGES=true` on Vercel (breaks API routes).

### Health check (monitoring)

The kernel heartbeat endpoint is used by the shell (`useKernelHeartbeat`) and is suitable for uptime probes:

```bash
# POST (matches shell client poll)
curl -sS -X POST https://<your-host>/api/os/heartbeat
# GET (load balancers that only allow GET)
curl -sS https://<your-host>/api/os/heartbeat
# → {"ok":true,"uptimeMs":<number>}
```

Expect **200** with `ok: true`. On failure, check Vercel function logs and Supabase broadcast credentials. Poll every 30–60s when the OS tab is expected to be active (the client skips polling when the document is hidden).

## Demo script

```text
submit build auth microservice with JWT
status
recall auth preferences
memory stream JWT
show memory
```

Watch CPU steps pulse, GPU heatmap light up on DISPATCH, and Hydra memory panel fill from Realtime.

`submit build …` needs Gemini. `recall` and `memory stream` need HydraDB and Gemini.
