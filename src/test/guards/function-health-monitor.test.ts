// Guard: the edge-function monitors check health the way the functions answer it.
// 13 Nov 2026: runware-generate-image answered HEAD with 401 after the paid-call guard
// (#150) while GET /health said healthy, so the monitor was red for a healthy
// function; and every monitor skipped most days because its "deploy in progress"
// query counted any running workflow. See scripts/monitor/function-health.sh.
import { execFile } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../..");
const SCRIPT = join(ROOT, "scripts/monitor/function-health.sh");

let server: Server;
let base = "";
let deploying = 0;
const healthHits: string[] = [];

// What the story-picture function can answer, one path per case.
const REPLIES: Record<string, string> = {
  "fn-ok": JSON.stringify({ status: "healthy" }),
  "fn-asked": JSON.stringify({ success: true, status: "healthy", provider: "ok" }),
  "fn-off": JSON.stringify({ success: true, status: "healthy", provider: "off" }),
  "fn-fixed": JSON.stringify({ success: true, status: "healthy", provider: "ok", fixedScenes: "3 of 20" }),
  "fn-degraded": JSON.stringify({ status: "degraded" }),
  "fn-refused": JSON.stringify({ success: false, status: "healthy" }),
  "fn-bad-key": JSON.stringify({ success: false, status: "degraded", provider: "bad-key" }),
  "fn-no-credit": JSON.stringify({ success: false, status: "degraded", provider: "out-of-credit" }),
  "fn-empty": "",
  "fn-html": "<html>error</html>",
};

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    if (url.includes("/actions/workflows/deploy-functions.yml/runs")) {
      res.end(JSON.stringify({ total_count: deploying, workflow_runs: [] }));
      return;
    }
    healthHits.push(url);
    // Mirrors the paid-call guard: only GET is a health check, anything else is 401.
    if (req.method !== "GET") { res.statusCode = 401; res.end("{}"); return; }
    if (url === "/fn-slow/health") return; // never answers
    const reply = REPLIES[url.split("/")[1]];
    if (reply !== undefined && url.endsWith("/health")) { res.end(reply); return; }
    res.statusCode = 500;
    res.end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });

function run(args: string[], extra: Record<string, string> = {}) {
  const out = join(mkdtempSync(join(tmpdir(), "fh-")), "out");
  return new Promise<{ code: number; stdout: string; stderr: string; output: string }>((resolve) => {
    execFile("bash", [SCRIPT, ...args], {
      env: { PATH: process.env.PATH ?? "", BASE_URL: base, GITHUB_API: base, GITHUB_REPOSITORY: "o/r",
        MAX_ATTEMPTS: "2", RETRY_SLEEP: "0", GITHUB_OUTPUT: out, ...extra },
    }, (err, stdout, stderr) => {
      let output = "";
      try { output = readFileSync(out, "utf8"); } catch { /* not written */ }
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr, output });
    });
  });
}

describe("function-health.sh", () => {
  it("passes a function whose GET /health says healthy (HEAD would be 401)", async () => {
    deploying = 0;
    const r = await run(["fn-ok"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("checked 1, healthy 1");
  });

  it("passes pictures that are off on purpose and says so in words", async () => {
    deploying = 0;
    const r = await run(["fn-off"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("off on purpose");
  });

  it("reports how often the fixed scene was used without failing", async () => {
    deploying = 0;
    const r = await run(["fn-fixed"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("the fixed scene was used on 3 of 20 newest pictures");
  });

  it("fails and names the functions that are down or not healthy", async () => {
    deploying = 0;
    const r = await run(["fn-ok", "fn-down", "fn-degraded"]);
    expect(r.code).toBe(1);
    expect(r.output).toContain("failed=fn-down,fn-degraded");
  });

  it.each([
    // function, why it is red, would a new deploy help
    ["fn-refused", "function-unhealthy", true],
    ["fn-bad-key", "bad-key", false],
    ["fn-no-credit", "out-of-credit", false],
    ["fn-empty", "function-empty-body", true],
    ["fn-html", "function-bad-body", true],
    ["fn-down", "function-http-500", true],
    ["fn-slow", "function-slow", true],
  ])("%s is red and named %s", async (fn, why, redeploys) => {
    const r = await run([fn], { CURL_MAX_TIME: "1", MAX_ATTEMPTS: "1" });
    expect(r.code).toBe(1);
    expect(r.output).toContain(`reasons=${fn}:${why}\n`);
    expect(r.output).toContain(`redeploy=${redeploys ? fn : ""}\n`);
  });

  it("names a function it could not reach", async () => {
    const r = await run(["fn-ok"], { BASE_URL: "http://127.0.0.1:1", MAX_ATTEMPTS: "1" });
    expect(r.code).toBe(1);
    expect(r.output).toContain("reasons=fn-ok:function-unreachable\n");
  });

  it("with REQUIRE_PROVIDER, a copy that never asked its provider cannot pass", async () => {
    expect((await run(["fn-asked"], { REQUIRE_PROVIDER: "1" })).code).toBe(0);
    const old = await run(["fn-ok"], { REQUIRE_PROVIDER: "1", MAX_ATTEMPTS: "1" });
    expect(old.code).toBe(1);
    expect(old.output).toContain("reasons=fn-ok:provider-unchecked\n");
    expect(old.output).toContain("redeploy=fn-ok\n");
  });

  it("refuses to pass with no functions to check", async () => {
    const r = await run([]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("MONITOR_NO_FUNCTIONS");
  });

  it("skips with a named stop only when deploy-functions itself is running", async () => {
    deploying = 1;
    healthHits.length = 0;
    const r = await run(["fn-ok"]);
    deploying = 0;
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("MONITOR_STOP");
    expect(healthHits).toEqual([]);
  });
});

describe("monitor workflows", () => {
  const files = readdirSync(join(ROOT, ".github/workflows")).filter((f) => f.startsWith("monitor-"));

  it("every monitor checks at least one function through the shared script", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const text = readFileSync(join(ROOT, ".github/workflows", f), "utf8");
      expect(text, f).toMatch(/scripts\/monitor\/function-health\.sh [a-z]/);
    }
  });
});

describe("the story-picture monitor", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/monitor-runware-generate.yml"), "utf8");

  /** The `run: |` block of one named step, as the runner would get it. */
  const script = (step: string) => {
    const block = workflow.split(`- name: ${step}`)[1].split("run: |\n")[1];
    return block.split(/\n(?=\S| {1,9}\S)/)[0].replace(/^ {10}/gm, "");
  };

  it("requires Runware to have been asked, and redeploys only what a deploy can fix", () => {
    expect(workflow).toContain("REQUIRE_PROVIDER: '1'");
    expect(workflow).toContain("if: failure() && steps.health.outputs.redeploy != ''");
  });

  it("files an issue that names the reason, as valid JSON", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fh-issue-"));
    writeFileSync(join(dir, "curl"), '#!/bin/sh\ncat > "$SENT"\n');
    chmodSync(join(dir, "curl"), 0o755);
    const sent = join(dir, "sent.json");
    await new Promise<void>((resolve, reject) => {
      execFile("bash", ["-eo", "pipefail", "-c", script("Create alert issue")], {
        env: { PATH: `${dir}:${process.env.PATH ?? ""}`, SENT: sent, REASONS: "runware-generate-image:bad-key", REDEPLOY: "",
          GITHUB_SERVER_URL: "https://github.test", GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "7", GITHUB_TOKEN: "t" },
      }, (err) => (err ? reject(err) : resolve()));
    });
    const issue = JSON.parse(readFileSync(sent, "utf8"));
    expect(issue.title).toContain("runware-generate-image:bad-key");
    expect(issue.body).toContain("No redeploy: it would not fix this.");
    expect(issue.body).toContain("https://github.test/o/r/actions/runs/7");
  });
});
