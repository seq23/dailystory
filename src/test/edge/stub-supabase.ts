// Stands in for https://esm.sh/@supabase/supabase-js in edge-function tests: auth, RPCs and
// table reads answer from edgeState(), and writes succeed; inserted rows are recorded in edgeState().inserts.
import { edgeState } from "./state";

type Result = { data: unknown; error: { message: string } | null };

function query(table: string) {
  const rows = () => edgeState().tables[table] ?? [];
  let single: "one" | "maybe" | null = null;
  const result = (): Result => {
    const failed = edgeState().tableErrors?.[table];
    if (failed) return { data: null, error: { message: failed } };
    return { data: single ? rows()[0] ?? null : rows(), error: null };
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const builder: any = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "then") return (ok: (r: Result) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
        if (prop === "single") return () => { single = "one"; return builder; };
        if (prop === "maybeSingle") return () => { single = "maybe"; return builder; };
        if (prop === "insert") return (row: unknown) => { (edgeState().inserts ??= []).push({ table, row }); return builder; };
        return () => builder;
      },
    },
  );
  return builder;
}

export function createClient() {
  const state = edgeState();
  return {
    auth: {
      getClaims: async (token: string) => {
        const sub = state.userIdFor(token);
        return sub ? { data: { claims: { sub } }, error: null } : { data: null, error: { message: "invalid token" } };
      },
      getUser: async (token: string) => {
        const id = state.userIdFor(token);
        return id ? { data: { user: { id, email: state.emailFor?.(token) ?? undefined, app_metadata: structuredClone(state.appMetadata ?? {}), user_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "invalid token" } };
      },
      admin: {
        updateUserById: async (_id: string, change: { app_metadata?: Record<string, unknown> }) => {
          if (state.updateUserError) return { data: null, error: { message: state.updateUserError } };
          if (change.app_metadata) state.appMetadata = structuredClone(change.app_metadata);
          return { data: {}, error: null };
        },
      },
    },
    rpc: async (name: string, args?: unknown) => {
      const set = state.rpc[name];
      const answer = typeof set === "function" ? (set as (a: unknown) => unknown)(args) : set;
      // An Error in edgeState().rpc is that RPC failing.
      return answer instanceof Error ? { data: null, error: { message: answer.message } } : { data: answer ?? null, error: null };
    },
    from: (table: string) => query(table),
    // Stored files by "bucket/path" (edgeState().storage). There is no delete on purpose.
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const bytes = state.storage?.[`${bucket}/${path}`];
          // Not a real Blob: the test window's Blob has no arrayBuffer(), which Deno's has.
          return bytes ? { data: { arrayBuffer: async () => new Uint8Array(bytes).buffer }, error: null } : { data: null, error: { message: "not found" } };
        },
        upload: async (path: string, body: ArrayBuffer) => {
          if (state.storage) state.storage[`${bucket}/${path}`] = new Uint8Array(body);
          return { data: {}, error: null };
        },
      }),
    },
    functions: { invoke: async () => ({ data: null, error: null }) },
  };
}
