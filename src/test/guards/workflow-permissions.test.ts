// Every workflow names the least GITHUB_TOKEN permissions it needs (CodeQL
// actions/missing-workflow-permissions, root 3, 10 Dec 2026). Without a `permissions:` block a job
// gets the repository default, which can include write to code, issues and packages.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const dir = join(__dirname, "../../../.github/workflows");
const workflows = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const WRITE_ALLOWED: Record<string, string[]> = {
  // Lists in-progress deploy runs and re-dispatches a function whose warm-up failed.
  "deploy-functions.yml": ["actions"],
};

describe("workflow token permissions", () => {
  it("reads the workflows (an empty scan proves nothing)", () => {
    expect(workflows.length).toBeGreaterThanOrEqual(15);
  });

  it.each(workflows)("%s sets permissions for every job, never write-all", (file) => {
    const wf = parse(readFileSync(join(dir, file), "utf8"));
    const jobs = Object.entries(wf.jobs ?? {}) as [string, { permissions?: unknown }][];
    expect(jobs.length).toBeGreaterThan(0);
    for (const [name, job] of jobs) {
      const perms = job.permissions ?? wf.permissions;
      expect(perms, `${file} job ${name} has no permissions block`).toBeDefined();
      expect(perms).not.toBe("write-all");
    }
  });

  it.each(Object.entries(WRITE_ALLOWED))("%s writes only %j at the top level", (file, scopes) => {
    const wf = parse(readFileSync(join(dir, file), "utf8"));
    const writes = Object.entries(wf.permissions ?? {}).filter(([, v]) => v === "write").map(([k]) => k);
    expect(writes).toEqual(scopes);
  });
});
