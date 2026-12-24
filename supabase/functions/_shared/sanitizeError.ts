/**
 * The one way an edge function answers with an error (CodeQL js/stack-trace-exposure).
 *
 * The caller gets a fixed message and the status; the detail goes only to the function's
 * own log, as the error's name, a capped message with email addresses masked, and the
 * stack frames (file and line only). The request, its body and any child's text are never
 * logged here. A message we wrote for the caller ourselves (a PublicError) is passed on
 * as-is, so "You already have an active premium subscription" still reaches the parent.
 */

/** An error whose message we wrote for the caller and may be shown as-is. */
export class PublicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublicError";
  }
}

export const GENERIC_ERROR = "Something went wrong. Please try again.";

const MAX_LOG_MESSAGE = 300;
const MAX_STACK_FRAMES = 5;
const EMAIL = /[^\s@"'<>(),;:]+@[^\s@"'<>(),;:]+\.[A-Za-z]{2,}/g;

/** Any email address in text bound for a log, replaced. A provider's error can echo one back. */
export const maskEmails = (text: string): string => text.replace(EMAIL, "[email]");

/** Write the detail of a failure to the function log only. */
export function logError(fn: string, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const frames = error instanceof Error && typeof error.stack === "string"
    ? error.stack.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, MAX_STACK_FRAMES).map((l) => l.trim())
    : [];
  console.error(`[${fn}] error`, JSON.stringify({
    name,
    message: maskEmails(raw).slice(0, MAX_LOG_MESSAGE),
    frames,
  }));
}

/** The message a caller may see: our own PublicError text, otherwise the fixed fallback. */
export function publicErrorMessage(fn: string, error: unknown, fallback: string = GENERIC_ERROR): string {
  logError(fn, error);
  return error instanceof PublicError ? error.message : fallback;
}

export interface ErrorResponseOptions {
  status?: number;
  headers?: Record<string, string>;
  /** The message shown when the error is not a PublicError. */
  fallback?: string;
  /** Fixed fields the caller's client expects beside `error` (never anything from the error). */
  body?: Record<string, unknown>;
}

/** A JSON error response: { ...body, error: <public message> } with the given status. */
export function errorResponse(fn: string, error: unknown, opts: ErrorResponseOptions = {}): Response {
  const { status = 500, headers = {}, fallback = GENERIC_ERROR, body = {} } = opts;
  return new Response(JSON.stringify({ ...body, error: publicErrorMessage(fn, error, fallback) }), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
