const OPENAI_BASE_URL = (process.env.LLMFORK_BASE_URL ?? 'https://api.llmfork.com/v1').replace(/\/+$/, '');
const ANTHROPIC_ROOT_URL = OPENAI_BASE_URL.replace(/\/v1$/, '');
const API_KEY = process.env.LLMFORK_API_KEY ?? 'sk-lfrk-v1-YOUR_KEY';

export interface GlassBoxTelemetry {
  /** Observed cache-read share (0.00-1.00), cumulative in RAM on SSE and per-request on non-SSE. */
  cacheRatio: string | null;
  /** Commercial upstream pool class (reports pool tier only; does not prove model identity or prevent billing). */
  upstreamClass: string | null;
  /** Microdollars saved by the 60s Loop Breaker on this request/session. */
  loopSavedUusd: string | null;
  /** Conditional canonical model header emitted on opt-in routing such as llmfork/budget-guard. */
  resolvedModel: string | null;
}

export interface BudgetGuardResult extends GlassBoxTelemetry {
  requestedModel: string;
  content: string;
  settlementStatus: string | null;
}

export interface DryRunPingResult {
  mode: string | null;
  costUusd: string | null;
  settlementStatus: string | null;
}

function extractGlassBoxTelemetry(headers: Headers): GlassBoxTelemetry {
  return {
    cacheRatio: headers.get('x-llmfork-cache-ratio'),
    upstreamClass: headers.get('x-llmfork-upstream-class'),
    loopSavedUusd: headers.get('x-llmfork-loop-saved-uusd'),
    resolvedModel: headers.get('x-llmfork-resolved-model'),
  };
}

export async function runBudgetGuardChat(prompt: string): Promise<BudgetGuardResult> {
  const requestedModel = 'llmfork/budget-guard';
  const res = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: requestedModel,
      stream: false,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Budget-guard OpenAI call failed with HTTP ${res.status}: ${await res.text()}`);
  }

  const payload = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return {
    requestedModel,
    content: payload.choices?.[0]?.message?.content ?? '',
    settlementStatus: res.headers.get('x-llmfork-settlement-status'),
    ...extractGlassBoxTelemetry(res.headers),
  };
}

export async function runBudgetGuardAnthropic(prompt: string): Promise<BudgetGuardResult> {
  const requestedModel = 'llmfork/budget-guard';
  const res = await fetch(`${ANTHROPIC_ROOT_URL}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: requestedModel,
      max_tokens: 256,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Budget-guard Anthropic call failed with HTTP ${res.status}: ${await res.text()}`);
  }

  const payload = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };

  return {
    requestedModel,
    content: payload.content?.find((block) => block.type === 'text')?.text ?? '',
    settlementStatus: res.headers.get('x-llmfork-settlement-status'),
    ...extractGlassBoxTelemetry(res.headers),
  };
}

export async function verifyDryRunPing(): Promise<DryRunPingResult> {
  const res = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'llmfork/ping',
      stream: false,
      messages: [{ role: 'user', content: 'ping' }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Ping check failed with HTTP ${res.status}: ${await res.text()}`);
  }

  return {
    mode: res.headers.get('x-llmfork-mode'),
    costUusd: res.headers.get('x-llmfork-cost-uusd'),
    settlementStatus: res.headers.get('x-llmfork-settlement-status'),
  };
}

async function main(): Promise<void> {
  if (!process.env.LLMFORK_API_KEY) {
    process.stdout.write(
      'Set LLMFORK_API_KEY=sk-lfrk-v1-YOUR_KEY to call llmfork/budget-guard and inspect X-LLMFork-Resolved-Model.\n',
    );
    return;
  }

  const ping = await verifyDryRunPing();
  process.stdout.write(
    `Ping mode=${ping.mode ?? 'none'} costUusd=${ping.costUusd ?? 'none'} settlement=${ping.settlementStatus ?? 'none'}\n`,
  );

  const result = await runBudgetGuardChat('Classify ticket priority (P1/P2/P3): Invoice PDF missing.');
  process.stdout.write(
    `Requested=${result.requestedModel} Resolved=${result.resolvedModel ?? 'none'} CacheRatio=${result.cacheRatio ?? 'none'} UpstreamClass=${result.upstreamClass ?? 'none'} LoopSavedUusd=${result.loopSavedUusd ?? 'none'} Reply=${result.content}\n`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
