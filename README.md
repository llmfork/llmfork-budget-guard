# `llmfork/budget-guard` TypeScript Starter Kit

> **LLMFork — B2B DevOps & Cost-Control Platform for AI Agents**

- Agent Guides: [OpenClaw (EN)](https://llmfork.com/agents/openclaw) · [n8n (EN)](https://llmfork.com/agents/n8n) · [Claude Code (EN)](https://llmfork.com/agents/claude-code) · [PT-BR](https://llmfork.com/pt-br/agents/openclaw) · [ES (LATAM)](https://llmfork.com/es/agents/openclaw)
- Interactive Savings Calculator: [EN](https://llmfork.com/#calculator) · [PT-BR](https://llmfork.com/pt-br/#calculator) · [ES (LATAM)](https://llmfork.com/es/#calculator)

---

## EN — Deterministic Cost Fallback, 85% Soft-Cap Auto-Downgrade & Telemetry

`LLMFork` enforces strict canonical model matching on explicit model requests (`ZERO silent downgrades` — e.g. calling `anthropic/claude-sonnet-5.5` never silently substitutes another model). Separately, two explicit **opt-in** cost-control mechanisms route to an economic fallback model and emit the exact target in `X-LLMFork-Resolved-Model`:
1. Sending `model: "llmfork/budget-guard"` directly for classification, triage, or background jobs.
2. Enabling **opt-in `85%` soft-cap auto-downgrade** on your virtual key/project in the Developer Console so calls automatically step down to your configured fallback model once spend crosses 85% of the daily UTC soft cap.

In both opt-in cases, the gateway selects your key's configured fallback model (or the lowest-cost protocol-compatible model) and reports the executed canonical ID in `X-LLMFork-Resolved-Model`.

- `runBudgetGuardChat()` — calls `POST /v1/chat/completions` with `llmfork/budget-guard` and inspects `X-LLMFork-Resolved-Model` plus common Glass-Box headers.
- `runBudgetGuardAnthropic()` — calls `POST /v1/messages` with `llmfork/budget-guard` and inspects `X-LLMFork-Resolved-Model` plus common Glass-Box headers.
- `verifyDryRunPing()` — validates credentials at `$0.00` balance using `llmfork/ping`.

### Glass-Box Telemetry & 2026 Rates (EN)

- **Common response headers:** `X-LLMFork-Cache-Ratio` (observed cache-read share `0.00–1.00`, cumulative in RAM on SSE and per-request on non-SSE, letting you audit real caching against silent `1.00x` billing), `X-LLMFork-Upstream-Class` (commercial upstream pool class — reports pool tier only; it does not prove model identity or prevent billing), and `X-LLMFork-Loop-Saved-Uusd` (60s Loop Breaker savings).
- **Model integrity:** Strict canonical matching (`ZERO silent downgrades` on explicit model requests) + conditional `X-LLMFork-Resolved-Model` (emitted on opt-in `llmfork/budget-guard` or opt-in `85%` soft-cap auto-downgrade).
- **Zero-cost `llmfork/ping` (`$0.00`):** `X-LLMFork-Mode: dry_run`, `X-LLMFork-Cost-Uusd: 0`, `X-LLMFork-Settlement-Status: PING_FREE`.
- **2026 Reference Rates & Context Cliffs:**
  - `0.025x`: `anthropic/claude-fable-5.2` (linear `1M`)
  - `0.05x`: `anthropic/claude-opus-5.5`, `anthropic/claude-sonnet-5.5` (linear `1M`), and `openai/gpt-6.2` / `openai/gpt-6.1` (`> 272K` cliff)
  - `0.0606x`: `deepseek/deepseek-v4-pro` (`$0` cache write)
  - `0.10x`: `anthropic/claude-haiku-5.5` (`<= 100K`; `5.00x > 100K`), `anthropic/claude-haiku-4.5`, and `anthropic/claude-sonnet-4.6` (`> 200K` cliff)
  - `0.25x`: `x-ai/grok-4.7` (`> 200K` cliff)

### Quickstart (EN)

```bash
cp .env.example .env
export LLMFORK_API_KEY="sk-lfrk-v1-YOUR_KEY"
npm install
npm run typecheck
npm start
```

Funding: `USDC`/`USDT` from `$5.00` at `$0.00` gateway fee on L2/BSC/TON across 7 networks (**Arbitrum One, Base, Polygon, BNB Smart Chain, TON, Tron TRC-20, Ethereum ERC-20**) at live Console rates. See [llmfork.com/pay](https://llmfork.com/pay).

### DeepSeek Harness, Hermes Multi-Agent & Per-Branch Budget Examples (`examples/`)

- [`examples/deepseek-harness-hermes.ts`](examples/deepseek-harness-hermes.ts) — Typed multi-agent harness client dispatching `/v1/messages` (`planner`) and `/v1/chat/completions` (`coder`, `fast_triage`) against `https://api.llmfork.com`, tagging requests with `X-LLMFork-Tag`, reading `x-llmfork-key-budget-remaining-uusd`, and halting cleanly on `HTTP 402` (`key_spend_cap_exceeded`, falling back to `unknown_402` on non-JSON/untagged `402` payloads) with zero infinite retries.
- [`examples/hermes-multi-agent.json`](examples/hermes-multi-agent.json) — Declarative Hermes role routing map (`planner` -> `anthropic/claude-opus-5.5` via `/v1/messages`, `coder` -> `anthropic/claude-sonnet-5.5` via `/v1/chat/completions`, `fast_triage` -> `deepseek/deepseek-v4.1-flash` with opt-in `llmfork/budget-guard` fallback via `/v1/chat/completions`).
- [`examples/per-branch-budget-env.sh`](examples/per-branch-budget-env.sh) — Sourceable bash helper validating `LLMFORK_API_KEY`, exporting `LLMFORK_BASE_URL` and `X_LLMFORK_TAG="branch:<git-branch>"` into the caller shell, and running a `$0.00` `llmfork/ping` preflight check (supports `--skip-preflight` for offline env export).
- [`examples/pre-commit-branch-key-check.sh`](examples/pre-commit-branch-key-check.sh) — Reusable git `pre-commit` hook blocking staged `.env` files, scanning added lines for `sk-lfrk-v1-...` tokens without printing secrets, and enforcing branch-scoped Task Budget Passes under opt-in `LLMFORK_BRANCH_KEY_GUARD=1` via SHA-256 comparison against `.git/llmfork-main-key.sha256`.
- [`examples/budget-status-bar.ts`](examples/budget-status-bar.ts) — Zero-dependency, pure `BigInt` status bar parser for `curl -D` header files (`--headers-file`) or stdin (`--stdin`). Formats `x-llmfork-key-budget-limit-uusd`, `x-llmfork-key-budget-remaining-uusd`, `x-llmfork-cache-ratio`, and `x-llmfork-resolved-model`.

```bash
source examples/per-branch-budget-env.sh
npx tsx examples/deepseek-harness-hermes.ts
npm run budget-status -- --headers-file .llmfork-last-headers
```

### Task Budget Passes (`59` Models / `17` Labs)

For isolated agent runs or Git branches, mint a scoped **Task Budget Pass** with an explicit `maxSpendUusd` cap across all `59` whitelisted models in `17` labs:
- **Graceful stop:** optional `SOFT_FINAL_TURN` lets the agent summarize before hard cutoff.
- **Fail-closed halt:** once exhausted, requests stop cleanly with `HTTP 402` (`key_spend_cap_exceeded`) before upstream dispatch.
- **In-Place Extend:** top up the same key's budget in the Console without rotating credentials or invalidating your active KV-cache prefix.

---

## PT-BR — Fallback Econômico, Auto-Downgrade em 85% do Teto e Telemetria

A `LLMFork` aplica correspondência canônica estrita em chamadas de modelos explícitos (`ZERO silent downgrades` — um pedido para `anthropic/claude-sonnet-5.5` nunca é trocado em segredo). Separadamente, dois mecanismos **opt-in** permitem economia automática com declaração explícita no header `X-LLMFork-Resolved-Model`:
1. Enviar `model: "llmfork/budget-guard"` para triagem, classificação em lote ou rotinas em segundo plano.
2. Ativar na chave virtual/projeto o **auto-downgrade opt-in ao atingir 85% do soft-cap diário** em UTC, redirecionando novas chamadas ao modelo de fallback configurado.

- `runBudgetGuardChat()` — executa `POST /v1/chat/completions` com `llmfork/budget-guard` e lê `X-LLMFork-Resolved-Model` e os headers Glass-Box.
- `runBudgetGuardAnthropic()` — executa `POST /v1/messages` com `llmfork/budget-guard` e lê `X-LLMFork-Resolved-Model` e os headers Glass-Box.
- `verifyDryRunPing()` — valida a chave com saldo `$0.00` via `llmfork/ping` (`X-LLMFork-Mode: dry_run`, `X-LLMFork-Cost-Uusd: 0`, `X-LLMFork-Settlement-Status: PING_FREE`).

### Telemetria Glass-Box, Tarifas 2026 e Pagamento sem IOF (PT-BR)

- **Headers comuns:** `X-LLMFork-Cache-Ratio` (fração observada de cache-read `0.00–1.00`, acumulada em RAM no SSE e por chamada no non-SSE, para auditar contra cobrança silenciosa de `1.00x`), `X-LLMFork-Upstream-Class` (classe comercial do pool — informa apenas a classe do pool e não comprova identidade do modelo nem impede cobrança) e `X-LLMFork-Loop-Saved-Uusd`.
- **Tarifas e degraus 2026:**
  - `0.025x`: Claude Fable 5.2 (linear `1M`)
  - `0.05x`: Opus 5.5, Sonnet 5.5 (lineares `1M`) e GPT-6.2 / GPT-6.1 (degrau `> 272K`)
  - `0.0606x`: DeepSeek V4 Pro (escrita `$0`)
  - `0.10x`: Haiku 5.5 (`<= 100K`; `5.00x > 100K`), Haiku 4.5 e Sonnet 4.6 (degrau `> 200K`)
  - `0.25x`: Grok 4.7 (degrau `> 200K`)
- **Sem IOF (`+11.92%` no cartão vs 7 redes cripto):** Evite `~5.5%` de taxa + `3.5%` IOF + `~2.5%` spread (`+11.92%`) recarregando `USDC`/`USDT` por 7 redes (**Arbitrum One, Base, Polygon, BNB Smart Chain, TON, Tron TRC-20 e Ethereum ERC-20**, a partir de `$5.00`, taxa `$0.00` em L2/BSC/TON) com recibo PDF com CNPJ. Veja [llmfork.com/pt-br/pay](https://llmfork.com/pt-br/pay), [llmfork.com/pt-br/#calculator](https://llmfork.com/pt-br/#calculator) e [llmfork.com/pt-br/agents/openclaw](https://llmfork.com/pt-br/agents/openclaw).

### Início Rápido (PT-BR)

```bash
cp .env.example .env
export LLMFORK_API_KEY="sk-lfrk-v1-YOUR_KEY"
npm install
npm run typecheck
npm start
```

---

## ES — Respaldo Económico, Auto-Downgrade al 85% y Telemetría (LATAM)

`LLMFork` exige coincidencia canónica estricta en llamadas a modelos explícitos (`ZERO silent downgrades` — pedir `anthropic/claude-sonnet-5.5` nunca sustituye el modelo en secreto). Por separado, dos mecanismos **opt-in** enrutan a un modelo económico de respaldo y declaran el modelo ejecutado en `X-LLMFork-Resolved-Model`:
1. Enviar `model: "llmfork/budget-guard"` explícitamente para clasificación o tareas en segundo plano.
2. Activar el **auto-downgrade opt-in al 85% del soft-cap diario** en UTC desde la consola sobre tu llave virtual o proyecto.

- `runBudgetGuardChat()` — llama a `POST /v1/chat/completions` con `llmfork/budget-guard` y lee `X-LLMFork-Resolved-Model` y las cabeceras Glass-Box.
- `runBudgetGuardAnthropic()` — llama a `POST /v1/messages` con `llmfork/budget-guard` y lee `X-LLMFork-Resolved-Model` y las cabeceras Glass-Box.
- `verifyDryRunPing()` — valida tu llave con saldo `$0.00` mediante `llmfork/ping` (`X-LLMFork-Mode: dry_run`, `X-LLMFork-Cost-Uusd: 0`, `X-LLMFork-Settlement-Status: PING_FREE`).

### Telemetría Glass-Box, Tarifas 2026 y Fondeo LATAM (ES)

- **Cabeceras comunes:** `X-LLMFork-Cache-Ratio` (proporción observada de cache-read `0.00–1.00`, acumulada en RAM en SSE y por solicitud en non-SSE, para auditar frente a cobros ocultos de `1.00x`), `X-LLMFork-Upstream-Class` (clase comercial del pool — no demuestra identidad del modelo ni impide cobros) y `X-LLMFork-Loop-Saved-Uusd`.
- **Tarifas y umbrales 2026:**
  - `0.025x`: Claude Fable 5.2 (lineal `1M`)
  - `0.05x`: Opus 5.5, Sonnet 5.5 (lineales `1M`) y GPT-6.2 / GPT-6.1 (umbral `> 272K`)
  - `0.0606x`: DeepSeek V4 Pro (escritura `$0`)
  - `0.10x`: Haiku 5.5 (`<= 100K`; `5.00x > 100K`), Haiku 4.5 y Sonnet 4.6 (umbral `> 200K`)
  - `0.25x`: Grok 4.7 (umbral `> 200K`)
- **Fondeo sin bloqueos de tarjetas:** Carga desde `$5.00` en `USDC`/`USDT` por 7 redes (**Arbitrum One, Base, Polygon, BNB Smart Chain, TON, Tron TRC-20 y Ethereum ERC-20**, `$0.00` comisión en L2/BSC/TON). Consulta [llmfork.com/es/pay](https://llmfork.com/es/pay), simula tu ahorro en [llmfork.com/es/#calculator](https://llmfork.com/es/#calculator) y revisa [llmfork.com/es/agents/openclaw](https://llmfork.com/es/agents/openclaw).

### Inicio Rápido (ES)

```bash
cp .env.example .env
export LLMFORK_API_KEY="sk-lfrk-v1-YOUR_KEY"
npm install
npm run typecheck
npm start
```
