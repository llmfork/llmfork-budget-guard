#!/usr/bin/env bash
(return 0 2>/dev/null) && _is_sourced=1 || _is_sourced=0

if [ "$_is_sourced" -eq 0 ]; then
  set -euo pipefail
fi

_skip_preflight=0
for _arg in "$@"; do
  if [ "$_arg" = "--skip-preflight" ]; then
    _skip_preflight=1
  fi
done
unset _arg

if [ -z "${LLMFORK_API_KEY:-}" ]; then
  printf '%s\n' 'LLMFORK_API_KEY must be set (e.g. sk-lfrk-v1-YOUR_KEY)' >&2
  unset _skip_preflight
  if [ "$_is_sourced" -eq 1 ]; then
    unset _is_sourced
    return 1
  fi
  unset _is_sourced
  exit 1
fi

LLMFORK_BASE_URL="${LLMFORK_BASE_URL:-https://api.llmfork.com/v1}"
LLMFORK_BASE_URL="${LLMFORK_BASE_URL%/}"
X_LLMFORK_TAG="branch:$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)"

export LLMFORK_BASE_URL
export X_LLMFORK_TAG

if [ "$_skip_preflight" -eq 0 ]; then
  if ! command -v curl >/dev/null 2>&1; then
    printf '%s\n' 'curl is required for llmfork/ping preflight' >&2
    unset _skip_preflight
    if [ "$_is_sourced" -eq 1 ]; then
      unset _is_sourced
      return 1
    fi
    unset _is_sourced
    exit 1
  fi

  if ! curl -fsS "${LLMFORK_BASE_URL}/chat/completions" \
    -H "Authorization: Bearer ${LLMFORK_API_KEY}" \
    -H "Content-Type: application/json" \
    -H "X-LLMFork-Tag: ${X_LLMFORK_TAG}" \
    -d '{"model":"llmfork/ping","stream":false,"messages":[{"role":"user","content":"ping"}]}' >/dev/null; then
    printf 'llmfork/ping preflight failed against %s\n' "${LLMFORK_BASE_URL}" >&2
    unset _skip_preflight
    if [ "$_is_sourced" -eq 1 ]; then
      unset _is_sourced
      return 1
    fi
    unset _is_sourced
    exit 1
  fi

  printf 'LLMFork preflight OK (tag=%s, base=%s)\n' "${X_LLMFORK_TAG}" "${LLMFORK_BASE_URL}"
fi

unset _skip_preflight _is_sourced
