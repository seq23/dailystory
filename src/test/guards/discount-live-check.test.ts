// The live discount-code check (engineering-check FAIL on #195, 28 Nov 2026; moved 4 Dec 2026).
// The Outcome of #195 and #196 reads the newest completed run of discount-live-check.yml on main, so
// this pins that the workflow exists under that file name, runs after every deploy and every day (it
// ran once while it was a job inside deploy-functions.yml: bot commits to main start no workflow),
// never runs a fork's code with secrets, and that the old job is gone from the deploy.
// It also pins the safety of the script: only TEST rows it made itself, both removed, no real code.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

type Job = { name?: string; needs?: string; if?: string; steps?: Array<{ run?: string }> };
const workflowText = readFileSync(".github/workflows/discount-live-check.yml", "utf8");
const workflow = parse(workflowText) as {
  name?: string;
  on: {
    workflow_run?: { workflows?: string[]; types?: string[]; branches?: string[] };
    schedule?: Array<{ cron?: string; timezone?: string }>;
    pull_request?: { paths?: string[] };
    workflow_dispatch?: unknown;
  };
  jobs: Record<string, Job>;
};
const deployText = readFileSync(".github/workflows/deploy-functions.yml", "utf8");
const deploy = parse(deployText) as { name?: string; jobs: Record<string, Job> };
const schedule = readFileSync("docs/SCHEDULE.md", "utf8");
const script = readFileSync("scripts/live-discount-check.sh", "utf8");
/** The script without its comments: what it runs. */
const code = script.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

describe("discount-live-check (the live TEST redemption after each deploy and every day)", () => {
  it("is its own workflow whose job runs the script with the service key masked", () => {
    expect(workflow.name).toBe("discount-live-check");
    const job = workflow.jobs["discount-live-check"];
    expect(job, "the job the Outcome reads is missing").toBeDefined();
    expect(job.name).toBe("discount-live-check");
    const run = (job.steps ?? []).map((s) => s.run ?? "").join("\n");
    expect(run).toMatch(/bash scripts\/live-discount-check\.sh/);
    expect(run).toMatch(/::add-mask::\$SERVICE_KEY/);
    expect(run.indexOf("::add-mask::$SERVICE_KEY")).toBeLessThan(run.indexOf("bash scripts/live-discount-check.sh"));
  });

  it("runs after every Edge Functions deploy on main, pass or fail, and every day", () => {
    expect(workflow.on.workflow_run?.workflows).toEqual([deploy.name]);
    expect(deploy.name).toBe("Deploy Edge Functions");
    expect(workflow.on.workflow_run?.types).toEqual(["completed"]);
    expect(workflow.on.workflow_run?.branches).toEqual(["main"]);
    // No `if:` on the job: a failed deploy is checked too.
    expect(workflow.jobs["discount-live-check"].if).toBeUndefined();
    const daily = workflow.on.schedule ?? [];
    expect(daily).toHaveLength(1);
    // Every day (day-of-month, month and weekday all "*"), on the Central clock.
    expect(daily[0].cron).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
    expect(daily[0].timezone).toBe("America/Chicago");
    expect(schedule).toContain("`discount-live-check.yml`");
    expect(schedule).toContain(`\`${daily[0].cron}\``);
    expect("workflow_dispatch" in workflow.on).toBe(true);
  });

  it("never hands secrets to a fork's code, and runs on a PR only when the check itself changes", () => {
    expect(workflowText).not.toMatch(/pull_request_target/);
    expect([...(workflow.on.pull_request?.paths ?? [])].sort()).toEqual(
      [".github/workflows/discount-live-check.yml", "scripts/live-discount-check.sh"],
    );
  });

  it("is not also a job inside the deploy (one path, not two)", () => {
    expect(Object.keys(deploy.jobs)).not.toContain("discount-live-check");
    expect(deployText).not.toMatch(/live-discount-check\.sh/);
  });

  it("calls the two rewritten functions and reads back the migration's table and the use count", () => {
    expect(script).toMatch(/APPLY_FN:-apply-discount-code/);
    expect(script).toMatch(/ACTIVATE_FN:-activate-discount-code/);
    expect(script).toMatch(/rest\/v1\/discount_code_redemptions\?user_id=eq\./);
    expect(script).toMatch(/current_uses == 1/);
    expect(script).toMatch(/INVALID_DISCOUNT_CODE/);
    expect(script).toMatch(/NO_CODE/);
    expect(code).toMatch(/OUTPUT 1 test-redemptions/);
  });

  it("touches only TEST rows it made, removes both on every exit, and never names a real code", () => {
    expect(script).toMatch(/@example\.test/);
    expect(script).toMatch(/"test_account\\":true/);
    expect(script).toMatch(/TEST: automated live check/);
    expect(script).toMatch(/\\"max_uses\\":1/);
    expect(script).toMatch(/trap cleanup EXIT/);
    expect(script).toMatch(/admin\/users\/\$uid/);
    expect(script).toMatch(/discount_codes\?id=eq\.\$code_id/);
    expect(code).not.toMatch(/SEQUOIA90|BEACON90/);
    expect(code).not.toMatch(/stripe/i);
    // Deletes only by the ids this run created, never by a pattern.
    for (const line of script.split("\n").filter((l) => /-X DELETE/.test(l))) {
      expect(line).toMatch(/\$uid|id=eq\.\$code_id/);
    }
  });
});
