// The deploy smoke (.github/workflows/deploy-functions.yml) proves each payment function booted by an
// anonymous call reaching its real auth check, read as "Authentication error" in the reply. Since #205
// (one error helper) only a PublicError's text reaches the caller, so the auth refusals must be
// PublicErrors that say "Authentication error", or every deploy reads a healthy function as crashed
// (10 Dec 2026: three red deploys of create-checkout and customer-portal). The detail never leaks.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FUNCTIONS = ["create-checkout", "customer-portal"];

describe("payment functions answer an anonymous call with a public auth refusal", () => {
  for (const fn of FUNCTIONS) {
    const src = readFileSync(`supabase/functions/${fn}/index.ts`, "utf8");
    it(`${fn}: a missing Authorization header is a PublicError saying Authentication error`, () => {
      expect(src).toMatch(/if \(!authHeader\) throw new PublicError\("Authentication error[^"]*"\)/);
    });
    it(`${fn}: a failed token check is a PublicError and never echoes the auth library's message`, () => {
      expect(src).toMatch(/if \(userError\) throw new PublicError\("Authentication error[^"]*"\)/);
      expect(src).not.toMatch(/userError\.message/);
    });
  }
});
