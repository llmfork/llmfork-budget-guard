const OPENAI_BASE_URL = (
  process.env.LLMFORK_BASE_URL ?? 'https://api.llmfork.com/v1'
).replace(/\/+$/, '');
const API_KEY = process.env.LLMFORK_API_KEY ?? 'sk-lfrk-v1-YOUR_KEY';

export type HermesRole = 'planner' | 'coder' | 'fast_triage';
export type HermesProtocol = 'openai_chat' | 'anthropic_messages';

export const HERMES_ROLE_MODELS: Readonly<Record<HermesRole, string>> = {
  planner: 'anthropic/claude-opus-5.5',
  coder: 'anthropic/claude-sonnet-5.5',
  fast_triage: 'deepseek/deepseek-v4.1-flash',
};

export const HERMES_ROLE_PROTOCOLS: Readonly<Record<HermesRole, HermesProtocol>> = {
  planner: 'anthropic_messages',
  coder: 'openai_chat',
  fast_triage: 'openai_chat',
};

export const HERMES_ROLE_ENDPOINTS: Readonly<Record<HermesRole, string>> = {
  planner: '/v1/messages',
  coder: '/v1/chat/completions',
  fast_triage: '/v1/chat/completions',
};

export interface HarnessTurnOptions {
  role: HermesRole;
  prompt: string;
  systemPrompt?: string;
  tag?: string;
  modelOverride?: string;
  protocolOverride?: HermesProtocol;
  apiKey?: string;
  baseUrl?: string;
}

export interface HarnessTurnOk {
  halted: false;
  httpStatus: number;
  role: HermesRole;
  protocol: HermesProtocol;
  endpoint: string;
  model: string;
  content: string;
  tag: string;
  keyBudgetRemainingUusd: string | null;
  cacheRatio: string | null;
  loopSavedUusd: string | null;
  resolvedModel: string | null;
}

export interface HarnessTurnHalted {
  halted: true;
  httpStatus: 402;
  role: HermesRole;
  protocol: HermesProtocol;
  endpoint: string;
  model: string;
  tag: string;
  errorCode: string;
  message: string;
  keyBudgetRemainingUusd: string | null;
}

export type HarnessTurnResult = HarnessTurnOk | HarnessTurnHalted;

function parseBudgetErrorPayload(
  rawText: string,
  headerErrorCode?: string | null,
): { code: string; message: string } {
  const normalizedHeaderCode =
    typeof headerErrorCode === 'string' && headerErrorCode.trim().length > 0
      ? headerErrorCode.trim()
      : null;
  try {
    const parsed = JSON.parse(rawText) as {
      error?: { code?: unknown; message?: unknown };
      code?: unknown;
      message?: unknown;
    };
    const code =
      normalizedHeaderCode ??
      (typeof parsed.error?.code === 'string' && parsed.error.code.length > 0
        ? parsed.error.code
        : typeof parsed.code === 'string' && parsed.code.length > 0
          ? parsed.code
          : 'unknown_402');
    const message =
      typeof parsed.error?.message === 'string'
        ? parsed.error.message
        : typeof parsed.message === 'string'
          ? parsed.message
          : rawText;
    return { code, message };
  } catch {
    return { code: normalizedHeaderCode ?? 'unknown_402', message: rawText };
  }
}

/**
 * Execute one DeepSeek Harness / Hermes multi-agent turn via LLMFork.
 * Routes each role through its configured protocol (/v1/messages or /v1/chat/completions)
 * and halts cleanly on HTTP 402 (fail-closed) with zero retries.
 */
export async function runHermesHarnessTurn(
  options: HarnessTurnOptions,
): Promise<HarnessTurnResult> {
  const baseUrl = (options.baseUrl ?? OPENAI_BASE_URL).replace(/\/+$/, '');
  const anthropicRoot = baseUrl.replace(/\/v1$/, '');
  const apiKey = options.apiKey ?? API_KEY;
  const model = options.modelOverride ?? HERMES_ROLE_MODELS[options.role];
  const protocol = options.protocolOverride ?? HERMES_ROLE_PROTOCOLS[options.role];
  const endpoint =
    protocol === 'anthropic_messages' ? '/v1/messages' : '/v1/chat/completions';
  const tag = options.tag ?? `hermes:${options.role}`;

  const res =
    protocol === 'anthropic_messages'
      ? await fetch(`${anthropicRoot}/v1/messages`, {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
            'X-LLMFork-Tag': tag,
          },
          body: JSON.stringify({
            model,
            max_tokens: 1024,
            stream: false,
            ...(options.systemPrompt ? { system: options.systemPrompt } : {}),
            messages: [{ role: 'user', content: options.prompt }],
          }),
        })
      : await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'X-LLMFork-Tag': tag,
          },
          body: JSON.stringify({
            model,
            stream: false,
            messages: [
              ...(options.systemPrompt
                ? [{ role: 'system' as const, content: options.systemPrompt }]
                : []),
              { role: 'user' as const, content: options.prompt },
            ],
          }),
        });

  const keyBudgetRemainingUusd = res.headers.get('x-llmfork-key-budget-remaining-uusd');

  if (res.status === 402) {
    const rawText = await res.text();
    const parsed = parseBudgetErrorPayload(
      rawText,
      res.headers.get('x-llmfork-error-code'),
    );
    return {
      halted: true,
      httpStatus: 402,
      role: options.role,
      protocol,
      endpoint,
      model,
      tag,
      errorCode: parsed.code,
      message: parsed.message,
      keyBudgetRemainingUusd,
    };
  }

  if (!res.ok) {
    throw new Error(
      `Hermes harness turn failed (role=${options.role}, status=${res.status}): ${await res.text()}`,
    );
  }

  let content = '';
  if (protocol === 'anthropic_messages') {
    const payload = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    content = payload.content?.find((block) => block.type === 'text')?.text ?? '';
  } else {
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    content = payload.choices?.[0]?.message?.content ?? '';
  }

  return {
    halted: false,
    httpStatus: res.status,
    role: options.role,
    protocol,
    endpoint,
    model,
    content,
    tag,
    keyBudgetRemainingUusd,
    cacheRatio: res.headers.get('x-llmfork-cache-ratio'),
    loopSavedUusd: res.headers.get('x-llmfork-loop-saved-uusd'),
    resolvedModel: res.headers.get('x-llmfork-resolved-model'),
  };
}

/**
 * Run a sequence of multi-agent steps and stop immediately if HTTP 402 is returned.
 */
export async function runHermesPipeline(
  steps: readonly HarnessTurnOptions[],
): Promise<HarnessTurnResult[]> {
  const results: HarnessTurnResult[] = [];
  for (const step of steps) {
    const outcome = await runHermesHarnessTurn(step);
    results.push(outcome);
    if (outcome.halted) {
      break;
    }
  }
  return results;
}

async function main(): Promise<void> {
  if (!process.env.LLMFORK_API_KEY) {
    process.stdout.write(
      'Set LLMFORK_API_KEY=sk-lfrk-v1-YOUR_KEY to run DeepSeek Harness + Hermes multi-agent turns.\n',
    );
    return;
  }

  const tagPrefix = process.env.X_LLMFORK_TAG ?? 'branch:main';
  const results = await runHermesPipeline([
    {
      role: 'fast_triage',
      tag: `${tagPrefix}:triage`,
      systemPrompt: 'Classify repository diff risk in one short JSON object.',
      prompt: 'Diff modifies auth middleware header allowlist.',
    },
    {
      role: 'coder',
      tag: `${tagPrefix}:coder`,
      systemPrompt: 'Return minimal patch instructions with strict TypeScript types.',
      prompt: 'Add unit test assertion for stripped X-Provider header.',
    },
  ]);

  for (const item of results) {
    if (item.halted) {
      process.stdout.write(
        `HALTED role=${item.role} status=${item.httpStatus} code=${item.errorCode} remainingUusd=${item.keyBudgetRemainingUusd ?? 'unknown'}\n`,
      );
    } else {
      process.stdout.write(
        `OK role=${item.role} endpoint=${item.endpoint} model=${item.model} remainingUusd=${item.keyBudgetRemainingUusd ?? 'none'} cacheRatio=${item.cacheRatio ?? 'none'}\n`,
      );
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
