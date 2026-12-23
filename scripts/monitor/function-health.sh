#!/usr/bin/env bash
# Daily health check for deployed edge functions, used by monitor-runware-generate.yml.
# (monitor-template-ab, monitor-template-cd and monitor-ai-visual were removed on 23 Nov 2026
# with the retired functions they watched.)
#
# Usage: scripts/monitor/function-health.sh FUNCTION [FUNCTION ...]
#
# Why it is shaped this way (13 Nov 2026):
#  - Each function answers GET /health with JSON {"status":"healthy", ...}. The
#    monitors used to probe with HEAD; since the paid-call guard (#150, 3 Nov)
#    runware-generate-image answers HEAD with 401, so the check went red while the
#    function was fine. A health check now means GET + a body that says healthy.
#  - The monitors skipped when a deploy was running, but asked
#    /actions/runs?workflow_id=..., a parameter that endpoint ignores, so ANY run in
#    progress (often the monitor itself) counted as a deploy and the check was
#    silently skipped on most days. The deploy check now asks the workflow's own
#    runs endpoint.
#
#  - HTTP 200 and "healthy" is not enough (22 Dec 2026): story pictures were refused by
#    Runware while this stayed green. The function now asks Runware and names what is
#    wrong in `provider`; a body with success:false is red whatever else it says.
#    `provider: "off"` is not a failure: the key is out on purpose, and the run says so.
#
# REQUIRE_PROVIDER=1: a healthy answer must also carry `provider`, so a deployed copy
# that never asks its provider cannot pass.
#
# Exit codes:
#   0  every function healthy, or a NAMED STOP (deploy in progress) was printed
#   1  at least one function unhealthy. To $GITHUB_OUTPUT: failed=a,b (all of them),
#      reasons=a:why,b:why, and redeploy=a (only those a new deploy could fix; a bad
#      key or an empty account is not one of them)
#   2  no functions given: checking nothing is not a pass
set -uo pipefail

BASE_URL="${BASE_URL:-https://cpzeuogomaixamrtnnmj.supabase.co/functions/v1}"
GITHUB_API="${GITHUB_API:-https://api.github.com}"
MAX_ATTEMPTS="${MAX_ATTEMPTS:-3}"
RETRY_SLEEP="${RETRY_SLEEP:-20}"

if [ "$#" -eq 0 ]; then
  echo "MONITOR_NO_FUNCTIONS: no function names given, nothing would be checked" >&2
  exit 2
fi

if [ -n "${GITHUB_REPOSITORY:-}" ]; then
  runs_json=$(curl -s --max-time 15 \
    -H "Accept: application/vnd.github+json" \
    ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} \
    "$GITHUB_API/repos/$GITHUB_REPOSITORY/actions/workflows/deploy-functions.yml/runs?status=in_progress")
  deploying=$(printf '%s' "$runs_json" | jq -r '.total_count // empty' 2>/dev/null)
  if [ -z "$deploying" ]; then
    echo "Deploy check unreadable; checking health anyway."
  elif [ "$deploying" -gt 0 ]; then
    echo "MONITOR_STOP: deploy-functions.yml has $deploying run(s) in progress; health not checked this time (the next scheduled run checks)."
    exit 0
  fi
fi

# Why one reply is not healthy, or nothing when it is.
# Args: curl exit code, HTTP code, body file.
diagnose() {
  local rc="$1" code="$2" body="$3" provider
  [ "$rc" = "28" ] && { echo function-slow; return; }
  [ "$rc" = "0" ] || { echo function-unreachable; return; }
  [ "$code" = "200" ] || { echo "function-http-$code"; return; }
  [ -s "$body" ] || { echo function-empty-body; return; }
  jq -e 'type == "object"' "$body" >/dev/null 2>&1 || { echo function-bad-body; return; }
  provider=$(jq -r '.provider // empty' "$body" | tr -cd 'a-z-')
  if [ -n "$provider" ] && [ "$provider" != "ok" ] && [ "$provider" != "off" ]; then echo "$provider"; return; fi
  jq -e '.success != false and .status == "healthy"' "$body" >/dev/null || { echo function-unhealthy; return; }
  if [ -n "${REQUIRE_PROVIDER:-}" ] && [ -z "$provider" ]; then echo provider-unchecked; fi
}

checked=0
failed=()
reasons=()
redeploy=()
for fn in "$@"; do
  checked=$((checked + 1))
  why=unchecked
  for attempt in $(seq 1 "$MAX_ATTEMPTS"); do
    body_file=$(mktemp)
    code=$(curl -s -o "$body_file" -w '%{http_code}' --max-time "${CURL_MAX_TIME:-15}" "$BASE_URL/$fn/health")
    rc=$?
    why=$(diagnose "$rc" "${code:-000}" "$body_file")
    off=$(jq -r 'select(.provider == "off") | "yes"' "$body_file" 2>/dev/null)
    fixed=$(jq -r '.fixedScenes // empty' "$body_file" 2>/dev/null | tr -cd '0-9a-z ')
    rm -f "$body_file"
    if [ -z "$why" ]; then
      if [ -n "$off" ]; then echo "  ⏸ $fn is off on purpose: no provider key, and no picture since it was switched off"
      else echo "  ✅ $fn healthy (GET /health 200)"; fi
      [ -n "$fixed" ] && echo "  $fn: the fixed scene was used on $fixed newest pictures"
      break
    fi
    echo "  ⚠️  $fn attempt $attempt/$MAX_ATTEMPTS: $why"
    [ "$attempt" -lt "$MAX_ATTEMPTS" ] && sleep "$RETRY_SLEEP"
  done
  [ -z "$why" ] && continue
  failed+=("$fn")
  reasons+=("$fn:$why")
  case "$why" in function-*|provider-unchecked) redeploy+=("$fn") ;; esac
done

list=$(IFS=,; echo "${failed[*]:-}")
why_list=$(IFS=,; echo "${reasons[*]:-}")
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  {
    echo "failed=$list"
    echo "reasons=$why_list"
    echo "redeploy=$(IFS=,; echo "${redeploy[*]:-}")"
  } >> "$GITHUB_OUTPUT"
fi
echo "MONITOR_RESULT: checked $checked, healthy $((checked - ${#failed[@]})), failed: ${why_list:-none}"
[ "${#failed[@]}" -eq 0 ]
