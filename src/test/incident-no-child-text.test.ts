// The browser's half: a form that holds a phone number, an address or a name sends the kind
// of information found and the field's name, never what was typed. All made up.
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useValidationOnSubmit } from "@/hooks/useValidationOnSubmit";
import { supabase } from "@/integrations/supabase/client";
import { DebugLogger } from "@/services/DebugLogger";
import { InputSanitizer } from "@/utils/inputSanitizer";
import { INCIDENT_FIELDS, incidentKinds } from "../../supabase/functions/_shared/incidentFields";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } }, error: null })) },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("@/hooks/useChildProfiles", () => ({
  useChildProfiles: () => ({ activeChild: { id: "child-1", display_name: "Wilhelmina" } }),
}));

const PIECES = ["555-010-4477", "Juniper", "Wilhelmina"];
const TYPED = {
  specialRequest: "I live at 48 Juniper Lane",
  hobbies: "call 555-010-4477",
  composed: "my full name is Wilhelmina Featherstone",
};

const invoke = vi.mocked(supabase.functions.invoke);

/** A failure whose message quotes the text: a message must never be passed on. */
const QUOTED = `could not handle: ${Object.values(TYPED).join("; ")}`;
/** An Error as a console shows it: JSON alone would hide its message. */
const shown = (_key: string, value: unknown) =>
  value instanceof Error ? `${value.name} ${value.message} ${value.stack}` : value;

/** Submits the form and returns every request body and every log line. */
const submit = async (form: Record<string, string>) => {
  const spies = (["log", "warn", "error"] as const).flatMap((level) => [
    vi.spyOn(DebugLogger, level),
    vi.spyOn(console, level).mockImplementation(() => {}),
  ]);
  const { result } = renderHook(() => useValidationOnSubmit());
  await act(async () => {
    await result.current.validateFormOnSubmit(form);
  });
  const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls), shown);
  spies.forEach((spy) => spy.mockRestore());
  return { calls: invoke.mock.calls as [string, { body: Record<string, unknown> }][], logged };
};

describe.each([
  ["the logger answers", async () => ({ data: { incidentId: "row-1" }, error: null })],
  ["the logger refuses", async () => ({ data: null, error: Object.assign(new Error(QUOTED), { name: "FunctionsHttpError" }) })],
  ["the logger cannot be reached", async () => { throw new TypeError(QUOTED); }],
])("what leaves the browser when %s", (_what, answer) => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockImplementation(answer as never);
  });

  it("is the kind and the field, never the text", async () => {
    const { calls, logged } = await submit(TYPED);
    const incidents = calls.filter(([name]) => name === "log-personal-info-incident");
    expect(incidents.map(([, o]) => o.body.contextField)).toEqual(["specialRequest", "hobbies", "composed"]);
    for (const [, o] of incidents) {
      expect(Object.keys(o.body).sort()).toEqual(["childProfileId", "contextField", "violationType"]);
      // Every kind sent is one the server lists, so none is turned into "not told".
      expect(incidentKinds(o.body.violationType).join(", ")).toBe(o.body.violationType);
      expect(o.body.violationType).not.toContain("personal_info");
      expect(INCIDENT_FIELDS).toContain(o.body.contextField);
    }
    const out = JSON.stringify(calls) + logged;
    for (const piece of PIECES) expect(out).not.toContain(piece);
  });
});

describe("the kinds named", () => {
  it.each([
    ["I live at 48 Juniper Lane", "address"],
    ["call 555-010-4477", "phone_number"],
    ["born on 4/5/2019", "birth_date"],
    ["mail me at a@example.test", "email"],
    ["I go to Juniper Elementary", "school"],
    ["my last name is secret", "personal_detail"],
  ])("%s is %s", (typed, kind) => {
    expect(InputSanitizer.validateChildSafeInput(typed, "general").kinds).toContain(kind);
  });
});
