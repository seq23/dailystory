// Putting literal text (a host, a path, a base URL) inside a RegExp (CodeQL root 4, 10 Dec 2026).
// Escaping only the dots leaves `+ ? ( ) [ ] |` and backslashes live, so a path like /a+b or a
// base URL with a query would match the wrong text. Every script escapes through this one function.

/** `text` with every RegExp syntax character escaped, so new RegExp(escapeRegExp(t)) matches t exactly. */
export const escapeRegExp = (text) => String(text).replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
