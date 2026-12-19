#!/usr/bin/env bash
set -euo pipefail

# Reusable git pre-commit hook for LLMFork starters & agent workspaces.
# 1. Blocks staged .env / .env.* files (excluding .env.example and *.env.example).
# 2. Scans staged added lines for sk-lfrk-v1-... keys without printing secrets.
# 3. Optional strict mode (LLMFORK_BRANCH_KEY_GUARD=1): blocks reusing the main
#    branch key on feature branches by comparing SHA-256 against
#    .git/llmfork-main-key.sha256.

repo_root="$(git rev-parse --show-toplevel)"
git_dir="$(git rev-parse --git-dir)"
git_common_dir="$(git rev-parse --git-common-dir)"

fail_count=0

# Check 1: Block staged .env / .env.* files (allow .env.example / *.env.example).
while IFS= read -r -d '' file_path; do
  base_name="$(basename "$file_path")"
  case "$base_name" in
    .env.example|*.env.example)
      continue
      ;;
    .env|.env.*)
      printf 'ERROR: Refusing to commit env file: %s\n' "$file_path" >&2
      fail_count=1
      ;;
  esac
done < <(git diff --cached --name-only -z --diff-filter=ACMR)

# Check 2: Scan added lines in staged diff for sk-lfrk-v1- secret tokens.
# Never echo matched line contents or secret values.
secret_re='sk-lfrk-v1-[A-Za-z0-9_-]{12,}'
current_file=""
while IFS= read -r line; do
  case "$line" in
    "+++ b/"*)
      current_file="${line#+++ b/}"
      ;;
    "+++ /dev/null")
      current_file=""
      ;;
    "+"*)
      if [[ -n "$current_file" ]] && [[ "$line" =~ $secret_re ]]; then
        printf 'ERROR: Detected potential LLMFork API key in staged file: %s\n' "$current_file" >&2
        printf '       Remove the secret and load LLMFORK_API_KEY from an untracked .env file.\n' >&2
        fail_count=1
      fi
      ;;
  esac
done < <(git diff --cached -U0 --diff-filter=ACMR)

# Check 3: Opt-in strict branch-key isolation (LLMFORK_BRANCH_KEY_GUARD=1).
if [[ "${LLMFORK_BRANCH_KEY_GUARD:-0}" == "1" ]]; then
  branch="$(git rev-parse --abbrev-ref HEAD)"
  if [[ "$branch" != "main" && "$branch" != "master" ]]; then
    key_value="${LLMFORK_API_KEY:-}"
    env_file="${repo_root}/.env"
    if [[ -z "$key_value" && -f "$env_file" ]]; then
      while IFS= read -r env_line || [[ -n "$env_line" ]]; do
        env_line="${env_line%$'\r'}"
        case "$env_line" in
          LLMFORK_API_KEY=*)
            raw_val="${env_line#LLMFORK_API_KEY=}"
            if [[ "$raw_val" == \"*\" && ${#raw_val} -ge 2 ]]; then
              raw_val="${raw_val:1:${#raw_val}-2}"
            elif [[ "$raw_val" == \'*\' && ${#raw_val} -ge 2 ]]; then
              raw_val="${raw_val:1:${#raw_val}-2}"
            fi
            key_value="$raw_val"
            ;;
        esac
      done < "$env_file"
    fi

    if [[ -z "$key_value" ]]; then
      printf 'ERROR: LLMFORK_BRANCH_KEY_GUARD=1 requires LLMFORK_API_KEY in env or .env on branch "%s".\n' "$branch" >&2
      printf '       Mint a branch-scoped $1/$5 Task Budget Pass in the LLMFork Console.\n' >&2
      fail_count=1
    else
      main_hash_file="${git_dir}/llmfork-main-key.sha256"
      if [[ ! -f "$main_hash_file" ]]; then
        main_hash_file="${git_common_dir}/llmfork-main-key.sha256"
      fi
      if [[ -f "$main_hash_file" ]]; then
        if command -v sha256sum >/dev/null 2>&1; then
          current_hash="$(printf '%s' "$key_value" | sha256sum | awk '{print $1}')"
        elif command -v shasum >/dev/null 2>&1; then
          current_hash="$(printf '%s' "$key_value" | shasum -a 256 | awk '{print $1}')"
        else
          printf 'ERROR: Neither sha256sum nor shasum is available for branch key hash check.\n' >&2
          exit 1
        fi
        main_hash="$(tr -d '[:space:]' < "$main_hash_file" | awk '{print $1}')"
        if [[ -n "$main_hash" && "$current_hash" == "$main_hash" ]]; then
          printf 'ERROR: Branch "%s" is reusing the main LLMFork API key.\n' "$branch" >&2
          printf '       Mint a branch-scoped $1/$5 Task Budget Pass instead of reusing the main key.\n' >&2
          fail_count=1
        fi
      fi
    fi
  fi
fi

if [[ "$fail_count" -ne 0 ]]; then
  exit 1
fi
