import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface BudgetHeaderSnapshot {
  limitUusd: bigint | null;
  remainingUusd: bigint | null;
  cacheRatio: string | null;
  resolvedModel: string | null;
  loopSavedUusd: bigint | null;
}

const DIGITS_ONLY_RE = /^\d+$/;
const MICRO_USD_SCALE = 1_000_000n;

function parseUnsignedBigInt(raw: string | null | undefined): bigint | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!DIGITS_ONLY_RE.test(trimmed)) return null;
  return BigInt(trimmed);
}

function normalizeOptionalText(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function pow10BigInt(exp: number): bigint {
  let result = 1n;
  for (let i = 0; i < exp; i += 1) {
    result *= 10n;
  }
  return result;
}

/**
 * Formats integer microdollars ($1.00 = 1,000,000 uUSD) to a USD string using
 * exact BigInt arithmetic only.
 */
export function formatUusdToUsd(uusd: bigint, decimals = 4): string {
  const safeDecimals = decimals === 2 || decimals === 4 || decimals === 6 ? decimals : 4;
  const negative = uusd < 0n;
  const abs = negative ? -uusd : uusd;
  const scaleDiff = 6 - safeDecimals;
  const divisor = pow10BigInt(scaleDiff);
  const scaled = abs / divisor;
  const fracBase = pow10BigInt(safeDecimals);
  const whole = scaled / fracBase;
  const frac = (scaled % fracBase).toString().padStart(safeDecimals, '0');
  const sign = negative && (whole > 0n || scaled % fracBase > 0n) ? '-' : '';
  return `${sign}$${whole.toString()}.${frac}`;
}

function parseRawHttpHeaderBlock(rawText: string): Map<string, string> {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  // Prioritize the final HTTP status header block (so curl -i responses with a
  // JSON body containing ':' select headers instead of body), falling back to
  // the last block containing ':' when raw headers omit the status line.
  const httpStatusBlockRe = /^HTTP\/\d/i;
  let chosenBlock = '';
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const candidate = blocks[i] ?? '';
    if (httpStatusBlockRe.test(candidate)) {
      chosenBlock = candidate;
      break;
    }
  }
  if (chosenBlock.length === 0) {
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const candidate = blocks[i] ?? '';
      if (candidate.includes(':')) {
        chosenBlock = candidate;
        break;
      }
    }
  }
  const map = new Map<string, string>();
  for (const line of chosenBlock.split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    if (key.length > 0) {
      map.set(key, val);
    }
  }
  return map;
}

function toLowerCaseHeaderMap(
  rawHeaders: string | Record<string, string | null | undefined> | Headers,
): Map<string, string> {
  if (typeof rawHeaders === 'string') {
    return parseRawHttpHeaderBlock(rawHeaders);
  }
  const map = new Map<string, string>();
  if (typeof Headers !== 'undefined' && rawHeaders instanceof Headers) {
    rawHeaders.forEach((value, key) => {
      map.set(key.trim().toLowerCase(), value.trim());
    });
    return map;
  }
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value === 'string') {
      map.set(key.trim().toLowerCase(), value.trim());
    }
  }
  return map;
}

export function parseGatewayBudgetHeaders(
  rawHeaders: string | Record<string, string | null | undefined> | Headers,
): BudgetHeaderSnapshot {
  const headers = toLowerCaseHeaderMap(rawHeaders);
  return {
    limitUusd: parseUnsignedBigInt(headers.get('x-llmfork-key-budget-limit-uusd')),
    remainingUusd: parseUnsignedBigInt(headers.get('x-llmfork-key-budget-remaining-uusd')),
    cacheRatio: normalizeOptionalText(headers.get('x-llmfork-cache-ratio')),
    resolvedModel: normalizeOptionalText(headers.get('x-llmfork-resolved-model')),
    loopSavedUusd: parseUnsignedBigInt(headers.get('x-llmfork-loop-saved-uusd')),
  };
}

export function formatBudgetStatusBar(snapshot: BudgetHeaderSnapshot): string {
  const suffixes: string[] = [];
  if (snapshot.cacheRatio !== null) {
    suffixes.push(`cache ${snapshot.cacheRatio}`);
  }
  if (snapshot.resolvedModel !== null) {
    suffixes.push(`model ${snapshot.resolvedModel}`);
  }
  const suffixStr = suffixes.length > 0 ? ` | ${suffixes.join(' | ')}` : '';

  if (
    snapshot.limitUusd === null ||
    snapshot.limitUusd === 0n ||
    snapshot.remainingUusd === null
  ) {
    return `LLMFork uncapped${suffixStr}`;
  }

  const remainingUsd = formatUusdToUsd(snapshot.remainingUusd, 4);
  const limitUsd = formatUusdToUsd(snapshot.limitUusd, 4);

  if (snapshot.remainingUusd === 0n) {
    return `LLMFork EXHAUSTED ${remainingUsd}/${limitUsd} (HTTP 402 — extend in-place)${suffixStr}`;
  }

  let pct = (snapshot.remainingUusd * 100n) / snapshot.limitUusd;
  if (pct < 0n) pct = 0n;
  if (pct > 100n) pct = 100n;

  if (pct <= 15n) {
    return `LLMFork LOW ${remainingUsd}/${limitUsd} left (${pct.toString()}%)${suffixStr}`;
  }

  return `LLMFork ${remainingUsd}/${limitUsd} left (${pct.toString()}%)${suffixStr}`;
}

function readStdinSync(): string {
  return fs.readFileSync(0, 'utf8');
}

function main(): void {
  const args = process.argv.slice(2);
  let headersFile: string | null = null;
  let useStdin = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--stdin') {
      useStdin = true;
    } else if (arg === '--headers-file') {
      const next = args[i + 1];
      if (!next) {
        process.stderr.write('Missing path after --headers-file\n');
        process.exit(1);
      }
      headersFile = next;
      i += 1;
    }
  }

  let raw = '';
  if (headersFile !== null) {
    raw = fs.readFileSync(headersFile, 'utf8');
  } else if (useStdin) {
    raw = readStdinSync();
  } else {
    process.stderr.write(
      'Usage: budget-status-bar.ts (--headers-file <path> | --stdin)\n',
    );
    process.exit(1);
  }

  const snapshot = parseGatewayBudgetHeaders(raw);
  process.stdout.write(`${formatBudgetStatusBar(snapshot)}\n`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}

export { MICRO_USD_SCALE };
