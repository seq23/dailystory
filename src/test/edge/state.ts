// Shared state between the edge-function stubs and the tests (src/test/edge/harness.ts).
export interface EdgeState {
  handler: ((req: Request) => Response | Promise<Response>) | null;
  env: Record<string, string>;
  /** Rows a table query answers with, by table name. */
  tables: Record<string, Array<Record<string, unknown>>>;
  /** Every row a function inserted, by table, in order (reset by runFunction). */
  inserts?: Array<{ table: string; row: unknown }>;
  /** Stored files by "bucket/path". */
  storage?: Record<string, Uint8Array>;
  /** How many more calls of each storage kind fail (Infinity = every one). */
  storageErrors?: { list?: number; remove?: number; upload?: number; sign?: number };
  /** Makes remove answer without an error while removing nothing. */
  removeIsIgnored?: boolean;
  /** Runs on each remove call, before it: stands in for another request writing meanwhile. */
  onRemove?: (paths: string[]) => void;
  /** Every delete and update a function made, with its filters (reset by runFunction). */
  writes?: Array<{ table: string; op: "delete" | "update"; filters: Array<[string, unknown]> }>;
  /** Account ids that no longer exist, and the ones deleteUser was called with. */
  deletedUsers?: string[];
  /** Set to make admin.getUserById / admin.deleteUser fail. */
  getUserError?: string;
  /** As supabase-js 2.39.3 deployed: with no stored session, getUser() with no token is refused. */
  headerOnlyLookupFails?: boolean;
  deleteUserError?: string;
  /** The signed-in account's app_metadata; admin.updateUserById writes it. */
  appMetadata?: Record<string, unknown>;
  /** Set to make admin.updateUserById fail. */
  updateUserError?: string;
  /** Tables whose reads fail, with the message. */
  tableErrors?: Record<string, string>;
  /** What each RPC answers (a function is called with the RPC's arguments). */
  rpc: Record<string, unknown>;
  /** The user id a token belongs to (null = not a user). */
  userIdFor: (token: string) => string | null;
  /** The email on the account a token belongs to (supabase-js stub auth.getUser). */
  emailFor?: (token: string) => string | null;
  /** When that account confirmed its email (auth.getUser); unset = not confirmed. */
  emailConfirmedAt?: string;
  /** What the Stripe SDK stub (./stub-stripe.ts) holds, and every call made to it. */
  stripe?: StripeFake;
}
export interface StripeFake {
  customers: Array<{ id: string; email: string; deleted?: boolean }>;
  /** Subscriptions by customer, with the metadata create-checkout writes. */
  subscriptions: Array<{ id: string; customer: string; status: string; metadata: Record<string, string>; comment?: string }>;
  /** Checkout sessions. */
  sessions?: Array<{ id: string; status: "open" | "complete" | "expired"; metadata: Record<string, string>; subscription?: string }>;
  /** Customers Stripe has no such record of, with the message it answers. */
  unknownCustomers?: Record<string, string>;
  /** Methods Stripe refuses, e.g. "subscriptions.cancel". */
  refuse?: string[];
  /** How many rows one page of a list or search answers with (forces paging). */
  pageSize?: number;
  /** Runs as each call arrives, before it is answered. */
  onCall?: (method: string) => void;
  calls: Array<{ method: string; args: unknown }>;
  /** Set to make every Stripe call fail (an outage). */
  down?: boolean;
}
const KEY = Symbol.for("t2r.edgeTestState");
export function edgeState(): EdgeState {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  g[KEY] ??= { handler: null, env: {}, tables: {}, rpc: {}, userIdFor: () => null } satisfies EdgeState;
  return g[KEY];
}
