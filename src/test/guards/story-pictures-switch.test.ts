import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The picture switch records its choice (STORY_PICTURES), which the daily check reads to tell
// "off on purpose" from a lost key. The workflow's own shell runs here against a stand-in for
// the Supabase secrets API.
const workflow = readFileSync(".github/workflows/sync-edge-secrets.yml", "utf8");
const script = (name: string) => {
  const step = workflow.split(/^ {6}- name: /m).find((s) => s.startsWith(name))!;
  return step.split(/^ {8}run: \|\n/m)[1].replace(/^ {10}/gm, "").split(/^ {6}#/m)[0];
};

const run = (step: string, STORY_PICTURES: string) => {
  const dir = mkdtempSync(join(tmpdir(), "t2r-switch-"));
  const sent = join(dir, "sent");
  writeFileSync(sent, "");
  // POST and DELETE answer with a status code; a read lists what is left on the project.
  writeFileSync(join(dir, "curl"), `#!/bin/bash
m=GET; d=
while [ $# -gt 0 ]; do case "$1" in -X) m="$2"; shift;; -d) d="$2"; shift;; esac; shift; done
if [ $m = GET ]; then echo '[{"name":"OPENROUTER_API_KEY"},{"name":"STORY_PICTURES"},{"name":"RUNWARE_API_KEY_OLD"}]' | { if grep -q '^POST' "${sent}" && grep -q '"RUNWARE_API_KEY"' "${sent}" && ! grep -q '^DELETE' "${sent}"; then jq '. + [{name:"RUNWARE_API_KEY"}]'; else cat; fi; }; exit 0; fi
printf '%s %s\\n' $m "$(tr -d '\\n ' <<<"$d")" >> "${sent}"
printf 200
`);
  chmodSync(join(dir, "curl"), 0o755);
  try {
    execFileSync("bash", ["-c", script(step)], {
      stdio: "pipe",
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        STORY_PICTURES, SUPABASE_PROJECT_ID: "p", SUPABASE_ACCESS_TOKEN: "t",
        RUNWARE_API_KEY: "made-up-key", OPENROUTER_API_KEY: "made-up-other",
      },
    });
    return readFileSync(sent, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("the story picture switch records its own choice", () => {
  it("off removes the key and records off", () => {
    const sent = run("Turn story pictures off", "off");
    expect(sent).toContain('DELETE ["RUNWARE_API_KEY"]');
    expect(sent).toContain('POST [{"name":"STORY_PICTURES","value":"off"}]');
  });

  it("on sends the key and records on in the same request", () => {
    const sent = run("Set secrets that are present", "on");
    expect(sent).toContain('{"name":"RUNWARE_API_KEY","value":"made-up-key"}');
    expect(sent).toContain('{"name":"STORY_PICTURES","value":"on"}');
  });

  it("a sync for another key changes neither", () => {
    const sent = run("Set secrets that are present", "leave");
    expect(sent).toContain("OPENROUTER_API_KEY");
    expect(sent).not.toMatch(/RUNWARE_API_KEY|STORY_PICTURES/);
  });
});
