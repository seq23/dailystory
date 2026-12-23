// TEMPORARY: mutation proof on a runner. Removed by the next commit.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const UNIT = "src/test/guards/schools-one-app-switch.test.tsx";
const EDGE = "src/test/edge/runware-pictures-watched.test.ts";
const SVC = "src/services/StoryImageService.ts";
const FN = "supabase/functions/runware-generate-image/index.ts";
const SVG = "public/story-picture-off.svg";

const vitest = (file) => spawnSync("npx", ["vitest", "run", file], { encoding: "utf8" });
const walk = () => {
  const run = (cmd) => spawnSync("bash", ["-c", cmd], { encoding: "utf8", maxBuffer: 1 << 26 });
  const built = run("npm run build");
  if (built.status !== 0) throw new Error("build failed: " + built.stderr.slice(-2000));
  return run(
    // Its own process group, so only the preview is stopped (pkill -f also matched this shell).
    "setsid npx vite preview --port 4173 --strictPort >/tmp/preview.log 2>&1 & P=$!; npx --yes wait-on@8.0.1 http://localhost:4173 --timeout 60000; " +
      "PLAYWRIGHT_BASE_URL=http://localhost:4173 npx playwright test e2e/school-account.spec.ts --project=chromium; S=$?; kill -- -$P; sleep 2; exit $S",
  );
};
const tally = (r) => ((r.stdout + r.stderr).replace(/\u001b\[[0-9;]*m/g, "").match(/(Tests\s+.*|\d+ failed|\d+ passed)/g) ?? []).join("; ");

let bad = 0;
const check = (label, r, wantRed) => {
  const red = r.status !== 0;
  if (red !== wantRed) bad += 1;
  console.log(`MUTATION | ${label} | ${red ? "RED" : "green"} | ${tally(r)}`);
};

check("baseline unit", vitest(UNIT), false);
check("baseline edge", vitest(EDGE), false);
check("baseline walk", walk(), false);

const mutate = (label, file, from, to, test) => {
  const before = readFileSync(file, "utf8");
  if (!before.includes(from)) throw new Error(`${label}: text not found`);
  writeFileSync(file, before.replace(from, to));
  try {
    check(label, test(), true);
  } finally {
    writeFileSync(file, before);
  }
};

const gate = "if (data?.skipped === 'school-privacy' && !data.laneUnread) {";
const gated = "if (data?.skipped === 'school-privacy' && !data.laneUnread && import.meta.env.VITE_SCHOOLS_ONE_APP === 'on') {";
mutate("stand-in waits for the switch again (unit)", SVC, gate, gated, () => vitest(UNIT));
mutate("stand-in waits for the switch again (browser, switch off)", SVC, gate, gated, walk);
mutate("unchecked account told pictures are off (unit)", SVC, gate, "if (data?.skipped === 'school-privacy') {", () => vitest(UNIT));
mutate("unchecked account told pictures are off (browser)", SVC, gate, "if (data?.skipped === 'school-privacy') {", walk);
mutate("server never says the lane was unread", FN, "...(lane === 'unknown' && { laneUnread: true })", "", () => vitest(EDGE));
mutate("server says unread for every refusal", FN, "...(lane === 'unknown' && { laneUnread: true })", "laneUnread: true", () => vitest(EDGE));
mutate("unchecked account gets pictures", FN, "if (lane !== 'family') {", "if (lane === 'school') {", () => vitest(EDGE));
mutate("stand-in drops the linked-account words", SVG, "and accounts linked to a class</text>", "</text>", () => vitest(UNIT));

console.log(`MUTATION | unexpected results: ${bad}`);
process.exit(bad ? 1 : 0);
