#!/usr/bin/env bash
# TEMPORARY: the phone walk, then the same walk with the screen's line removed (must fail).
set -uo pipefail
walk() {
  npm run build > /tmp/build.log 2>&1 || { tail -30 /tmp/build.log; return 2; }
  npx vite preview --port 4173 --strictPort > /tmp/preview.log 2>&1 &
  local server=$!
  npx --yes wait-on@8.0.1 http://localhost:4173 --timeout 60000
  PLAYWRIGHT_BASE_URL=http://localhost:4173 npx playwright test e2e/read-aloud-phone.spec.ts --project=chromium --retries=0 --reporter=list "$@"
  local code=$?
  pkill -f "vite preview" || true
  kill "$server" 2>/dev/null || true
  sleep 2
  return $code
}

walk
good=$?
echo "WALK | with the fix | exit $good"
rm -rf /tmp/shots && cp -R test-results /tmp/shots

python3 - <<'PY'
p = 'src/components/ReadAloudCoach.tsx'
s = open(p, encoding='utf-8').read()
line = 'if (body?.code === HEARING_UNAVAILABLE_CODE) return { kind: "hearing", count: null };'
assert s.count(line) == 1
open(p, 'w', encoding='utf-8').write(s.replace(line, ''))
PY
walk -g "cannot hear"
bad=$?
echo "WALK | without the screen line | exit $bad"
git checkout -q src/components/ReadAloudCoach.tsx
[ "$good" -eq 0 ] && [ "$bad" -eq 1 ]
