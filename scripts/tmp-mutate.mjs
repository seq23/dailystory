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


mutate("the pictures-come-back notice is shown to this account again", "src/components/CleanStoryDisplay.tsx", " && pageImages[currentPage] !== ImageFallbackService.PICTURES_OFF_FOR_SCHOOLS", "", walk);
console.log(`MUTATION | unexpected results: ${bad}`);
process.exit(bad ? 1 : 0);
