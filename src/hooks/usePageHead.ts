import { useEffect } from "react";
import { SITE_URL } from "@/config/site";

/** The tag in <head> that matches, made if the page has none. */
const headTag = (selector: string, tag: string, attrs: Record<string, string>) => {
  const found = document.head.querySelector(selector);
  if (found) return found;
  const made = document.createElement(tag);
  Object.entries(attrs).forEach(([name, value]) => made.setAttribute(name, value));
  document.head.appendChild(made);
  return made;
};

/**
 * One page's own title, description and canonical while it is open. Leaving puts the old ones back,
 * so the next screen never keeps this page's address as its canonical.
 */
export function usePageHead(path: string, title: string, description: string) {
  useEffect(() => {
    const meta = headTag('meta[name="description"]', "meta", { name: "description" });
    const link = headTag('link[rel="canonical"]', "link", { rel: "canonical" });
    const before = {
      title: document.title,
      description: meta.getAttribute("content") ?? "",
      canonical: link.getAttribute("href") ?? "",
    };
    document.title = title;
    meta.setAttribute("content", description);
    link.setAttribute("href", `${SITE_URL}${path}`);
    return () => {
      document.title = before.title;
      meta.setAttribute("content", before.description);
      link.setAttribute("href", before.canonical);
    };
  }, [path, title, description]);
}
