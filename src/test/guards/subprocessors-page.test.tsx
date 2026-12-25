// /subprocessors is a privacy disclosure (risk brain R-KID-01). Reviewer, 22 Nov 2026 (#163):
// tier headings implied a complete list, no answer sat under each question and Runware's link
// went to its home page. Coordinator, same day: the page must be TRUE: every vendor our code
// sends data to is listed (Anthropic, which no code calls, is not), and the owner's notice wording
// is the same on the page, in Q103 and in the DPA template. Owner, same day: 6 of the 9 tracked
// vendors have a signed DPA and 3 are in progress; the badges show exactly what the tracker records,
// and no doc says AI vendors get no personal information (ElevenLabs gets the child's first name to
// read it aloud; names a reader types that are not on the account go to the text models as written).
// Coordinator, after the #182 review: every vendor has a badge backed by exactly one tracker row
// (the nine in the DPA matrix, the rest in its "Other vendors" table), and a "signed" badge needs
// the vendor's legal page linked in that row.
import React from "react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import Subprocessors, { tierAnswer } from "@/pages/Subprocessors";
import Privacy from "@/pages/Privacy";
import DataTransfers from "@/pages/DataTransfers";
import FERPA from "@/pages/FERPA";
import GDPR from "@/pages/GDPR";
import { DPA_LABEL, subprocessors, type DpaStatus, type Subprocessor } from "@/data/subprocessors";
import { TEXT_CHAIN } from "../../../supabase/functions/_shared/storyTextProvider";
import { VOICE_ROUTE } from "../../../supabase/functions/_shared/readAloudVoice";

const root = join(__dirname, "../../..");
afterEach(cleanup);
const page = () => render(<MemoryRouter><Subprocessors /></MemoryRouter>);
const squash = (t: string) => t.replace(/\s+/g, " ").trim();

// The owner's wording (her ruling, 22 Nov 2026): no promise to notify anyone in advance.
const NOTICE = "We update this list before a new subprocessor starts processing customer data. Schools and districts can ask us to email them when it changes.";

// Hosts in our code that receive no user data, each with the reason. Anything else found in
// code must be claimed by a card's `hosts`, or this guard fails.
const NO_USER_DATA: Record<string, string> = {
  "deno.land": "code modules the server functions import",
  "esm.sh": "code modules the server functions import",
  "cdn.jsdelivr.net": "code modules the server functions import",
  "ga.jspm.io": "code modules the server functions import",
  "unpkg.com": "code modules the server functions import",
  "schema.org": "structured-data vocabulary name, never fetched",
  "time-2-read.com": "our own site",
  "time2read.lovable.app": "our own preview site",
  "lovable.dev": "the editor's own preview window: previewAuthStorage.ts talks to it only when framed on a Lovable preview host, never on time-2-read.com (preview-auth-storage.test.ts)",
  "www.ftc.gov": "a link a parent can click in an email",
  "levels.time-2-read.com": "our own reading-practice app, a link a person can click",
  "github.com": "a link in the page head",
  "billionairehighperformancecoach.com": "a link in the page head",
  "your-domain.com": "placeholder product image URL, never fetched by a reader",
  "httpbin.org": "NetworkRetryManager's connectivity ping; nothing imports that module",
};

function codeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    const rel = relative(root, full);
    if (statSync(full).isDirectory()) return /^(src\/(test|pages|data)|node_modules)/.test(rel) ? [] : codeFiles(full);
    return /\.(ts|tsx|js)$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}
const hostsInCode = () => {
  const files = [...codeFiles(join(root, "supabase/functions")), ...codeFiles(join(root, "src")), join(root, "index.html")];
  const found = new Map<string, string>();
  const refs = new Set<string>();
  for (const f of files) {
    for (const m of readFileSync(f, "utf8").matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/@?[a-z0-9-]+)?/gi)) {
      const host = m[1].toLowerCase();
      if (!found.has(host)) found.set(host, relative(root, f));
      // A vendor reached through its SDK shows as a module path ("esm.sh/stripe").
      if (m[2] && host in NO_USER_DATA) refs.add(`${host}${m[2].toLowerCase()}`);
    }
  }
  return { found, refs: new Set([...refs, ...found.keys()]) };
};
const claims = (host: string, h: string) => host === h || host.endsWith(`.${h}`);


// VENDOR_DPA_TRACKER.md: the DPA matrix ("| **Vendor** | purpose | data | ✅ Signed | [DPA](https://…) |",
// the nine her count covers) and the "Other vendors" table ("| **Vendor** | data | <badge label> | source |").
const TRACKER = "docs/compliance/VENDOR_DPA_TRACKER.md";
type DpaRow = { name: string; dpa: DpaStatus | "other"; source: string | null; matrix: boolean };
const MATRIX_STATUS: Record<string, DpaStatus> = { "✅ Signed": "signed", "⏳ In progress": "in-progress" };
const BY_LABEL = Object.fromEntries(Object.entries(DPA_LABEL).map(([k, v]) => [v, k as DpaStatus]));
const section = (md: string, heading: string) => md.split(`\n## ${heading}\n`)[1]?.split("\n---")[0] ?? "";
const tableRows = (text: string) => [...text.matchAll(/^\| \*\*([^*]+)\*\* \|(.*)\|$/gm)].map((m) => ({ name: m[1], cells: m[2].split(" | ").map((c) => c.trim()) }));
const httpsLink = (cell = "") => cell.match(/\]\((https:\/\/[^)\s]+)\)/)?.[1] ?? null;
const trackerRows = (md: string): DpaRow[] => [
  ...tableRows(section(md, "Vendor DPA Status Matrix")).map(({ name, cells }) =>
    ({ name, dpa: MATRIX_STATUS[cells[2]] ?? ("other" as const), source: httpsLink(cells[3]), matrix: true })),
  ...tableRows(section(md, "Other vendors on /subprocessors")).map(({ name, cells }) =>
    ({ name, dpa: BY_LABEL[cells[1]] ?? ("other" as const), source: httpsLink(cells[2]), matrix: false })),
];
const SIGNED = (d: DpaRow["dpa"]) => d === "signed" || d === "signed-cloudflare";
/** Problems by name; empty = every badge on the page is what exactly one tracker row records. */
function dpaProblems(vendors: Pick<Subprocessor, "name" | "dpa">[], rows: DpaRow[]): string[] {
  if (rows.length === 0) return ["the tracker's status tables parsed to zero rows (a table moved)"];
  const problems: string[] = [];
  for (const v of vendors) {
    const mine = rows.filter((r) => r.name === v.name);
    if (mine.length === 0) { problems.push(`${v.name}: shows "${v.dpa}" but the tracker has no row`); continue; }
    if (mine.length > 1) problems.push(`${v.name}: ${mine.length} tracker rows`);
    const row = mine[0];
    if (row.dpa !== v.dpa) problems.push(`${v.name}: page "${v.dpa}", tracker "${row.dpa}"`);
    if (SIGNED(row.dpa) && !row.source) problems.push(`${v.name}: "${row.dpa}" with no https source link in the tracker`);
  }
  // The matrix keeps her nine as counted (Anthropic stays, no longer called); the other table lists only vendors on the page.
  for (const r of rows) if (!r.matrix && !vendors.some((v) => v.name === r.name)) problems.push(`${r.name}: an "Other vendors" row for a vendor not on /subprocessors`);
  return problems;
}
// Counts like "6 of 9 vendor DPAs" or "9/9 signed" anywhere in the compliance docs must match the
// tracker's nine. Only Q97 is exempt: it stays word for word (owner, 22 Nov 2026).
const COUNT_CLAIM = /\b(?:all\s+)?(\d+)\s*(?:of|\/)\s*(\d+)\b(?=[^|\n]{0,30}(?:vendor|DPA|signed))|\ball\s+(\d+)\s+vendor DPAs/gi;
function countProblems(docs: { path: string; text: string }[], signed: number, total: number): string[] {
  return docs.flatMap(({ path, text }) => [...text.matchAll(COUNT_CLAIM)]
    .filter((m) => (m[3] ? [m[3], m[3]] : [m[1], m[2]]).join("/") !== `${signed}/${total}`)
    .map((m) => `${path}: "${m[0]}" but the tracker records ${signed} of ${total}`));
}
// "AI vendors get no personal information" in any of its forms: false, since ElevenLabs receives the
// child's first name and names typed into a request that are not on the account go as written.
const NO_PII_CLAIM = /\bno PII\b|no personal(?:ly identifiable)? information|zero personal information|no direct identifiers|\bnot PII\b|PII stripp(?:ing|ed)|anonymi[sz]ed prompts|no user identifiers/i;
const complianceDocs = () => readdirSync(join(root, "docs/compliance")).filter((f) => f.endsWith(".md"))
  .map((f) => ({ path: `docs/compliance/${f}`, text: readFileSync(join(root, "docs/compliance", f), "utf8") }));

describe("/subprocessors", () => {
  it("each tier question is answered by a sentence built from the vendors shown under it", () => {
    page();
    const tiers = screen.getAllByRole("region");
    expect(tiers).toHaveLength(3);
    for (const tier of tiers) {
      const question = within(tier).getByRole("heading", { level: 2 }).textContent ?? "";
      expect(question).toMatch(/\?/);
      // No tier heading claims to be the whole set, or that a tier does nothing else.
      expect(question).not.toMatch(/\bonly\b|personal data\?/i);
      const vendors = within(tier).getAllByRole("heading", { level: 3 }).map((h) => h.textContent ?? "");
      expect(vendors.length).toBeGreaterThan(0);
      const answer = within(tier).getByTestId(/^tier-answer-/).textContent ?? "";
      // One clause per vendor shown, in order, each starting with that vendor's name.
      const clauses = answer.replace(/\.$/, "").split("; ");
      expect(clauses.map((c, i) => c.startsWith(`${vendors[i]} `))).toEqual(vendors.map(() => true));
      expect(clauses).toHaveLength(vendors.length);
    }
  });

  it("the answer follows the list: a vendor added or removed changes the sentence", () => {
    expect(tierAnswer([{ name: "A", role: "does x" }])).toBe("A does x.");
    expect(tierAnswer([{ name: "A", role: "does x" }, { name: "B", role: "does y" }])).toBe("A does x; B does y.");
    expect(tierAnswer([{ name: "A", role: "does x" }, { name: "B", role: "does y" }, { name: "C", role: "does z" }])).toBe("A does x; B does y; C does z.");
  });

  it("every vendor our code calls has a card, and every card's vendor is called by our code", () => {
    const { found, refs } = hostsInCode();
    // The scan reads real call sites (hard-fail on an empty or broken scan).
    expect(found.size).toBeGreaterThanOrEqual(15);
    expect(found.get("api.openai.com")).toMatch(/^supabase\/functions\//);
    const unclaimed = [...found].filter(([host]) =>
      !(host in NO_USER_DATA) && !subprocessors.some((sp) => sp.hosts.some((h) => claims(host, h))));
    expect(unclaimed.map(([h, f]) => `${h} (${f})`), "a host in code that no subprocessor card claims").toEqual([]);
    for (const sp of subprocessors.filter((s) => s.hosts.length)) {
      expect([...refs].some((ref) => sp.hosts.some((h) => claims(ref, h))), `${sp.name}: no code calls it`).toBe(true);
    }
    // Hosting and builds have no call site in code; nothing else may skip the check.
    expect(subprocessors.filter((s) => !s.hosts.length).map((s) => s.name).sort()).toEqual(["Cloudflare", "GitHub"]);
  });

  it("each DPA badge is what the tracker records: 6 of 9 signed, 3 in progress, the rest in their own table", () => {
    const rows = trackerRows(readFileSync(join(root, TRACKER), "utf8"));
    const matrix = rows.filter((r) => r.matrix);
    // Her ruling, 22 Nov 2026: these six signed (accepting the vendor's terms counts), these three in progress.
    expect(matrix.filter((r) => r.dpa === "signed").map((r) => r.name).sort()).toEqual(["Cloudflare", "GitHub", "OpenAI", "Resend", "Stripe", "Supabase"]);
    expect(matrix.filter((r) => r.dpa === "in-progress").map((r) => r.name).sort()).toEqual(["Anthropic", "ElevenLabs", "Runware"]);
    expect(matrix).toHaveLength(9);
    // Checked against each vendor's live legal page, 22 Nov 2026 (links in the tracker rows).
    expect(Object.fromEntries(rows.filter((r) => !r.matrix).map((r) => [r.name, r.dpa]))).toEqual({
      "Cloudflare Workers AI": "signed-cloudflare",
      ClassLink: "school-provider",
      "Free Dictionary API": "no-personal-data",
    });
    expect(dpaProblems(subprocessors, rows)).toEqual([]);
    page();
    const shown = (id: string) => screen.queryAllByTestId(id).map((b) => b.closest(".min-w-0")!.querySelector("h3")!.textContent).sort();
    expect(shown("dpa-signed")).toEqual(["Cloudflare", "GitHub", "OpenAI", "Resend", "Stripe", "Supabase"]);
    expect(shown("dpa-in-progress")).toEqual(["ElevenLabs", "Runware"]);
    expect(shown("dpa-signed-cloudflare")).toEqual(["Cloudflare Workers AI"]);
    expect(shown("dpa-school-provider")).toEqual(["ClassLink"]);
    expect(shown("dpa-no-personal-data")).toEqual(["Free Dictionary API"]);
    // Every card carries exactly one badge, with the label its status names.
    expect(screen.getAllByTestId(/^dpa-/)).toHaveLength(subprocessors.length);
    for (const v of subprocessors) expect(screen.getAllByText(DPA_LABEL[v.dpa]).length, v.name).toBeGreaterThan(0);
    expect(screen.getAllByText("DPA signed")).toHaveLength(6);
    expect(screen.getAllByText("DPA in progress")).toHaveLength(2);
  });

  it("the DPA check catches a badge the tracker does not back, and a signed row with no source", () => {
    const md = readFileSync(join(root, TRACKER), "utf8");
    const rows = trackerRows(md);
    const flip = (name: string, dpa: DpaStatus) => subprocessors.map((v) => (v.name === name ? { ...v, dpa } : v));
    expect(dpaProblems(flip("ElevenLabs", "signed"), rows)).toEqual(['ElevenLabs: page "signed", tracker "in-progress"']);
    expect(dpaProblems(flip("Runware", "signed-cloudflare"), rows)).toEqual(['Runware: page "signed-cloudflare", tracker "in-progress"']);
    // A badge with no tracker row: a vendor added to the page but not to the tracker.
    expect(dpaProblems([...subprocessors, { name: "NewVendor", dpa: "no-personal-data" }], rows)).toEqual(['NewVendor: shows "no-personal-data" but the tracker has no row']);
    // A "signed" row whose source link is gone.
    const unlinked = md.replace("[Cloudflare Customer DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) (v6.4", "Cloudflare Customer DPA (v6.4");
    expect(dpaProblems(subprocessors, trackerRows(unlinked))).toEqual(['Cloudflare Workers AI: "signed-cloudflare" with no https source link in the tracker']);
    const matrixUnlinked = md.replace("[Stripe DPA](https://stripe.com/dpa)", "Stripe DPA");
    expect(dpaProblems(subprocessors, trackerRows(matrixUnlinked))).toEqual(['Stripe: "signed" with no https source link in the tracker']);
    // The same vendor in both tables.
    expect(dpaProblems(subprocessors, [...rows, { ...rows.find((r) => r.name === "ClassLink")!, matrix: true }])).toEqual(["ClassLink: 2 tracker rows"]);
    expect(dpaProblems(subprocessors.filter((v) => v.name !== "ClassLink"), rows)).toEqual(['ClassLink: an "Other vendors" row for a vendor not on /subprocessors']);
    expect(dpaProblems(subprocessors, [])).toHaveLength(1);
    expect(trackerRows("| **Runware** | x | y | ✅ Signed | z |")).toEqual([]);
  });

  it("every DPA count in the compliance docs matches the tracker", () => {
    const rows = trackerRows(readFileSync(join(root, TRACKER), "utf8"));
    const matrix = rows.filter((r) => r.matrix);
    const withoutQ97 = (d: { path: string; text: string }) => d.path.endsWith("SECURITY_QUESTIONNAIRE_ANSWERS.md")
      ? { ...d, text: d.text.split("**Q97")[0] + "**Q98" + d.text.split("**Q97")[1].split("**Q98")[1] } : d;
    const docs = complianceDocs().map(withoutQ97);
    expect(docs.length).toBeGreaterThanOrEqual(10);
    expect(docs.find((d) => d.path.endsWith("SECURITY_QUESTIONNAIRE_ANSWERS.md"))!.text).toContain("**Q96");
    const signed = matrix.filter((r) => r.dpa === "signed").length;
    expect(countProblems(docs, signed, matrix.length)).toEqual([]);
    // It sees the counts it checks, and catches the ones that were there before 22 Nov 2026.
    expect(docs.flatMap((d) => [...d.text.matchAll(COUNT_CLAIM)]).length).toBeGreaterThanOrEqual(4);
    for (const bad of ["All 9 vendor DPAs signed or accepted", "| Vendor DPAs | ✅ Done | 9/9 signed or accepted |"]) {
      expect(countProblems([{ path: "x.md", text: bad }], signed, matrix.length), bad).toHaveLength(1);
    }
  });

  it("no compliance doc or public page says AI vendors get no personal information", () => {
    const docs = complianceDocs();
    expect(docs.length).toBeGreaterThanOrEqual(10);
    for (const { path, text } of docs) expect(text.match(NO_PII_CLAIM)?.[0], path).toBeUndefined();
    for (const [name, el] of [["/subprocessors", <Subprocessors />], ["/privacy", <Privacy />], ["/data-transfers", <DataTransfers />]] as const) {
      const { container, unmount } = render(<MemoryRouter>{el}</MemoryRouter>);
      expect(container.textContent!.match(NO_PII_CLAIM)?.[0], name).toBeUndefined();
      unmount();
    }
    for (const bad of ["Story prompts (no PII)", "AI vendors receive prompts/text with no personal information.", "receive **zero personal information**", "| No PII in prompts |", "PII stripped from AI prompts via `secure_debug_logging()`"]) {
      expect(bad, bad).toMatch(NO_PII_CLAIM);
    }
  });

  it("the privacy policy, the transfers page and Q96 name every subprocessor from the one list", () => {
    const q96 = readFileSync(join(root, "docs/compliance/SECURITY_QUESTIONNAIRE_ANSWERS.md"), "utf8").split("**Q96")[1].split("**Q97")[0];
    for (const [name, el] of [["/privacy", <Privacy />], ["/data-transfers", <DataTransfers />]] as const) {
      const { container, unmount } = render(<MemoryRouter>{el}</MemoryRouter>);
      for (const v of subprocessors) expect(container.textContent, `${name} names ${v.name}`).toContain(v.name);
      expect(container.textContent, `${name} names no vendor we do not use`).not.toMatch(/Anthropic|OpenRouter|Lovable/);
      const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      for (const v of subprocessors) {
        // The vendor's own status, before the next vendor's name.
        expect(container.textContent, `${name}: ${v.name}`).toMatch(new RegExp(`${esc(v.name)}[^]{0,400}?${esc(DPA_LABEL[v.dpa])}`));
      }
      unmount();
    }
    for (const v of subprocessors) expect(q96, `Q96 names ${v.name}`).toContain(v.name);
  });

  it("the owner's notice wording is the same on the page, in Q103 and in the DPA template", () => {
    page();
    const body = squash(document.body.textContent ?? "");
    const q103 = squash(readFileSync(join(root, "docs/compliance/SECURITY_QUESTIONNAIRE_ANSWERS.md"), "utf8").split("**Q103")[1].split("**Q104")[0]);
    const dpa = squash(readFileSync(join(root, "docs/compliance/DPA_TEMPLATE.md"), "utf8").split("## 5. Subprocessors")[1].split("## 6.")[0]);
    for (const [where, text] of [["page", body], ["Q103", q103], ["DPA template", dpa]]) {
      expect(text, where).toContain(NOTICE);
      expect(text, where).not.toMatch(/notify (affected|controller|customers)/i);
    }
  });

  it("every privacy link goes to a policy page, not a home page", () => {
    page();
    const links = screen.getAllByRole("link", { name: /Privacy Policy →/ }).map((a) => new URL(a.getAttribute("href")!));
    expect(links.length).toBe(subprocessors.filter((s) => s.privacyUrl).length);
    expect(links.length).toBeGreaterThanOrEqual(10); // 12 until OpenRouter (5 Dec 2026) and Lovable (23 Dec 2026) left the list
    for (const u of links) expect(u.pathname, u.href).not.toMatch(/^\/?$/);
    expect(links.map((u) => u.href)).toContain("https://runware.ai/privacy");
    expect(screen.getAllByText("Publishes no privacy policy")).toHaveLength(subprocessors.filter((s) => !s.privacyUrl).length);
    // The OpenAI retention claim links its source rather than printing a bare URL that breaks the phone layout.
    expect(screen.getByRole("link", { name: "OpenAI API data controls →" }).getAttribute("href")).toBe("https://developers.openai.com/api/docs/guides/your-data");
    // Workers AI's "does not train on or keep the text" links Cloudflare's own statement.
    expect(screen.getByRole("link", { name: "Cloudflare Workers AI data usage →" }).getAttribute("href")).toBe("https://developers.cloudflare.com/workers-ai/platform/data-usage/");
  });

  // Her ruling 5 Dec 2026: Workers AI, then OpenAI's paid API only when Workers AI fails, then
  // Backup Mode (supabase/functions/_shared/storyTextProvider.ts TEXT_CHAIN). The page and every
  // compliance doc say exactly that, and no one says OpenAI gets only voice clips.
  it("the page and the docs state the text order the code enforces, and OpenAI's real retention", () => {
    expect(TEXT_CHAIN).toEqual(["workers-ai", "openai"]);
    const wai = subprocessors.find((v) => v.name === "Cloudflare Workers AI")!;
    const oa = subprocessors.find((v) => v.name === "OpenAI")!;
    expect(wai.dataProcessed).toMatch(/When Workers AI fails or gives an unusable answer, the same request goes to OpenAI/);
    expect(oa.role).toMatch(/only when Cloudflare Workers AI fails or gives an unusable answer/);
    expect(oa.dataProcessed).toMatch(/does not use API data to train/);
    expect(oa.dataProcessed).toMatch(/up to 30 days/);
    expect(oa.dataProcessed).toMatch(/Admin pictures: a fixed picture description, with no reader’s data/);
    // One line per use, voice last (a parent reads it at 320 px).
    expect(oa.dataProcessed.split("\n").map((l) => l.split(":")[0].trim())).toEqual(["Backup text, only when Workers AI fails or gives an unusable answer", "Admin pictures", "Voice clips"]);
    // Since 24 Dec 2026 OpenAI hears no clip: the voice line says so and says until when it did.
    expect(oa.dataProcessed.split("\n")[2]).toBe("Voice clips: none since December 24, 2026. Until that day, home accounts’ clips were sent here to be turned into text");
    expect(`${oa.role} ${oa.purpose}`).not.toMatch(/voice|clip|speech/i);
    const STALE = /OpenAI (now )?receives only voice clips|written only by\s+Cloudflare Workers AI|no other AI model is tried|Workers AI only|only Workers AI|goes only to (Cloudflare )?Workers AI|Workers AI is unavailable|providers that do not (keep|retain)|no-retention routes only|names are masked before any AI request/i;
    for (const { path, text } of complianceDocs()) expect(text.match(STALE)?.[0], path).toBeUndefined();
    // docs/sales too: what we tell a school must match (review of #198, 5 Dec 2026).
    const sales = readdirSync(join(root, "docs/sales")).filter((f) => f.endsWith(".md")).map((f) => `docs/sales/${f}`);
    expect(sales.length).toBeGreaterThanOrEqual(10);
    for (const f of ["README.md", "docs/privacy/data-inventory.md", "docs/privacy/coppa-ferpa-readiness.md", ...sales]) {
      expect(readFileSync(join(root, f), "utf8").match(STALE)?.[0], f).toBeUndefined();
    }
    const { container } = page();
    expect(container.textContent!.match(STALE)?.[0]).toBeUndefined();
    expect(screen.getByTestId("earlier-change").textContent).toMatch(/only when Workers AI fails or gives an unusable answer does OpenAI’s paid API write them/);
  });

  // 23 Dec 2026: the picture scene step runs on Workers AI and on nothing else
  // (imagePrompt.ts, storyTextProvider.ts `only`). Wherever we say who gets story text, we say that.
  it("the page, the questionnaire and the sales sheet say who describes a picture, and that OpenAI does not", () => {
    const q = readFileSync(join(root, "docs/compliance/SECURITY_QUESTIONNAIRE_ANSWERS.md"), "utf8");
    const wai = subprocessors.find((v) => v.name === "Cloudflare Workers AI")!;
    for (const [where, text] of [
      ["page", wai.dataProcessed],
      ["Q15", q.split("**Q15")[1].split("**Q16")[0]],
      ["Q27", q.split("**Q27:")[1].split("**Q28:")[0]],
      ["Q99", q.split("**Q99:")[1].split("**Q100:")[0]],
      ["sales", readFileSync(join(root, "docs/sales/capabilities.md"), "utf8")],
    ]) {
      expect(text, where).toMatch(/describe a story picture \(never on school accounts\), Workers AI receives the story page.s text/);
      expect(text, where).toMatch(/other names on the page are sent as written; if it fails, no picture is made and that text is not sent to OpenAI/);
    }
    page();
    expect(screen.getByTestId("previous-change").textContent).toMatch(/Lovable AI Gateway removed/);
  });

  // Her pick, 5 Dec 2026 ("Cora works"): schools are read aloud by Cloudflare Workers AI. Since
  // 23 Dec 2026 home accounts are too, and no reader feature calls ElevenLabs
  // (supabase/functions/_shared/readAloudVoice.ts VOICE_ROUTE). Any line in the page data, the
  // compliance, sales or privacy docs or the README that has ElevenLabs reading aloud must say it
  // no longer does, or is about the time before.
  it("the page and the docs say who reads aloud, as the code routes it", () => {
    expect(VOICE_ROUTE).toEqual({ school: "workers-ai", family: "workers-ai" });
    const wai = subprocessors.find((v) => v.name === "Cloudflare Workers AI")!;
    const el = subprocessors.find((v) => v.name === "ElevenLabs")!;
    expect(wai.role).toMatch(/reads stories and tapped words aloud/);
    // Reading aloud and hearing a clip are both for every account.
    expect(wai.role).toMatch(/reads stories and tapped words aloud, and turns voice clips into text$/);
    expect(wai.role).not.toMatch(/linked|school|home/);
    expect(wai.dataProcessed).toMatch(/Voice clips from every account \(home accounts since December 24, 2026\) are turned into text here/);
    expect(wai.dataProcessed).toMatch(/Time-2-Read does not store the clip; if it cannot be turned into text, the child is asked to try again and the clip is not sent to OpenAI or any other provider/);
    expect(wai.dataProcessed).toMatch(/It also reads aloud: the finished story, including the reader’s first name when the story uses it/);
    expect(wai.dataProcessed).toMatch(/if it fails, the device’s own voice reads instead, never ElevenLabs/);
    expect(el.role).toMatch(/no longer receives anything from readers/);
    expect(el.dataProcessed).toMatch(/^Nothing new from any reader/);
    // What it was sent before stays on the page: it still holds it.
    expect(el.dataProcessed).toMatch(/for home accounts \(until December 23, 2026\) and for linked and school accounts \(until December 5, 2026\), story text \(including the child’s first name/);
    expect(el.dataProcessed).toMatch(/signed-in accounts that used voice mode \(until December 23, 2026\), what the reader said/);
    expect(el.dataProcessed).toMatch(/Anthropic’s Claude through ElevenLabs, with backups from Google, Anthropic or OpenAI/);
    // 23 Dec 2026: the conversation text is deleted after 30 days; the record of the call is not.
    expect(el.dataProcessed).toMatch(/deletes the text of those voice conversations after 30 days\. A record that each call happened stays, and deleting an account does not remove it\. A parent or school can ask us to delete those call records, and any story text sent until December 23, 2026 that we can trace to the child, by writing to privacy@time-2-read\.com$/);
    const READS_ALOUD = /aloud|text-to-speech|\bTTS\b|narrat|story text|tapped words|words a reader taps/i;
    const QUALIFIED = /until December (5|23), 2026|moved from ElevenLabs|instead of ElevenLabs|from ElevenLabs to|never ElevenLabs|never called to read aloud|no longer/i;
    const sales = readdirSync(join(root, "docs/sales")).filter((f) => f.endsWith(".md")).map((f) => `docs/sales/${f}`);
    const files = [...complianceDocs().map((d) => d.path), ...sales, "README.md", "docs/privacy/data-inventory.md", "docs/privacy/coppa-ferpa-readiness.md", "src/data/subprocessors.ts"];
    const stale: string[] = [];
    for (const f of files) {
      for (const [i, line] of readFileSync(join(root, f), "utf8").split("\n").entries()) {
        // Sentence by sentence (a table row's cells stay together), so one paragraph's other
        // sentences neither hide nor raise a stale one.
        for (const part of line.split(/(?<=[.;])\s+/)) {
          if (/ElevenLabs/.test(part) && READS_ALOUD.test(part) && !QUALIFIED.test(part)) stale.push(`${f}:${i + 1} ${part.slice(0, 80)}`);
        }
      }
    }
    expect(stale).toEqual([]);
    // Home accounts and voice mode reached ElevenLabs until 23 Dec, linked and school read-aloud
    // until 5 Dec: no paper may date it all "before December 2026", and each vendor table says it in the page’s words.
    expect(files.filter((f) => /before December 2026/.test(readFileSync(join(root, f), "utf8")))).toEqual([]);
    expect(files.filter((f) => /no end date/i.test(readFileSync(join(root, f), "utf8")))).toEqual([]);
    for (const name of ["CUSTOMER_TRUST_PACKAGE", "ENTERPRISE_COMPLIANCE_CHECKLIST", "SECURITY_OVERVIEW", "VENDOR_DPA_TRACKER"]) {
      expect(readFileSync(join(root, `docs/compliance/${name}.md`), "utf8"), name).toContain(el.dataProcessed);
    }
    page();
    expect(screen.getByText(/^Last updated:/).textContent).toBe("Last updated: December 25, 2026");
    expect(screen.getByTestId("latest-change").textContent).toMatch(/December 24, 2026: Voice clips from home accounts are now turned into text by Cloudflare Workers AI.*no longer sent to OpenAI/);
    expect(readFileSync(join(root, "src/pages/Privacy.tsx"), "utf8")).toMatch(/Until December 24, 2026, clips from home accounts/);
    expect(screen.getByTestId("earlier-change").textContent).toMatch(/Reading aloud for linked and school accounts moved from ElevenLabs to Cloudflare Workers AI/);
    expect(screen.getByTestId("previous-change").textContent).toMatch(/Reading aloud for home accounts also moved from ElevenLabs to Cloudflare Workers AI, and the talking voice helper was switched off/);
  });
});

// 25 Dec 2026: deleting an account never reaches ElevenLabs, so every paper that answers
// "how do I delete it" gives the same answer, and there are written steps behind it.
describe("delete on request: what ElevenLabs may still hold", () => {
  const ASK = "Account deletion does not reach what ElevenLabs may still hold from when it was used (until December 23, 2026): voice-mode call records, and story text we can trace to the child, are deleted on written request to privacy@time-2-read.com.";
  const read = (f: string) => readFileSync(join(root, f), "utf8");

  it.each([
    ["docs/compliance/SECURITY_QUESTIONNAIRE_ANSWERS.md", "**Q25:"],
    ["docs/compliance/SECURITY_QUESTIONNAIRE_ANSWERS.md", "**Q118:"],
    ["docs/compliance/CUSTOMER_TRUST_PACKAGE.md", "**Q: How do you handle deletion requests?**"],
    ["docs/compliance/ENTERPRISE_COMPLIANCE_CHECKLIST.md", "### \"How do you handle deletion requests?\""],
    ["docs/compliance/DPA_TEMPLATE.md", "**Deletion requests** (GDPR Article 17)"],
    ["docs/compliance/GDPR_RECORDS_OF_PROCESSING.md", "| **Retention Period** | Time-2-Read stores no voice clips"],
    ["docs/sales/privacy-security.md", "## Controls supported by source"],
    ["docs/sales/faq.md", "## Can we export, correct or delete student records?"],
  ])("%s answers it under %s", (file, heading) => {
    const text = read(file);
    const at = text.indexOf(heading);
    expect(at, heading).toBeGreaterThan(-1);
    // The answer ends at the next question, table row or section.
    const answer = text.slice(at + heading.length).split(/\n(?=\*\*Q|##|\| \*\*)/)[0];
    // Buyer documents in docs/sales carry no email address; they point at the privacy page.
    expect(answer).toContain(file.startsWith("docs/sales/")
      ? ASK.replace("privacy@time-2-read.com", "the privacy address published at time-2-read.com/privacy")
      : ASK);
  });

  it("the subprocessors entry says how to have it deleted", () => {
    expect(subprocessors.find((v) => v.name === "ElevenLabs")!.dataProcessed)
      .toMatch(/does not remove it\. A parent or school can ask us to delete those call records, and any story text sent until December 23, 2026 that we can trace to the child, by writing to privacy@time-2-read\.com$/);
  });

  it.each([
    ["FERPA", FERPA],
    ["GDPR", GDPR],
  ])("the %s page does not leave account deletion as the whole answer", (_name, Page) => {
    render(<MemoryRouter><Page /></MemoryRouter>);
    expect(squash(document.body.textContent ?? "")).toMatch(/earlier voice service may still hold[^.]*privacy@time-2-read\.com/);
    expect(screen.getByText(/^Last updated:/).textContent).toBe("Last updated: December 25, 2026");
  });

  it("the privacy page tells a parent what is still held and how to have it deleted", () => {
    render(<MemoryRouter><Privacy /></MemoryRouter>);
    const items = screen.getAllByRole("listitem").map((li) => squash(li.textContent ?? ""));
    const held = items.find((t) => t.startsWith("ElevenLabs (voice service used until December 23, 2026)"));
    expect(held).toMatch(/text of past voice-mode conversations after 30 days, and a record that each call happened stays/);
    expect(held).toMatch(/may also still hold story text it was sent to read aloud \(with your child’s first name when the story used it\) and words a reader tapped/);
    expect(held).toMatch(/Deleting your account does not reach these\. To have the call records, and any story text we can trace to your child, deleted, write to privacy@time-2-read\.com/);
    expect(items.find((t) => t.startsWith("Erasure (Art. 17)"))).toMatch(/ElevenLabs.*Data Retention/);
    expect(screen.getByText(/^Last updated:/).textContent).toBe("Last updated: December 25, 2026");
  });

  it("the written steps delete both kinds of record", () => {
    const steps = read("docs/privacy/delete-on-request.md");
    expect(steps).toContain("DELETE /v1/convai/conversations/{conversation_id}");
    expect(steps).toContain("DELETE /v1/history/{history_item_id}");
    expect(steps).toContain("GET /v1/history?search=");
  });
});
