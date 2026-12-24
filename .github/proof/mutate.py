"""Each test file is green as built; then each fix is undone and its test must go red."""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
shard, shards = int(sys.argv[1]), int(sys.argv[2])
rows = json.loads((ROOT / ".github/proof/rows.json").read_text())
mine = rows[shard - 1 :: shards]


def vitest(test):
    run = subprocess.run(["npx", "vitest", "run", test], cwd=ROOT, capture_output=True, text=True, timeout=300)
    out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
    first = next((l.strip() for l in out.splitlines() if l.strip().startswith("×")), "")
    tally = next((l.strip() for l in out.splitlines() if l.strip().startswith("Tests ")), "")
    return run.returncode, first, tally, out


bad = 0
green = {}
for test in sorted({r[4] for r in mine}):
    code, _, tally, out = vitest(test)
    green[test] = code == 0
    print(f"BASE {'GREEN' if code == 0 else 'RED'} | {test} | {tally}", flush=True)
    if code:
        bad += 1
        print("\n".join(out.splitlines()[-30:]))

for name, file, old, new, test in mine:
    path = ROOT / file
    original = path.read_text()
    path.write_text(original.replace(old, new))
    try:
        code, first, tally, out = vitest(test)
    finally:
        path.write_text(original)
    if not green[test]:
        verdict = "NO_PROOF"
    elif code == 0:
        verdict = "GREEN"
    elif not first:
        verdict = "BROKE"
    else:
        verdict = "RED"
    bad += verdict != "RED"
    print(f"{verdict} | {name} | {tally} | {first[:150]}", flush=True)
    if verdict == "BROKE":
        print("\n".join(out.splitlines()[-20:]))

print(f"SHARD {shard}/{shards} rows {len(mine)} not proven {bad}")
sys.exit(1 if bad or not mine else 0)
