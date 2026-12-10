// Is this URL, or this log line, about a given host? (CodeQL root 4, 10 Dec 2026.)
// A substring test ("...includes('sentry.io')") is fooled by a query string that names the host
// (?next=sentry.io) or a look-alike (notsentry.io); these parse the URL and compare the host name itself: the host or a subdomain of it.

/** True when `url` is on `domain` itself or one of its subdomains. A URL that does not parse is false. */
export function isOnHost(url: string, domain: string): boolean {
  let host: string;
  try {
    const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : url.startsWith("//") ? `https:${url}` : `https://${url}`;
    host = new URL(absolute).hostname;
  } catch {
    return false;
  }
  const want = domain.toLowerCase().replace(/^\.+|\.+$/g, "");
  return host === want || host.endsWith(`.${want}`);
}

/** True when any URL or bare host named in free text (a console line, an error message) is on `domain`. */
export function textNamesHost(text: string, domain: string): boolean {
  return String(text)
    .split(/[\s"'`<>()[\]{},;]+/)
    .map((token) => token.replace(/^[^a-z0-9/]+|[^a-z0-9/]+$/gi, ""))
    .some((token) => token.includes(".") && isOnHost(token, domain));
}

/**
 * `url` when it is an https address on one of `hosts` (or their subdomains), else null. For a URL that
 * arrived from outside (a socket message, an API answer) before it becomes an <img src> or a link.
 */
export function allowedHttpsUrl(url: string | null | undefined, hosts: readonly string[]): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !hosts.some((h) => isOnHost(parsed.href, h))) return null;
  return parsed.href;
}
