import { expect, type Page } from '@playwright/test';

/**
 * Text, links, buttons, fields and pictures that run past either edge of the phone screen.
 * documentElement.scrollWidth cannot see this: .mobile-wrapper hides overflow, so a cut-off
 * page never scrolls sideways. The one thing left out is a carousel slide that is waiting off
 * to the side (it has arrows); the slide on show is checked like everything else.
 */
export async function cutOff(page: Page): Promise<string[]> {
  return page.evaluate((w) => {
    const waiting = (el: Element) => {
      const slide = el.closest('[aria-roledescription="slide"]');
      const frame = slide?.closest('[aria-roledescription="carousel"]');
      if (!slide || !frame) return false;
      const a = slide.getBoundingClientRect();
      const b = frame.getBoundingClientRect();
      return a.right <= b.left + 1 || a.left >= b.right - 1;
    };
    const past = (r: DOMRect) => r.width > 0 && (r.left < -1 || r.right > w + 1);
    const found: string[] = [];
    for (const el of document.querySelectorAll('body *')) {
      const texts = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!texts.length && !el.matches('a, button, input, select, textarea, img')) continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if (waiting(el)) continue;
      // A long word runs out of a box that itself fits, so the words are measured too
      // (except where the page shortens them with "...").
      const rects = [box];
      if (getComputedStyle(el).textOverflow !== 'ellipsis') {
        for (const text of texts) {
          const range = document.createRange();
          range.selectNodeContents(text);
          rects.push(...range.getClientRects());
        }
      }
      const out = rects.find(past);
      if (out) found.push(`${el.tagName} ${Math.round(out.left)}..${Math.round(out.right)}: ${(el.textContent ?? '').trim().slice(0, 40)}`);
    }
    return found;
  }, page.viewportSize()!.width);
}

export async function nothingCut(page: Page) {
  expect(await cutOff(page), `cut off at ${page.viewportSize()!.width} px`).toEqual([]);
}
