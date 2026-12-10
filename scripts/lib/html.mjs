// Reading HTML in our Node scripts (CodeQL root 4, 10 Dec 2026). Every script that needs the text,
// title or description of a page parses it with jsdom (a dependency already, used by the prerender),
// never with tag-stripping regexes: a regex misses `</script >`, nested or unclosed tags and decodes
// entities twice, so a banned claim can hide from the claims gate or a title can read wrong.
// jsdom here never runs the page's scripts and never fetches anything.
import { JSDOM } from "jsdom";

/** The parsed document of an HTML string. */
export const parseHtml = (html) => new JSDOM(String(html)).window.document;

/**
 * Change a page through its DOM: `edit(document)` returns true when it changed something, and only
 * then is the page serialized again; otherwise the original text comes back byte for byte.
 */
export function editHtml(html, edit) {
  const dom = new JSDOM(String(html));
  return edit(dom.window.document) ? dom.serialize() : String(html);
}

/**
 * The words a reader sees on a page, whitespace collapsed. `drop` lists the elements whose text is
 * not read (scripts and styles always; the claims gate also drops the shared header and footer).
 */
export function visibleText(html, drop = []) {
  const doc = parseHtml(html);
  for (const el of doc.querySelectorAll(["script", "style", "template", "noscript", ...drop].join(","))) el.remove();
  return (doc.body?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The page's <title> and every meta description, entities decoded once. */
export function pageHead(html) {
  const doc = parseHtml(html);
  return {
    title: doc.title,
    descriptions: [...doc.querySelectorAll('meta[name="description"]')].map((m) => m.getAttribute("content") ?? ""),
    metaContent: [...doc.querySelectorAll("meta[content]")].map((m) => m.getAttribute("content") ?? ""),
  };
}

/** The text of the first element matching `selector`, or null when there is none. */
export function firstText(html, selector) {
  const el = parseHtml(html).querySelector(selector);
  return el ? el.textContent.replace(/\s+/g, " ").trim() : null;
}
