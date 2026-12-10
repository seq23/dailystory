// CodeQL root 4 (10 Dec 2026): text from outside (pages, URLs, log lines, socket messages, credentials)
// is read with a real parser and compared by meaning, never by regex tag-stripping or substrings.
// Each block below is red on the code it replaced (## Mutation proof in the PR).
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pageHead } from "../../../scripts/lib/html.mjs";
import { movedPageProblems } from "../../../scripts/moved-pages.mjs";
import { gateSite, loadRules, violations } from "../../../scripts/search-loop/claims-gate.mjs";
import { collectPages, listingHtml } from "../../../scripts/search-loop/build-guides-site.mjs";
import { ownerStep } from "../../../scripts/search_intelligence/lib/gsc_client.mjs";
import { allowedHttpsUrl, isOnHost, textNamesHost } from "@/utils/hostMatch";
import { activeMarkupIn } from "@/utils/inputSanitizer";
import { EnhancedSecurityValidator } from "@/utils/securityEnhancedValidation";
import { DebugLogger } from "@/services/DebugLogger";

const root = join(__dirname, "../../..");
const rules = loadRules(JSON.parse(readFileSync(join(root, "search-loop.config.json"), "utf8")));

describe("claims gate reads the page's real text", () => {
  it("catches a banned claim that sits between two scripts closed as `</script >`", () => {
    const html = `<html><head><title>Q | Time-2-Read</title></head><body><script>a()</script ><p>Great for dyslexic readers.</p><script>b()</script></body></html>`;
    expect(violations(html, rules).map((v) => v.id)).toContain("dyslexia");
  });

  it("still ignores words that only appear inside a script", () => {
    const html = `<html><head><title>Q | Time-2-Read</title></head><body><script>"Great for dyslexic readers."</script><p>Reading at home.</p></body></html>`;
    expect(violations(html, rules)).toEqual([]);
  });
});

describe("page titles and descriptions are decoded once", () => {
  it("keeps a literal &quot; that the page escaped as &amp;quot;", () => {
    const head = pageHead(`<html><head><title>Say &amp;quot;hi&amp;quot; | Time-2-Read</title><meta name="description" content="Tom &amp;amp; Jerry"></head></html>`);
    expect(head.title).toBe("Say &quot;hi&quot; | Time-2-Read");
    expect(head.descriptions).toEqual(["Tom &amp; Jerry"]);
  });
});

describe("guides listing reads each page's <h1> as text", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it("decodes the heading once and escapes it once in the listing", () => {
    dir = mkdtempSync(join(tmpdir(), "guides-h1-"));
    const cfg = { base_url: "https://guides.example", site_name: "Time-2-Read", output: { dir: "questions", url_prefix: "/questions/" }, ledger_dir: "ledger", action: { url: "/", label: "Start" } };
    mkdirSync(join(dir, "questions/q-and-a"), { recursive: true });
    writeFileSync(join(dir, "questions/q-and-a/index.html"), "<html><body><h1>Q &amp; A <em>for</em>\n parents</h1></body></html>");
    const pages = collectPages(dir, cfg);
    expect(pages.map((p) => p.h1)).toEqual(["Q & A for parents"]);
    expect(listingHtml(cfg, pages)).toContain(">Q &amp; A for parents</a>");
  });
});

describe("links and paths are matched exactly, never through a RegExp built from text", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it("a removed page's links go from its siblings, whatever the link looks like; other links stay", () => {
    dir = mkdtempSync(join(tmpdir(), "gate-links-"));
    const cfg = JSON.parse(readFileSync(join(root, "search-loop.config.json"), "utf8"));
    writeFileSync(join(dir, "search-loop.config.json"), JSON.stringify(cfg));
    const page = (slug: string, body: string) => {
      mkdirSync(join(dir, cfg.output.dir, slug), { recursive: true });
      writeFileSync(join(dir, cfg.output.dir, slug, "index.html"), `<html><head><title>${slug} | Time-2-Read</title></head><body><main>${body}</main></body></html>`);
    };
    const bad = `${cfg.output.url_prefix}bad-one/`;
    page("good", `<ul><li class="x">\n <span>see</span> <a class="r" href='${cfg.base_url}${bad}'>Bad</a></li><li><a href="${cfg.output.url_prefix}bad-onex/">Keep</a></li></ul>`);
    page("bad-one", "<p>Reading with no screens at all.</p>");
    expect(gateSite(dir).removed.map((x: { slug: string }) => x.slug)).toEqual(["bad-one"]);
    const good = readFileSync(join(dir, cfg.output.dir, "good/index.html"), "utf8");
    expect(good).not.toContain(bad);
    expect(good).toContain(`${cfg.output.url_prefix}bad-onex/`);
  });

  it("a moved page must refresh to exactly its new path", () => {
    const html = `<meta http-equiv="refresh" content="0; url=/aXb"><link rel="canonical" href="https://time-2-read.com/a.b"`;
    expect(movedPageProblems("/old", "/a.b", html, ["/a.b"]).join(" ")).toMatch(/refresh/);
  });
});

describe("host checks compare the host, not a substring", () => {
  it("isOnHost: the host or a subdomain, never a look-alike", () => {
    expect(isOnHost("https://o1.ingest.sentry.io/api/1/envelope/", "sentry.io")).toBe(true);
    expect(isOnHost("https://sentry.io", "sentry.io")).toBe(true);
    expect(isOnHost("https://evil.example/?u=sentry.io", "sentry.io")).toBe(false);
    expect(isOnHost("https://notsentry.io/", "sentry.io")).toBe(false);
    expect(isOnHost("https://sentry.io.evil.example/", "sentry.io")).toBe(false);
    expect(isOnHost("not a url at all", "sentry.io")).toBe(false);
  });

  it("textNamesHost reads every URL or bare host in a log line", () => {
    expect(textNamesHost('POST https://o1.ingest.sentry.io/api/1/envelope/ 429 (Too Many Requests)', "sentry.io")).toBe(true);
    expect(textNamesHost('WebChannelConnection RPC "Listen" firestore.googleapis.com/google.firestore.v1.Firestore/Listen failed', "firestore.googleapis.com")).toBe(true);
    expect(textNamesHost("GET https://evil.example/?next=firestore.googleapis.com 500", "firestore.googleapis.com")).toBe(false);
    expect(textNamesHost("Story page 3 failed to load", "sentry.io")).toBe(false);
  });

  it("allowedHttpsUrl: Prompt Studio shows and downloads only https images from the image host", () => {
    const hosts = ["im.runware.ai"];
    expect(allowedHttpsUrl("https://im.runware.ai/image/ws/2/abc.webp", hosts)).toBe("https://im.runware.ai/image/ws/2/abc.webp");
    expect(allowedHttpsUrl("javascript:alert(document.cookie)", hosts)).toBeNull();
    expect(allowedHttpsUrl("http://im.runware.ai/image/a.webp", hosts)).toBeNull();
    expect(allowedHttpsUrl("https://im.runware.ai.evil.example/a.webp", hosts)).toBeNull();
    expect(allowedHttpsUrl("data:text/html,<script>alert(1)</script>", hosts)).toBeNull();
    expect(allowedHttpsUrl(null, hosts)).toBeNull();
  });

  it("Prompt Studio and the call sites use the helpers, not substrings", () => {
    const read = (f: string) => readFileSync(join(root, f), "utf8");
    expect(read("src/components/PromptStudio.tsx")).not.toMatch(/=\{?extractImageUrl\(result\)!/);
    expect(read("src/components/UnifiedDebugMonitor.tsx")).not.toMatch(/message\.includes\('(firestore\.googleapis\.com|api\.zilliqa\.com)'\)/);
    expect(read("src/utils/errorSuppressionManager.ts")).not.toMatch(/includes\('(ingest\.)?sentry\.io/);
    expect(read("e2e/support/mockSupabase.ts")).not.toMatch(/startsWith\(SUPABASE_HOST\)/);
  });
});

describe("script-capable markup is found by a real HTML parse", () => {
  it.each(["<script >alert(1)</script >", "<SCRIPT\nsrc=//x.example/a.js>", "<iframe src=//x.example>"])(
    "flags %j",
    (input) => {
      expect(activeMarkupIn(input).length).toBeGreaterThan(0);
      expect(EnhancedSecurityValidator.validateUserInput(input).errors).toContain("Potential XSS attack detected");
    },
  );

  it("does not flag plain words with a < in them", () => {
    expect(activeMarkupIn("I <3 reading and 2 < 3")).toEqual([]);
    expect(EnhancedSecurityValidator.validateUserInput("I <3 reading").errors).not.toContain("Potential XSS attack detected");
  });
});

describe("ids are never built from Math.random", () => {
  it.each([
    "src/hooks/useProductionAnalytics.ts",
    "src/services/smartElevenLabsTTS.ts",
    "src/services/SynchronizedElevenLabsTTS.ts",
    "supabase/functions/generate-adaptive-story/StaticDataCache.ts",
  ])("%s uses the platform crypto source", (file) => {
    const src = readFileSync(join(root, file), "utf8");
    expect(src).toMatch(/crypto\.(randomUUID|getRandomValues)\(/);
    expect(src).not.toMatch(/Math\.random\(/);
  });
});

describe("a debug message is never the console's format string", () => {
  afterEach(() => vi.restoreAllMocks());

  it("prints a message holding %s and %o as plain text", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const debug of [true, false]) {
      DebugLogger.setDebugMode(debug);
      DebugLogger.error("ui", "loaded 100%s of %o pages");
      const call = spy.mock.calls[spy.mock.calls.length - 1] ?? [];
      expect(String(call[0])).not.toContain("100%s");
      expect(call.slice(1).join(" ")).toContain("loaded 100%s of %o pages");
    }
    DebugLogger.setDebugMode(false);
  });
});

describe("Search Console owner step never prints the credential's address", () => {
  it("names where the address is kept, not the address", () => {
    const step = (ownerStep as (sa?: unknown) => string)({ email: "reader@project.iam.gserviceaccount.com", key: "k" });
    expect(step).not.toContain("gserviceaccount.com");
    expect(step).toMatch(/GSC_SERVICE_ACCOUNT_JSON/);
  });
});
