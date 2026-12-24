// Stands in for https://esm.sh/@supabase/supabase-js in edge-function tests: auth, RPCs and
// table reads answer from edgeState(), and writes succeed; inserted rows are recorded in edgeState().inserts.
import { edgeState } from "./state";

type Result = { data: unknown; error: { message: string } | null };

function query(table: string) {
  const rows = () => edgeState().tables[table] ?? [];
  let single: "one" | "maybe" | null = null;
  // eq/neq narrow what a read answers. A seeded row without the column is not narrowed by it.
  const where: Array<(row: Record<string, unknown>) => boolean> = [];
  let write: NonNullable<ReturnType<typeof edgeState>["writes"]>[number] | null = null;
  const result = (): Result => {
    const failed = edgeState().tableErrors?.[table];
    if (failed) return { data: null, error: { message: failed } };
    const matching = rows().filter((row) => where.every((keep) => keep(row)));
    return { data: single ? matching[0] ?? null : matching, error: null };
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
        if (prop === "delete" || prop === "update") return () => { write = { table, op: prop, filters: [] }; (edgeState().writes ??= []).push(write); return builder; };
        if (prop === "eq") return (column: string, value: unknown) => { write?.filters.push([column, value]); where.push((r) => !(column in r) || r[column] === value); return builder; };
        if (prop === "neq") return (column: string, value: unknown) => { where.push((r) => !(column in r) || r[column] !== value); return builder; };
        return () => builder;
      },
    },
  );
  return builder;
}

function fails(kind: "list" | "remove" | "upload" | "sign") {
  const left = edgeState().storageErrors;
  if (!left?.[kind]) return false;
  left[kind]!--;
  return true;
}

export function createClient(_url?: string, _key?: string, options?: { global?: { headers?: Record<string, string> } }) {
  const state = edgeState();
  // The real client answers getUser() with no argument for the sign-in it was built with.
  const signedIn = options?.global?.headers?.Authorization?.replace(/^Bearer /, "");
  return {
    auth: {
      getClaims: async (token: string) => {
        const sub = state.userIdFor(token);
        return sub ? { data: { claims: { sub } }, error: null } : { data: null, error: { message: "invalid token" } };
      },
      getUser: async (passed?: string) => {
        if (passed === undefined && state.headerOnlyLookupFails) return { data: { user: null }, error: { message: "Auth session missing!" } };
        const token = passed ?? signedIn ?? "";
        const id = state.userIdFor(token);
        return id ? { data: { user: { id, email: state.emailFor?.(token) ?? undefined, email_confirmed_at: state.emailConfirmedAt, app_metadata: structuredClone(state.appMetadata ?? {}), user_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "invalid token" } };
      },
      admin: {
        getUserById: async (id: string) => {
          if (state.getUserError) return { data: { user: null }, error: { message: state.getUserError, status: 500 } };
          if (state.deletedUsers?.includes(id)) return { data: { user: null }, error: { message: "User not found", status: 404 } };
          return { data: { user: { id } }, error: null };
        },
        deleteUser: async (id: string) => {
          if (state.deleteUserError) return { data: null, error: { message: state.deleteUserError } };
          (state.deletedUsers ??= []).push(id);
          return { data: {}, error: null };
        },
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
    // Stored files by "bucket/path" (edgeState().storage).
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const bytes = state.storage?.[`${bucket}/${path}`];
          // Not a real Blob: the test window's Blob has no arrayBuffer(), which Deno's has.
          return bytes ? { data: { arrayBuffer: async () => new Uint8Array(bytes).buffer }, error: null } : { data: null, error: { message: "not found" } };
        },
        // One level, like the real API: files carry an id, folders have none.
        list: async (folder: string, options?: { limit?: number; offset?: number }) => {
          if (fails("list")) return { data: null, error: { message: "list unavailable" } };
          const prefix = `${bucket}/${folder}/`;
          const found = new Map<string, { name: string; id: string | null; metadata: { size: number } | null }>();
          for (const [key, bytes] of Object.entries(state.storage ?? {})) {
            if (!key.startsWith(prefix)) continue;
            const [name, ...deeper] = key.slice(prefix.length).split("/");
            found.set(name, deeper.length ? { name, id: null, metadata: null } : { name, id: key, metadata: { size: bytes.length } });
          }
          const all = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
          const from = options?.offset ?? 0;
          return { data: all.slice(from, from + (options?.limit ?? 100)), error: null };
        },
        createSignedUrls: async (paths: string[]) => {
          if (fails("sign")) return { data: null, error: { message: "sign unavailable" } };
          return { data: paths.map((path) => ({ path, signedUrl: `https://storage.test/sign/${bucket}/${path}?token=t` })), error: null };
        },
        remove: async (paths: string[]) => {
          state.onRemove?.(paths);
          if (fails("remove")) return { data: null, error: { message: "remove unavailable" } };
          if (paths.length > 1000) return { data: null, error: { message: "too many paths" } };
          if (state.removeIsIgnored) return { data: [], error: null };
          const gone = paths.filter((path) => state.storage?.[`${bucket}/${path}`]);
          for (const path of gone) delete state.storage![`${bucket}/${path}`];
          return { data: gone.map((name) => ({ name })), error: null };
        },
        upload: async (path: string, body: ArrayBuffer) => {
          if (fails("upload")) return { data: null, error: { message: "upload unavailable" } };
          if (state.storage) state.storage[`${bucket}/${path}`] = new Uint8Array(body);
          return { data: {}, error: null };
        },
      }),
    },
    functions: { invoke: async () => ({ data: null, error: null }) },
  };
}
